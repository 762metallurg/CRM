# Nytka

A sales CRM for small teams: every customer has one thread of history and a clear next step.
Ukrainian and English. A portfolio project in progress: contacts, companies, deals with a board, tasks with a
calendar, a Today screen, a Telegram inbox, Gmail and Google Calendar, a team, automation rules, reports, and search and commands on `Ctrl/Cmd+K` (`?` lists the keyboard shortcuts).

## Run locally

Needs Node 26, pnpm (`npm install -g pnpm`) and Docker.

```
docker compose up -d --wait
pnpm install
pnpm dev
```

Open http://localhost:5173 and create an account. Database migrations run when the server starts.

To fill your workspace with sample companies, contacts and notes (200 contacts unless you give a number;
each run adds another set):

```
pnpm --filter @nytka/server seed you@example.com 1000
```

The script refuses to run with `NODE_ENV=production` or against a database on another computer, so that sample
records do not end up among real ones. To do it on purpose, add `--allow-remote`.

## Check

```
pnpm lint && pnpm typecheck && pnpm test   # tests need the database running
pnpm build && pnpm check:bundle
pnpm exec playwright install chromium      # once
pnpm test:e2e
```

## Run the production image

`APP_URL` is the address people open in the browser. The server refuses to start in production without it
(Render provides its own). With the database from `docker compose` running:

```
docker build -t nytka .
docker run --rm -p 3000:3000 \
  -e APP_URL=http://localhost:3000 \
  -e BETTER_AUTH_SECRET=replace-with-at-least-32-random-characters \
  -e DATABASE_URL=postgres://nytka:nytka_dev@host.docker.internal:5432/nytka \
  -e TRUST_PROXY_HOPS=0 \
  nytka
```

`TRUST_PROXY_HOPS=0` because nothing sits in front of the container here.

## Deploy

1. Create a PostgreSQL 18 database on [Neon](https://neon.com) in AWS Frankfurt and copy its direct
   (not pooled) connection string.
2. On [Render](https://render.com), create a Blueprint from this repository (it reads `render.yaml`)
   and paste the string as `DATABASE_URL`.
Sign-in rate limits need the visitor's real address. On Render it is read from Cloudflare's
`CF-Connecting-IP` header automatically. Elsewhere set `TRUST_PROXY_HOPS` to the number of proxies in front
of the app (default 1), or `CLIENT_IP_HEADER` to a header your platform sets.

## Documentation

[Plan](docs/PLAN.md) · [Architecture](docs/ARCHITECTURE.md) · [UX guide](docs/UX.md) · [References](docs/REFERENCES.md)
