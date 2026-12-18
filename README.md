<div align="center">

# WebOS Cloud TV (LG webOS)

**Tela inicial personalizada para Smart TVs LG com catálogo próprio, capas do TMDB, busca instantânea e atalhos para os seus aplicativos — 100% controlada pelo controle remoto.**

![webOS](https://img.shields.io/badge/webOS-LG%20Smart%20TV-a50034?style=for-the-badge)
![Catálogo](https://img.shields.io/badge/Cat%C3%A1logo-23.957%20t%C3%ADtulos-2563eb?style=for-the-badge)
![Stack](https://img.shields.io/badge/HTML%20%2F%20CSS%20%2F%20JS-Zero%20depend%C3%AAncias-10b981?style=for-the-badge)
![Nuvem](https://img.shields.io/badge/Atualiza%C3%A7%C3%A3o-GitHub%20Pages%20%2B%20Actions-1f2937?style=for-the-badge)

</div>

---

## Demonstração

### Tela Inicial, Gaveta e Temas (Dia / Noite)
> Navegação fluida por setas entre os **3 destaques**, **Meus aplicativos**, a **gaveta inferior** (Entradas HDMI, Atalhos, Previsão do tempo e Cripto) e troca automática entre tema escuro à noite e claro de dia.

<p align="center">
  <img src="docs/demo-home.gif" alt="Tela inicial, gaveta e temas do WebOS Cloud TV" width="900" />
</p>

### Catálogo, Filtros e Detalhes
> Abas por categoria (*Filmes, Séries, Novelas, Animes, Desenhos, Doramas* e *Minha lista*), grade paginada sob demanda, filtros por gênero/ordenação e modal de detalhes com sinopse, episódios e botões de reprodução.

<p align="center">
  <img src="docs/demo-catalogo.gif" alt="Catálogo, filtros e modal de episódios do WebOS Cloud TV" width="900" />
</p>

---

## Controle Remoto e Botões

Projetado para uso no sofá com o controle remoto tradicional (sem mouse nem Magic Remote):

| Tecla / Botão | Ação |
|---|---|
| **Setas** | Navegam entre abas, destaques, prateleira de apps, gaveta e grade do catálogo |
| **OK / Enter** | Abre o título, inicia o app ou seleciona filtro/episódio |
| **Voltar (`Back`)** | Fecha o modal/menu aberto ou retorna ao topo da tela |
| **Botão Amarelo** *(tecla `F` no PC)* | Adiciona ou remove o título em **Minha lista** (na prateleira, remove o app) |
| **Ícone de Lápis** *(fim da prateleira)* | Abre **Aplicativos da tela** para reordenar, remover ou adicionar apps só com **OK** |
| **Lupa (Topo)** | Abre a busca rápida por prefixo de título em todo o catálogo |
| **Botão Azul** *(cópia do dono)* | Lê o mapa na TV e envia ao Cloudflare Worker para atualizar o catálogo na nuvem |

---

## Como funciona por baixo dos panos

- **App leve (~16 KB de lógica):** `app/` não embute o catálogo de 24 mil títulos. Ele carrega apenas um índice compacto (`index.json`) do **GitHub Pages** e busca páginas de 18 títulos, detalhes e busca sob demanda.
- **Domínios dinâmicos e autônomos na nuvem:** o endereço base (`siteBase` / `toonsBase`) vem do `index.json` no GitHub Pages. O workflow `.github/workflows/check-domains.yml` verifica periodicamente o canal/grupo de avisos no Telegram via `Telethon` (com credenciais protegidas nos *Secrets* do GitHub) e atualiza o `index.json` automaticamente quando o domínio muda — sem precisar reinstalar o `.ipk` na TV.
- **Atualização do catálogo pela TV (cópia do dono):**
  ```text
  TV (botão azul) ─▶ Cloudflare Worker (worker/worker.js) ─▶ branch "inbox" + GitHub Actions
                                                                   │
                                        TMDB + build_pages.py ◀────┘
                                                  │
                                                  ▼
                                      GitHub Pages (gh-pages) ─▶ Todas as TVs atualizadas
  ```
- **Chaves protegidas:** a chave do TMDB fica apenas em `.env` / *Secrets* do GitHub; nunca entra no app nem na branch `gh-pages`.

---

## Testar no PC (sem TV)

Sirva a raiz do projeto e abra no navegador com `?data=../site/` (esse parâmetro só funciona em `localhost` / `127.0.0.1`):

```powershell
python -m http.server 8000
```

- Padrão: `http://127.0.0.1:8000/app/index.html?data=../site/`
- Forçar tema: adicione `&theme=night` ou `&theme=day`

---

## Empacotar e Instalar na TV LG (webOS)

> **Para uso pessoal** (com seu `app/localconfig.js` e botão azul):
> ```powershell
> python build.py
> python deploy.py 192.168.100.57
> ```
>
> **Para distribuir para outras pessoas** (omite `app/localconfig.js` automaticamente, sem levar suas chaves):
> ```powershell
> python build.py --public
> ```
> O pacote gerado em `dist/com.meu.hometv_1.0.0_public.ipk` mantém **todas** as funções do app, catálogo atualizado e troca automática de domínio via GitHub Pages.

- **Developer Mode:** o modo desenvolvedor da LG expira em ~40 dias e remove os apps instalados. O script `renew_devmode.py` renova o prazo via SSH local quando a TV está ligada.

---

## Estrutura do Projeto

| Pasta / Arquivo | Função |
|---|---|
| `app/` | Interface webOS (`index.html`, `style.css`, `app.js`, `appinfo.json`, fontes e ícones) |
| `docs/` | GIFs de demonstração usados neste `README.md` (não vão para o `.ipk`) |
| `build.py` / `deploy.py` | Gera o `.ipk` (`--public` para distribuição) e instala/abre na TV via SSH (`9922`) |
| `catalog/domains.json` | Domínios ativos (`siteBase`, `toonsBase`) injetados no `index.json` |
| `catalog/check_telegram_domain.py` | Consulta o grupo no Telegram (`Telethon`) e atualiza domínios na nuvem |
| `catalog/update_from_map.py` | Compara os mapas coletados com `catalog/catalogo.json` e inclui novos títulos |
| `catalog/enrich_tmdb.py` | Enriquece capas, sinopses, gêneros e ano via TMDB (com cache) |
| `catalog/apply_listing_data.py` | Classifica categorias (*Filmes, Séries, Novelas, Animes, Desenhos, Doramas*) |
| `catalog/build_pages.py` | Gera os JSONs paginados em `site/` |
| `catalog/publish_pages.py` | Publica `site/` na branch `gh-pages` |
| `worker/worker.js` | Relé no Cloudflare Worker para recebimento dos mapas pela TV |
| `.github/workflows/` | Workflows de atualização do catálogo (`update-catalog.yml`) e domínios (`check-domains.yml`) |
| `tests/` | Suíte de testes unitários (`python -m unittest discover tests`) |

---

## Créditos

- Desenho da tela inspirado no [Free My TV](https://github.com/simbasjungles/free-my-tv) (MIT, © Free My TV contributors).
- Logotipos dos aplicativos: Simple Icons (CC0) e arquivos do Free My TV; as marcas pertencem a seus respectivos donos.
- Fonte **Inter** sob SIL Open Font License (`app/fonts/LICENSE-Inter.txt`).

*Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.*
