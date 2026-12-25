# Nytka

Nytka (Ukrainian "нитка", thread) is a small-team sales CRM built as a portfolio project. UI in Ukrainian and English.
The goals, in order: excellent UX, fast, clean architecture that can grow without over-engineering.

**Status:** planning is done, no code yet. Next step is Phase 0 in [docs/PLAN.md](docs/PLAN.md).

## Read before working

| Document | Read it when |
| --- | --- |
| [docs/PLAN.md](docs/PLAN.md) | Choosing what to build next, checking scope |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Writing any server, database or integration code |
| [docs/UX.md](docs/UX.md) | Building or changing anything on screen |
| [docs/REFERENCES.md](docs/REFERENCES.md) | Needing library docs, API limits or research sources |

## Stack

TypeScript everywhere, pnpm workspaces.

- **Web:** React 19, Vite, TanStack Router / Query / Table / Virtual, Tailwind 4, shadcn/ui, cmdk, dnd-kit, react-hook-form, i18next, Recharts
- **Server:** Node 26, Fastify 5, tRPC 11, Zod 4, Drizzle, better-auth, pg-boss
- **Data:** PostgreSQL (no Redis)
- **Tooling:** Vitest, Playwright, Biome

## Layout (target)

```
apps/web        React SPA, organised by feature
apps/server     API and worker; src/modules/<domain>, src/integrations/<provider>
packages/shared Zod schemas, types and constants used by both
```

## Rules

- A module uses another module only through its `index.ts`, never its tables or internals.
- Every business table has `workspace_id`; every query is scoped by it through the request context.
- Validate at the edges (tRPC input, webhooks, provider responses) with Zod.
- A change that should appear on a timeline writes its `activity` row in the same transaction.
- Slow or external work goes to a pg-boss job; jobs must be safe to run twice.
- Providers (Telegram, Gmail, ...) sit behind adapter interfaces. No provider types outside their folder.
- No user-facing string in code: add keys to both `uk` and `en`.
- Money is integer minor units plus a currency code. Timestamps are UTC `timestamptz`.
- Every drag action also has a click and keyboard path.
- Never commit secrets. OAuth and bot tokens are encrypted at rest.
- Add an abstraction only when a second real use exists.

## Versions

Several major versions are very new (TypeScript 7, Drizzle 1.0 RC, TanStack Table 9, i18next 27).
Check the current official docs before writing against them; do not rely on memory.

## Commands

Database (Docker Desktop must be running):

```
docker compose up -d --wait     # start PostgreSQL on localhost:5432
docker compose down             # stop, keep data (add -v to erase it)
```

Copy `.env.example` to `.env` for local settings.

Add `dev`, `test`, `lint`, `typecheck`, `db:migrate` and `db:seed` here when Phase 0 creates them.
