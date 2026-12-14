#!/usr/bin/env python3
"""Renova o Developer Mode da TV (o mesmo que o botao EXTEND), para o app nao sumir.

    python renew_devmode.py [ip-da-tv]

Le o token de sessao da TV pela chave SSH do deploy.py e o envia so para a LG.
O token nunca e impresso nem gravado. Resultado em catalog/cache/devmode_renew.log.
"""
import datetime
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(ROOT, "catalog", "cache", "devmode_renew.log")
URL = "https://developer.lge.com/secure/ResetDevModeSession.dev?"


def valid_token(text):
    return re.fullmatch(r"[0-9a-fA-F]{32,128}", text) is not None


class NoRedirect(urllib.request.HTTPRedirectHandler):
    # o token vai na URL: nunca seguir redirecionamento
    def redirect_request(self, *args, **kwargs):
        return None


def read_token(ip):
    ssh_dir = os.path.expanduser("~/.ssh")
    names = ("freemytv_webos_" + ip.replace(".", "_"), "webos_tv_rsa_decrypted")
    key = next((p for p in (os.path.join(ssh_dir, n) for n in names) if os.path.exists(p)), None)
    if not key:
        raise RuntimeError("chave SSH da TV nao encontrada em ~/.ssh")
    out = subprocess.run(
        ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10",
         "-o", "StrictHostKeyChecking=accept-new",
         "-o", "UserKnownHostsFile=" + os.path.join(ssh_dir, "webos_tv_known_hosts"),
         "-o", "HostKeyAlgorithms=+ssh-rsa", "-o", "PubkeyAcceptedKeyTypes=+ssh-rsa",
         "-p", "9922", "-i", key, "prisoner@" + ip,
         "cat /var/luna/preferences/devmode_enabled"],
        capture_output=True, text=True, timeout=30,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    ).stdout.strip()
    if not valid_token(out):
        raise RuntimeError("sem token: a TV esta ligada e com o Developer Mode ativo?")
    return out


def renew(ip):
    url = URL + urllib.parse.urlencode({"sessionToken": read_token(ip)})
    with urllib.request.build_opener(NoRedirect).open(url, timeout=20) as r:
        reply = json.load(r)
    if reply.get("result") != "success":
        raise RuntimeError("a LG recusou: %s %s" % (reply.get("errorCode"), reply.get("errorMsg")))


def main():
    try:
        renew(sys.argv[1] if len(sys.argv) > 1 else "192.168.100.57")
        line, code = "renovado", 0
    except Exception as e:  # roda sozinho: toda falha precisa ficar no log
        line, code = "FALHOU: %s" % e, 1
    line = "%s %s" % (datetime.datetime.now().isoformat(" ", "seconds"), line)
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")
    if sys.stdout:  # pythonw nao tem console
        print(line)
    sys.exit(code)


if __name__ == "__main__":
    main()
