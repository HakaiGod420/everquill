# Security

- **Your API keys stay local.** Connection keys live in `data/settings.json` on the machine that runs
  `server.mjs` (and in the browser's local storage). `data/` is git-ignored — never commit it, and don't expose
  port 8080 to the public internet. The bundled server has no authentication: run it on your own LAN/VPN or
  behind a reverse proxy that adds auth.
- **No telemetry.** The app only talks to the model endpoints you configure.
- **Rendered content is sanitized** — assistant markdown is rendered with `marked` and passed through
  `DOMPurify` before it reaches the DOM; cards are parsed as data, never executed.
- **Reporting a vulnerability:** please open a private security advisory on GitHub (Security → Report a
  vulnerability) with steps to reproduce. Redact API keys and private chat content.
