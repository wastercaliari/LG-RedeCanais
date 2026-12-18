#!/usr/bin/env python3
"""Envia e instala WebOS Cloud TV na TV LG via SSH (porta 9922) usando a chave ja salva."""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
TV_IP = sys.argv[1] if len(sys.argv) > 1 else "192.168.100.57"

with open(os.path.join(ROOT, "app", "appinfo.json"), encoding="utf-8") as f:
    info = json.load(f)
APP_ID = info["id"]
IPK_PATH = os.path.join(ROOT, "dist", f"{APP_ID}_{info['version']}_all.ipk")

ssh_dir = os.path.expanduser("~/.ssh")
candidates = [
    os.path.join(ssh_dir, "freemytv_webos_" + TV_IP.replace(".", "_")),
    os.path.join(ssh_dir, "webos_tv_rsa_decrypted"),
]
KEY = next((p for p in candidates if os.path.exists(p)), None)
if not KEY:
    sys.exit("Chave SSH da TV nao encontrada em ~/.ssh/. Ative o Key Server na TV primeiro.")

if not os.path.exists(IPK_PATH):
    subprocess.run([sys.executable, os.path.join(ROOT, "build.py")], check=True)

known_hosts = os.path.join(ssh_dir, "webos_tv_known_hosts")
ssh_opts = [
    "-o", "StrictHostKeyChecking=accept-new",
    "-o", f"UserKnownHostsFile={known_hosts}",
    "-o", "HostKeyAlgorithms=+ssh-rsa",
    "-o", "PubkeyAcceptedKeyTypes=+ssh-rsa",
]

remote_ipk = f"/media/developer/temp/{APP_ID}.ipk"
print(f"Enviando {os.path.basename(IPK_PATH)} para {TV_IP}...")
subprocess.run(["scp", *ssh_opts, "-P", "9922", "-i", KEY, IPK_PATH, f"prisoner@{TV_IP}:{remote_ipk}"], check=True)

def luna(uri, payload):
    msg = f"{uri} '{json.dumps(payload, separators=(',', ':'))}'"
    cmd = f"timeout 20 luna-send-pub -i {msg} </dev/null"
    return subprocess.run(["ssh", *ssh_opts, "-p", "9922", "-i", KEY, f"prisoner@{TV_IP}", cmd], capture_output=True, text=True).stdout

print("Instalando na TV...")
out = luna("luna://com.webos.appInstallService/dev/install", {"id": APP_ID, "ipkUrl": remote_ipk, "subscribe": True})
print(out)
if '"state":"installed"' not in out:
    sys.exit("ERRO: a TV nao confirmou a instalacao (sem 'installed' na resposta). O app nao foi aberto.")
print("Abrindo app...")
print(luna("luna://com.webos.applicationManager/launch", {"id": APP_ID}))
