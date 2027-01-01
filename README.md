# Nytka

A sales CRM for small teams that talk to customers through Telegram, email and calls: every customer has one
thread of history and a clear next step. Ukrainian and English. A portfolio project.

**[Try the live demo](https://nytka.onrender.com)**: press **Try the demo**. No sign-up; you get a private copy
with made-up data, deleted after 24 hours. The free host sleeps when idle, so the first visit can take a while.

![The Today screen: overdue tasks, unanswered messages, meetings and deals with no next step](docs/screenshots/today.png)

| | |
| --- | --- |
| ![The deal board](docs/screenshots/pipeline.png) | ![The inbox with Telegram chats and email](docs/screenshots/inbox.png) |
| ![Reports](docs/screenshots/reports.png) | <img src="docs/screenshots/phone.png" alt="The Today screen on a phone, in Ukrainian and the dark theme" width="260"> |

## What it does

- **Today:** what is overdue, who is waiting for an answer, today's meetings, deals with no next step.
- **Records:** contacts, companies and deals, each with one timeline of notes, messages, mail and meetings.
- **Pipeline:** a board and a table, several pipelines, moves by drag, menu or keyboard, with Undo.
- **Inbox:** a Telegram bot and Gmail in one place, updated live; a lead can be made from a new chat.
- **Calendar:** tasks by month and week, with Google Calendar meetings.
- **Automation:** rules such as "a deal with no activity for N days gets a task", with a run log.
- **Reports:** pipeline value, weighted forecast, win rate, sales cycle, stage conversion, stalled deals.
- **Team:** invite links, an owner and members; a member sees mail only for addresses the owner has shared.
- **Search and keyboard:** typo-tolerant search and a command menu on `Ctrl/Cmd+K`; `?` lists the shortcuts.

## How it is built

TypeScript end to end in one pnpm workspace: React 19, TanStack Router, Query, Table and Virtual, and Tailwind 4 on
the web; Fastify 5, tRPC 11, Zod 4 and Drizzle on the server; PostgreSQL with pg-boss for jobs, and no Redis.

- A modular monolith: one process serves the app, the API and the jobs, and modules meet through their `index.ts`.
- Every business row belongs to a workspace, and every query is scoped by it.
- Telegram, Gmail and Calendar sit behind adapters, with a simulator and local stand-ins for tests.
- A strict Content-Security-Policy, origin checks, Argon2id passwords and encrypted provider tokens.

More in [Architecture](docs/ARCHITECTURE.md), [UX guide](docs/UX.md) and [Plan](docs/PLAN.md).

## Measured

API response times with 10,000 contacts, 100,000 timeline entries and 2,000 deals, over HTTP on one laptop with a
local database, so without network time (`pnpm --filter @nytka/server bench`, 100 requests each, 2027-01-01):

| Request | p95 |
| --- | --- |
| Lists, single records, timelines, open tasks | 10–16 ms |
| Deal board, reports | about 30 ms |
| Search for a name | 125 ms |
| Search for a word that every contact has | 227 ms (the target is 200) |

On the live site, largest contentful paint with an empty cache and the server awake was 1.1–1.5 s (median of 5
loads of sign-in, Today, deals and contacts, on a desktop connection; target 2.5 s). The first screen carries
under 200 KB of gzipped JavaScript, which CI enforces.

Accessibility: automated WCAG 2.2 AA checks pass on every screen, in both themes, on desktop and phone sizes
(`e2e/accessibility.spec.ts`). Automated checks find only part of the problems, and no screen reader pass has been
done.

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

[Plan](docs/PLAN.md) · [Architecture](docs/ARCHITECTURE.md) · [UX guide](docs/UX.md) · [References](docs/REFERENCES.md) · [Changelog](CHANGELOG.md)

The screenshots above are retaken with `node scripts/screenshots.ts <address of a running app>`.
