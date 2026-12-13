# Minha Home TV (webOS)

Projeto inicial para você desenvolver sua própria tela inicial para a TV LG (`192.168.100.57`).

## Estrutura

- `app/appinfo.json` — manifesto do app (`id`: `com.meu.hometv`, resolução `1920x1080`, permissões do launcher)
- `app/index.html` — estrutura HTML da tela inicial
- `app/style.css` — visual 1080p e estilo de foco para controle remoto
- `app/app.js` — lista de aplicativos, relógio, navegação pelas setas e chamada `PalmServiceBridge`
- `build.py` — gera o pacote `.ipk` em `dist/` usando apenas Python
- `deploy.py` — envia e abre o app na TV via SSH (`9922`) usando a chave já salva

## Como usar

1. Edite `app/index.html`, `app/style.css` e `app/app.js` como quiser (pode testar `app/index.html` direto no navegador do PC).
2. Gere o pacote e envie para a TV:
   ```powershell
   & "D:/Program Files/Python/python.exe" "meu-webos-home/build.py"
   & "D:/Program Files/Python/python.exe" "meu-webos-home/deploy.py" 192.168.100.57
   ```
3. Na TV, com o app aberto, segure uma tecla numérica do controle remoto para criar o atalho de abertura rápida.
