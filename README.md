<div align="center">

<img src="docs/logo.png" alt="WebOS Cloud TV" width="128" />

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

## Catálogo e Conteúdo

O app carrega sob demanda **23.957 títulos** organizados por categoria, com links do catálogo do **RedeCanais** e metadados (capas, sinopses, gêneros e ano) enriquecidos pelo **TMDB**:

| Categoria | Quantidade |
|---|---|
| Filmes | **19.422** |
| Séries | **2.720** |
| Animes | **985** |
| Doramas | **428** |
| Desenhos | **301** |
| Novelas | **101** |
| **Total** | **23.957** |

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

## Atualizações 100% em Nuvem

O pacote instalado na TV não embute o catálogo nem URLs fixas — tudo vem do `index.json` hospedado no **GitHub Pages**:

- **Novos títulos automaticamente:** quando o catálogo é atualizado e publicado na branch `gh-pages`, todas as TVs passam a ver os novos filmes, séries e episódios ao abrir o app, **sem precisar reinstalar o `.ipk`**.
- **Troca automática de domínio:** o workflow `.github/workflows/check-domains.yml` monitora o canal/grupo de avisos no Telegram via `Telethon` e atualiza o `index.json` automaticamente sempre que o domínio do RedeCanais muda. As TVs recebem o novo endereço na hora, sem nenhuma ação do usuário.
- **Fluxo de atualização (cópia do dono):**
  ```text
  TV (botão azul) ─▶ Cloudflare Worker (worker/worker.js) ─▶ branch "inbox" + GitHub Actions
                                                                   │
                                        TMDB + build_pages.py ◀────┘
                                                  │
                                                  ▼
                                      GitHub Pages (gh-pages) ─▶ Todas as TVs atualizadas
  ```
- **Chaves protegidas:** credenciais do TMDB e do Telegram ficam apenas em `.env` / *Secrets* do GitHub; nunca entram no app nem na branch `gh-pages`.

---

## Como Instalar na TV LG (webOS)

Qualquer pessoa pode instalar o app na TV seguindo estes 4 passos:

1. **Ativar o Developer Mode na TV:** abra a **LG Content Store** na TV, instale e abra o app **Developer Mode**, entre com sua conta LG e ative **Dev Mode Status** (e **Key Server** se for instalar pelo terminal).
2. **Gerar (ou baixar) o pacote público:**
   ```powershell
   git clone https://github.com/wastercaliari/webos-cloud-tv.git
   cd webos-cloud-tv
   python build.py --public
   ```
   Isso gera o arquivo `dist/com.meu.hometv_1.0.0_public.ipk` (sem chaves pessoais, com catálogo e troca automática de domínio 100% ativos).
3. **Instalar na TV:** com a TV ligada na mesma rede, envie o pacote pelo terminal ou usando o **webOS Dev Manager**:
   ```powershell
   python deploy.py <IP-DA-TV>
   ```
   *(Para uso pessoal do dono com `app/localconfig.js` e botão azul, use `python build.py` sem `--public`.)*
4. **Renovar o Developer Mode a cada ~40 dias:** o modo desenvolvedor da LG expira periodicamente e remove apps instalados manualmente. Basta abrir o app Developer Mode na TV para renovar o prazo (ou rodar `python renew_devmode.py` na rede local).

---

## Testar no PC (sem TV)

Sirva a raiz do projeto e abra no navegador com `?data=../site/` (esse parâmetro só funciona em `localhost` / `127.0.0.1`):

```powershell
python -m http.server 8000
```

- Padrão: `http://127.0.0.1:8000/app/index.html?data=../site/`
- Forçar tema: adicione `&theme=night` ou `&theme=day`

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
