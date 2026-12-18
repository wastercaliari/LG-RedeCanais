"""Le o grupo privado do RedeCanais no Telegram (via Telethon, somente leitura)
para detectar mudancas de dominio e atualizar catalog/domains.json e site/index.json.

Uso no GitHub Actions (variaveis de ambiente):
  TELEGRAM_API_ID, TELEGRAM_API_HASH, TELEGRAM_SESSION, TELEGRAM_CHAT (padrao: -6052143956)

Para gerar TELEGRAM_SESSION uma unica vez no PC:
  python catalog/check_telegram_domain.py --gen-session

Para aplicar catalog/domains.json em um index.json existente (sem Telegram):
  python catalog/check_telegram_domain.py --apply-to site/index.json
"""

import argparse
import asyncio
import json
import os
import re
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOMAINS_FILE = os.path.join(ROOT, "catalog", "domains.json")
DEFAULT_CHAT = "-6052143956"

_RE_SITE = re.compile(r"(?:https?://)?(?:www\.)?(redecanais\.[a-z0-9-]{2,24}(?:\.[a-z0-9-]{2,10})?)", re.I)
_RE_TOONS = re.compile(r"(?:https?://)?(?:www\.)?(redetoons\.[a-z0-9-]{2,24}(?:\.[a-z0-9-]{2,10})?)", re.I)


def normalize_site(host):
    return "https://www." + host.lower().rstrip(".")


def normalize_toons(host):
    return "https://" + host.lower().rstrip(".")


def extract_domains(messages):
    """Recebe iteravel de textos de mensagens (da mais nova para a mais antiga).
    Retorna {"siteBase": ..., "toonsBase": ...} apenas com as chaves encontradas.
    """
    found = {}
    for text in messages:
        if not text:
            continue
        if "siteBase" not in found:
            m = _RE_SITE.search(text)
            if m:
                found["siteBase"] = normalize_site(m.group(1))
        if "toonsBase" not in found:
            m = _RE_TOONS.search(text)
            if m:
                found["toonsBase"] = normalize_toons(m.group(1))
        if "siteBase" in found and "toonsBase" in found:
            break
    return found


def load_domains(path=DOMAINS_FILE):
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        return {
            "siteBase": str(d.get("siteBase") or "").rstrip("/"),
            "toonsBase": str(d.get("toonsBase") or "").rstrip("/"),
        }
    except (OSError, ValueError):
        return {"siteBase": "", "toonsBase": ""}


def save_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, path)


def apply_to_index(index_path, domains):
    with open(index_path, encoding="utf-8") as f:
        index = json.load(f)
    changed = (
        index.get("siteBase") != domains.get("siteBase")
        or index.get("toonsBase") != domains.get("toonsBase")
    )
    if not changed:
        return False
    index["siteBase"] = domains.get("siteBase", "")
    index["toonsBase"] = domains.get("toonsBase", "")
    index["build"] = int(time.time())
    save_json(index_path, index)
    return True


async def resolve_chat(client, chat_ref):
    try:
        target = int(chat_ref)
    except ValueError:
        target = chat_ref
    try:
        return await client.get_entity(target)
    except Exception:
        # StringSession nova nao tem cache de entidades; busca nos dialogos.
        # No Telegram Web K (#-6052143956), o ID pode ser sem prefixo -100, entao comparamos entity.id tambem.
        raw_abs = abs(int(target)) if isinstance(target, int) else None
        async for dialog in client.iter_dialogs():
            ent_id = getattr(dialog.entity, "id", None)
            if dialog.id == target or (raw_abs and (abs(dialog.id) == raw_abs or ent_id == raw_abs)):
                return dialog.entity
        raise RuntimeError(f"Grupo/chat nao encontrado nos dialogos: {chat_ref}")


def message_texts(msg):
    parts = []
    if getattr(msg, "message", None):
        parts.append(msg.message)
    for ent in getattr(msg, "entities", None) or []:
        url = getattr(ent, "url", None)
        if url:
            parts.append(url)
    return "\n".join(parts)


async def fetch_group_messages(api_id, api_hash, session_str, chat_ref, limit=80):
    from telethon import TelegramClient
    from telethon.sessions import StringSession
    from telethon.tl.types import InputMessagesFilterPinned

    async with TelegramClient(StringSession(session_str), api_id, api_hash) as client:
        entity = await resolve_chat(client, chat_ref)
        texts = []
        async for msg in client.iter_messages(entity, limit=limit):
            t = message_texts(msg)
            if t:
                texts.append(t)
        async for msg in client.iter_messages(entity, filter=InputMessagesFilterPinned, limit=10):
            t = message_texts(msg)
            if t:
                texts.append(t)
        return texts


async def gen_session():
    from telethon import TelegramClient
    from telethon.sessions import StringSession

    api_id = int(input("TELEGRAM_API_ID: ").strip())
    api_hash = input("TELEGRAM_API_HASH: ").strip()
    async with TelegramClient(StringSession(), api_id, api_hash) as client:
        print("\nCopie o valor abaixo para o Secret TELEGRAM_SESSION no GitHub:\n")
        print(client.session.save())


def main():
    ap = argparse.ArgumentParser(description="Verifica dominio do RedeCanais no Telegram")
    ap.add_argument("--gen-session", action="store_true", help="Gera StringSession interativamente")
    ap.add_argument("--apply-to", metavar="INDEX_JSON", help="Aplica domains.json em um index.json existente")
    args = ap.parse_args()

    if args.gen_session:
        asyncio.run(gen_session())
        return 0

    if args.apply_to:
        domains = load_domains()
        changed = apply_to_index(args.apply_to, domains)
        print("index.json atualizado:" if changed else "index.json ja estava atualizado:", domains)
        return 0

    api_id = os.environ.get("TELEGRAM_API_ID", "").strip()
    api_hash = os.environ.get("TELEGRAM_API_HASH", "").strip()
    session_str = os.environ.get("TELEGRAM_SESSION", "").strip()
    chat_ref = os.environ.get("TELEGRAM_CHAT", DEFAULT_CHAT).strip() or DEFAULT_CHAT

    if not (api_id and api_hash and session_str):
        print("Secrets do Telegram nao configurados (TELEGRAM_API_ID/HASH/SESSION); pulando.", file=sys.stderr)
        return 0

    messages = asyncio.run(fetch_group_messages(int(api_id), api_hash, session_str, chat_ref))
    found = extract_domains(messages)
    if not found:
        print("Nenhum dominio encontrado nas ultimas mensagens.")
        return 0

    current = load_domains()
    updated = {
        "siteBase": found.get("siteBase") or current["siteBase"],
        "toonsBase": found.get("toonsBase") if "toonsBase" in found else current["toonsBase"],
    }
    if updated == current:
        print("Dominios sem alteracao:", current)
        return 0

    with open(DOMAINS_FILE + ".tmp", "w", encoding="utf-8") as f:
        json.dump(updated, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(DOMAINS_FILE + ".tmp", DOMAINS_FILE)
    print("Dominios atualizados:", current, "->", updated)

    local_index = os.path.join(ROOT, "site", "index.json")
    if os.path.isfile(local_index):
        apply_to_index(local_index, updated)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
