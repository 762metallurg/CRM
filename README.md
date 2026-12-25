# Nytka

A sales CRM for small teams: every customer has one thread of history and a clear next step.
Ukrainian and English. A portfolio project, currently at the foundation stage (sign-in, app shell).

## Run locally

Needs Node 26, pnpm (`npm install -g pnpm`) and Docker.

```
docker compose up -d --wait
pnpm install
pnpm dev
```

Open http://localhost:5173 and create an account. Database migrations run when the server starts.

## Check

```
pnpm lint && pnpm typecheck && pnpm test   # tests need the database running
pnpm build && pnpm check:bundle
pnpm exec playwright install chromium      # once
pnpm test:e2e
```

## Deploy

1. Create a PostgreSQL 18 database on [Neon](https://neon.com) and copy its connection string.
2. On [Render](https://render.com), create a Blueprint from this repository (it reads `render.yaml`)
   and paste the string as `DATABASE_URL`.
3. After the first deploy, measure how many proxies sit in front of the app and set `TRUST_PROXY_HOPS`
   (default 1) to match. Sign-in rate limits rely on seeing the real client address.

## Documentation

[Plan](docs/PLAN.md) · [Architecture](docs/ARCHITECTURE.md) · [UX guide](docs/UX.md) · [References](docs/REFERENCES.md)
