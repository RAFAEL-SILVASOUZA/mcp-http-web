# MCP HTTP Web Basic

Servidor **MCP (Model Context Protocol)** Streamable HTTP com apenas ferramentas web:
**busca na web** e **fetch de páginas**.

## 📋 Funcionalidades

| Tool | Descrição |
|------|-----------|
| `websearch` | Busca na web usando uma instância SearXNG self-hosted. Retorna resultados com títulos, URLs e snippets |
| `scrape_url` | Busca uma URL e extrai o texto visível de páginas HTML (remove tags, scripts, estilos) |

## ⚙️ Configuração

O servidor carrega automaticamente o arquivo `.env` na raiz do projeto:

```
PORT=3004
SEARXNG_URL=http://localhost:5001
```

- `PORT` — porta em que o servidor HTTP escuta (padrão: `3004`)
- `SEARXNG_URL` — URL base da instância SearXNG usada pela tool `websearch`

## 🐳 Docker

O projeto inclui `Dockerfile` (multi-stage) e `docker-compose.yml`.

```bash
docker compose up -d --build   # build + sobe o container
docker compose ps              # status
docker compose logs -f         # logs
docker compose down            # para/remove
```

- Porta: `3004` (definida em `PORT`, padrão `3004`)
- Configuração via arquivo `.env` (`env_file` no compose) — **não** é embutida na imagem
- `restart: unless-stopped` — o container sobe junto com o Docker (e com o host)

## 🚀 Uso

```bash
npm install
npm run build
npm start
```

Ou em desenvolvimento:

```bash
npm run dev
```

Endpoints:

- `POST /mcp` (e outros métodos) — endpoint MCP Streamable HTTP
- `GET /health` — health check

## 🧪 Notas

- `websearch` tenta a API JSON do SearXNG (`/search?q=...&format=json`); se bloqueada, faz fallback para raspagem do HTML dos resultados.
- `scrape_url` limita o retorno ao `max_length` (padrão 100.000 caracteres, máx. 500.000).
