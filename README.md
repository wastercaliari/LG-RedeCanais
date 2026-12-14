# Minha Home TV (webOS)

Tela inicial própria para a TV LG (`192.168.100.57`): catálogo com capas, gêneros, busca e Minha Lista.
HTML/CSS/JS puros, sem dependências. A TV (65NU850BPSA, firmware 43.22.26) roda Chrome 132 segundo medição feita por SSH, então aceita JS e CSS modernos; o código segue simples por escolha, não por limitação.

## Como funciona

- **Catálogo:** títulos e links vêm só do mapa do site (o mesmo script está em `/mapafilmes.html` e `/mapa.html`, com os blocos `mapa` e `mapafilmes`).
  Capas, descrições, gêneros e ano vêm do **TMDB**, consultados uma vez no PC e gravados em arquivos de dados.
- **O app (`app/`) não tem dados dentro** (16 KB). Ele lê tudo do GitHub Pages, sob demanda:
  índice pequeno ao abrir, 18 títulos por vez, mais páginas conforme se rola; detalhes, busca e capas só quando preciso.
- **A chave do TMDB nunca vai no app nem no site publicado.** Fica em `.env` (fora do git), usada só no PC.

## Estrutura

| Pasta/arquivo | Função |
|---|---|
| `app/` | o app (index.html, style.css, app.js, appinfo.json) |
| `build.py` / `deploy.py` | gera o `.ipk` e instala/abre na TV via SSH (porta 9922) |
| `catalog/catalogo.json` | catálogo completo (fonte; **não** vai para a TV) |
| `catalog/update_from_map.py` | compara os mapas do site com o catálogo e inclui o que for novo |
| `catalog/enrich_tmdb.py` | consulta o TMDB (capa, descrição, gêneros, ano); usa cache, só o que é novo |
| `catalog/apply_listing_data.py` | aplica os dados ao catálogo e classifica as séries (anime, desenho, novela, dorama) |
| `catalog/build_pages.py` | gera `site/` em JSON puro (listas paginadas, detalhes, busca, índice) |
| `catalog/publish_pages.py` | publica `site/` na branch `gh-pages` (GitHub Pages); recusa catálogo com menos de 10 mil títulos |
| `catalog/jsonio.py` | gravação segura (arquivo temporário + troca), para um corte no meio não estragar o catálogo |
| `tests/` | testes do casamento com o TMDB, classificação, leitura dos mapas e trava do pacote |
| `catalog/edge_map_export.js` | exporta os mapas do site a partir do Edge (o site bloqueia nuvem e clientes HTTP) |
| `.env` | `TMDB_READ_TOKEN` / `TMDB_API_KEY` (não versionado) |

## Atualizar o catálogo (a partir do PC)

1. Com o receptor local ligado, abra os dois mapas no Edge e execute `catalog/edge_map_export.js`
   (lê o que já está na aba, sem requisições extras ao site).
2. ```powershell
   python catalog/update_from_map.py <coleta.jsonl> --stamp-new --write
   python catalog/enrich_tmdb.py
   python catalog/apply_listing_data.py catalog/cache/tmdb.jsonl --write
   python catalog/build_pages.py
   python catalog/publish_pages.py
   ```
3. A TV passa a ver o catálogo novo sozinha (cache do GitHub Pages: ~10 min). Não precisa reinstalar o app.

> O site responde 403 a servidores em nuvem, então a **leitura** dos mapas não pode rodar lá. A TV, que o site aceita, lê os mapas e os entrega a um relé; o resto roda na nuvem (ver abaixo).

## Atualizar o catálogo pela TV (relé no Cloudflare + GitHub Actions)

```
TV (botão azul, 1 requisição ao site) -> Worker (worker/worker.js) -> branch "inbox" (maps.b64) + dispara o workflow
   -> GitHub Actions (.github/workflows/update-catalog.yml): valida, TMDB, gera páginas, publica
```

Configuração única (feita por você, em contas suas):

1. **Branch `inbox`**: crie no repositório uma branch órfã com um arquivo qualquer (ex. `README`). O Worker grava `maps.b64` nela.
2. **Segredo do repositório** (Settings > Secrets > Actions): `TMDB_READ_TOKEN`. Em Settings > Pages, a fonte deve ser a branch `gh-pages`.
3. **Worker** (dashboard do Cloudflare > Workers > criar > colar `worker/worker.js`), com as variáveis `UPDATE_KEY` (uma frase longa inventada por você), `GITHUB_TOKEN` (token do GitHub restrito a este repositório, permissões *Contents: read and write* e *Actions: read and write*; é segredo) e `GITHUB_REPO` (`dono/repositório`).
4. **Só na sua cópia do app**: copie `worker/localconfig.example.js` para `app/localconfig.js` (ignorado pelo git) com a URL do Worker e a mesma `UPDATE_KEY`. Quem não tem esse arquivo vê o botão azul só em modo teste (nada é enviado).

Uso: no app, aperte o botão azul duas vezes (a segunda confirma). Proteções: o Worker exige a chave, 3 MB no máximo e um envio a cada 10 min; o Actions recusa mapas pequenos (`inbox_to_jsonl.py`), mais de 1500 títulos novos de uma vez (`MAX_NEW`) e nunca remove títulos.
Não distribua o app com `localconfig.js`: cada TV de quem o recebesse passaria a consultar o Rede Canais.

## Instalar o app na TV

```powershell
python build.py
python deploy.py 192.168.100.57
```

Para testar no PC sem a TV: sirva a raiz do projeto (`python -m http.server 8000`) e abra
`http://127.0.0.1:8000/app/index.html?data=../site/` (o `?data=` só vale em localhost; na TV é ignorado).

O Developer Mode expira em cerca de 40 dias e leva o app junto. `python renew_devmode.py` renova
(TV ligada); no PC do dono, a tarefa agendada `MinhaHomeTV-DevMode` faz isso todo dia, e o resultado
fica em `catalog/cache/devmode_renew.log`.

Testes da lógica do catálogo: `python -m unittest discover tests`.

## Controle remoto

A primeira tela (abas, 3 destaques e apps) não rola; para baixo abre a gaveta (entradas, atalhos, tempo e cripto). O catálogo abre pelas abas ou pela busca. Setas navegam, OK abre, Voltar fecha a janela ou volta ao topo, **botão amarelo** (tecla `F` no PC) adiciona/remove da Minha lista (num app da prateleira, remove o app). O lápis no fim da prateleira abre "Aplicativos da tela": mover, remover e adicionar só com OK. Claro de dia e escuro à noite; no PC, `&theme=day` ou `&theme=night` força um deles.

## Créditos

- Desenho da tela inspirado no [Free My TV](https://github.com/simbasjungles/free-my-tv) (MIT, © Free My TV contributors).
- Logotipos dos apps: Simple Icons (CC0) e arquivos do Free My TV; as marcas são de seus donos.
- Fonte Inter, SIL Open Font License (`app/fonts/LICENSE-Inter.txt`).

Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.
