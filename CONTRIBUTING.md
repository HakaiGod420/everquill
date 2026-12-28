# Contributing to Everquill

Thanks for considering a contribution! Everquill is a small, dependency-light project — issues and pull
requests are both welcome.

## Getting started

```bash
git clone https://github.com/HakaiGod420/everquill.git
cd everquill
npm install
npm run dev        # http://127.0.0.1:5183
```

No API key? Run the bundled mock model (`node tools/mock-llm.mjs`, port 8123) and add a **Custom
(OpenAI-compatible)** connection with base URL `http://127.0.0.1:8123/v1` and model `mock/everquill-roleplay`.

## Before opening a PR

```bash
npx tsc --noEmit -p tsconfig.json   # typecheck
npm test                            # vitest (155 tests, no browser needed)
npm run build                       # production build
```

- Keep logic in `src/lib/*` pure and unit-tested where possible; UI lives in `src/components` and state in
  `src/store`.
- New behaviour gets a test in `tests/` (vitest, Node environment — DOM-only code is guarded with
  `typeof document === 'undefined'`).
- Follow the existing style: TypeScript strict, Tailwind utility classes, no new runtime dependencies without a
  note in the PR about why.
- Never commit anything from `data/` — that folder holds your API keys, cards and chats. Screenshots or test
  fixtures must use original or synthetic content.

## Reporting bugs

Open an issue with: what you did, what you expected, what happened, browser/device, and (if it involves a model)
the provider and model id. Please redact API keys and private chat text.

## Code of conduct

Be respectful and constructive. This project ships an adult-capable private roleplay client; keep issues,
screenshots and sample content non-explicit.
