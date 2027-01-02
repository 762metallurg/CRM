# Architecture

## 1. Shape

A modular monolith: one codebase, one database, two process roles (API and worker). On a small free host
both roles can run in one process.

```
Browser (React SPA)
   │ tRPC + server-sent events
Fastify ── tRPC routers ──┐
   │ webhooks, OAuth      ▼
   └──────────────► module services ──► Drizzle ──► PostgreSQL
                          │                             ▲
                          └─ enqueue (pg-boss) ─► worker┘──► Telegram, Google
```

## 2. Server

```
apps/server/src
  modules/
    identity/     users, workspaces, roles, invitations
    team/         joining and leaving a workspace, across the modules that hold its data
    contacts/     contacts, companies, channels, import, dedup
    deals/        pipelines, stages, deals, stage history
    tasks/
    timeline/     activities and notes
    messaging/    conversations, messages (chats and email), connected accounts
    google/       connecting a Google account, its tokens and the sync job
    calendar/     meetings
    automation/   rules, runs
    reports/      read-only queries
    search/
    assistant/    chats with the AI assistant, its tools and the reply stream
  integrations/
    telegram/  google/  gmail/  google-calendar/  simulator/
  platform/       db, jobs, auth, config, crypto, logging
```

A module holds `router.ts`, `service.ts`, `queries.ts`, `schema.ts` and `index.ts` (its public API).
Small modules may have fewer files. No repository interfaces, DI container or CQRS: services take a context
(`db`, `workspaceId`, `userId`) as an argument.

Exceptions to module isolation: `reports` and `search` may read other modules' tables, read-only, and a
`schema.ts` may reference another module's tables for foreign keys. Records keys include `workspace_id`, so
the database itself rejects a link across workspaces. Notes are added through `contacts`, which owns the
record and calls `timeline` in the same transaction. Two read-only joins are also allowed, for showing names:
`contacts` and `timeline` join identity's `user` table, `calendar` joins `contact` to name who a meeting is with, and `timeline` joins `contact` to name the contact of
a company's note and to hide the notes of deleted ones. The same goes for deals and tasks: `deals` joins `contact`
and `company` for names and `task` for each deal's next step, `tasks` joins `contact`, `company` and `deal` for
what a task is about, `messaging` joins `contact`, `company` and `user` to say who a chat is with, and `timeline`
joins `deal`, `message` and `calendar_event`. Writes and checks, such as whether someone is a member
of the workspace, go through the other module's `index.ts`.

On the web, each feature keeps its translations in `features/<name>/locales.en.ts` and `locales.uk.ts`, so that each language is a chunk of its own and
only the one shown is loaded. The open record panel is
the `?contact=` or `?company=` URL parameter.

## 3. Web

```
apps/web/src
  routes/        TanStack Router file routes
  features/      contacts, deals, inbox, ... (components, hooks, queries)
  components/ui  shadcn primitives
  components/    shared: DataTable, KanbanBoard, RecordPanel, CommandMenu, Timeline
  lib/           trpc client, i18n, formatting, shortcuts
```

- Server state lives in TanStack Query. View state (filters, sort, open record) lives in the URL.
  Little else needs a store.
- Features do not import from each other's internals.

## 4. Data model

| Table | Notes |
| --- | --- |
| `workspace`, `user`, `membership` | better-auth manages identity tables |
| `company` | name, domain, owner |
| `contact` | name, company, owner |
| `contact_channel` | kind (email, phone, telegram, whatsapp), normalised value; used to match incoming messages |
| `pipeline`, `stage` | stage has position and win probability |
| `deal`, `deal_contact` | amount, currency, stage, status, expected close |
| `deal_stage_history` | a row each time a deal enters a stage or changes status; reports need it |
| `task` | due day, optional exact time, assignee, linked contact, company or deal |
| `activity` | the timeline: type, actor, record links, source id, occurred at |
| `note` | |
| `conversation`, `message` | a chat on an account, linked to a contact when known; direction and delivery state |
| `calendar_event`, `calendar_event_contact` | copied meetings and who they are with |
| `integration_account` | a bot or a Google account: sealed token, status |
| `google_account` | granted scopes, sync cursors and errors of a Google account |
| `mail_synced_address` | contact addresses whose earlier mail has been copied |
| `automation_rule`, `automation_run` | run has a unique idempotency key |
| `saved_view` | |
| `assistant_chat`, `assistant_message` | a person's chats with the assistant, with tool calls and results; go with the membership |

- IDs are UUIDv7. Deletes of records are soft (`deleted_at`) so they can be undone; a separate hard delete
  serves privacy requests.
- Custom fields, when wanted: a `field_definition` table plus a `custom jsonb` column. Not EAV.
- A task's `due_on` is the calendar day where the user is and `due_at` the exact moment, so that a task with no
  time stays on its day.
- Pipelines and stages are soft-deleted, because the stage history points at them.
- Never sum mixed currencies. Reports count money in one chosen currency at a time, so no exchange rates are stored.
- Reports rebuild a past month from `deal_stage_history`; `reports/queries.ts` says what has no history.

## 5. Integrations

A chat provider lives in `integrations/<provider>` and gives the inbox two things: a parser from its payloads to
`InboundMessage`, and a `ChannelAdapter` that sends (`integrations/channel.ts`). Setting an account up is particular
to each provider and is not part of the interface. `telegram` and `simulator` exist. Email and calendar get their
own interfaces; do not force them into the chat one.

- **In:** the webhook (or, on a developer's machine, long polling) saves the message in one transaction with its
  conversation and timeline entry. The provider's message id is unique per chat, so a repeated delivery is skipped.
  This is a few inserts, so it runs in the request and not in a job; a failure answers 500 and is delivered again.
- **Who it is:** a new chat is linked to the one contact with that Telegram handle, if exactly one has it. Linking or
  unlinking moves the chat's timeline entries with it.
- **Out:** the message is saved as `pending` and a `pg-boss` job sends it. The job claims the message first, so
  running twice sends once, and it is never retried by itself: the sender sees that it failed and decides.
- **Live:** `GET /events` is a server-sent event stream that says which conversation changed; the browser fetches it
  again. Events pass through memory, which works while one process serves everything.
- **Tokens** are sealed with AES-256-GCM (`platform/crypto.ts`) using `ENCRYPTION_KEY`, or a key derived from
  `BETTER_AUTH_SECRET`. Changing that secret means connecting the accounts again.
- A free host that has gone to sleep wakes on the webhook, so the first message after a pause takes longer.

| Provider | Facts that shape the code |
| --- | --- |
| Telegram bot | Long polling locally, webhook in production |
| Telegram Business | A normal bot connected to the account; receives `business_message`; replies limited to chats with incoming messages in the last 24 hours |
| Gmail | Ask only for mail from or to contact addresses (`messages.list` with `q`); `history.list` would mean reading everyone else's headers to filter them. Poll; push later needs Pub/Sub |
| Google Calendar | Store `syncToken`; on 410 list the window again and reconcile. Push channels expire and are not renewed automatically |
| WhatsApp Cloud API | Free-form messages only within a 24-hour window, templates otherwise; needs a public webhook |

Expose the reply window in the UI before the user types, not as a send error.

### Google (sign-in)

`modules/identity/google.ts` configures better-auth's Google provider; `GET /api/sign-in-options` says whether to
show the button, and Google returns to `/api/auth/callback/google`. It asks for `openid email profile` only, without
`include_granted_scopes`, stores no Google token, accepts only a confirmed address and links no accounts by email
(see PLAN.md, "Phase 4b").

### Google (email and calendar)

- One account per workspace, connected by the owner at `/oauth/google/start`; Google returns to
  `/oauth/google/callback`. State and the PKCE verifier travel in a sealed, HttpOnly cookie tied to the person
  and workspace that started. Only a verified address listed in `GOOGLE_ALLOWED_EMAILS` is kept; for any other
  the grant is revoked and nothing is stored. The feature is off without the client id, secret and list.
- The refresh token is sealed in `integration_account`; access tokens stay in memory. `invalid_grant` drops the
  token and marks the account to be connected again. Disconnecting revokes, and deletes upcoming meetings.
- A person may grant some scopes and refuse others; `google_account.scopes` says what works.
- Email and calendar have interfaces of their own (`integrations/email.ts`, `integrations/calendar.ts`).
  Emails are conversations and messages, one conversation per thread; bodies are plain text only.
- **Sync:** a scheduled job queues one `google.sync` job per account every two minutes, and "sync now" queues
  the same. The queue's `exclusive` policy allows one per account, waiting or running. `syncMail` and
  `syncCalendar` get their cursor and return the next, so a failed run is repeated from the same place.
- **Calendar:** every meeting of the primary calendar from 30 days back to 180 ahead is copied, also one with no
  contact, as the task calendar shows the whole day; descriptions are not. Declined meetings and entries that are
  not meetings (focus time, out of office, working location, birthdays) are left out. A sync token reports only
  changes, so once a day everything is listed again, which moves the window on and drops what is gone. Contacts
  are matched by attendee and organizer address on every run, which finds a contact or address added later.
- The simulator adds test meetings (ids starting `test:`) when it is switched on, and removes them when off.
- **Mail:** each contact address gets its own first copy of 30 days (`mail_synced_address`), then is asked for
  since the last run. Gmail's search is loose, so every message's addresses are compared exactly before it is
  saved. A run fetches at most 80 messages, to stay under Gmail's quota, and the next one goes on. Ids of synced
  messages and their timeline entries are made for the time the mail was sent, as ids give the order.
- **Sent mail** carries a `Message-ID` saved before the send, by which its copy in the mailbox is recognised; an
  advisory lock per account makes the sync and the send job take turns.
- Google's answers are checked with Zod (`integrations/google/http.ts`). Request logs drop every query
  string: Google's redirect holds the authorization code, and tRPC reads hold search text.
- Tests use `test/fake-google.ts`, which `GOOGLE_API_URL` points the app at.

### AI assistant

- The model is reached through any OpenAI-compatible address (`LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`), such as a
  LiteLLM proxy. Without all three the assistant is off; demo copies do not have it yet.
- **Rights:** every tool calls the app's tRPC procedures as the asker (`modules/assistant/tools.ts`), so roles, input
  checks and mail visibility are those of the screens. The tools only read.
- **Asking:** `POST /api/assistant/chat` answers with server-sent events (`AssistantEvent` in `packages/shared`),
  with the origin check. Closing the request stops the model; so does removing the person from the workspace.
- **Limits:** one reply at a time and 10 questions a minute per person (in memory), 8 model calls, about 40,000
  tokens and 120 seconds per reply. The model is given the end of a chat, not all of it.
- Logs hold the kind of a failure, never its message: providers quote the request in it.
- **Record links:** `assistant.messages` returns the records each answer names, taken from its tool results
  (`modules/assistant/mentions.ts`), never from the model's words. Answers are shown as plain text.
- **Screen:** `features/assistant`. Its state lives outside the panel, so closing it does not stop a reply.
- Tests use `test/fake-llm.ts`; the browser tests run it through `e2e/fake-llm.ts`.

## 6. Events and automation

- A service announces a change with `ctx.jobs.emit(tx, event)` (`deal.won`, `lead.new`), which queues a pg-boss
  job in the same transaction, so neither is lost (`platform/jobs.ts`).
- A rule is a trigger with its conditions and actions, stored as JSON and validated with Zod
  (`packages/shared/src/automation.ts`). Each trigger is a file in `modules/automation/triggers`, which turns a
  rule into occasions: what set it off, under what key, and what to do.
- The engine saves the run and what it did in one transaction. The run's key is unique, so a job delivered
  twice acts once. A refusal (no owner, stage deleted) is logged; anything else is thrown and retried.
- Actions go through the other modules' services, as the workspace owner, with `ctx.automation` set and no
  `ctx.jobs`: the timeline names the rule, and nothing further is set off.
- Time-based triggers run from a scheduled job.

## 7. Search, sorting and Ukrainian text

- PostgreSQL has no built-in Ukrainian text-search configuration. For names, companies, phones and emails
  use `pg_trgm` (substring and typo tolerance). Note bodies are matched with `ILIKE`,
  which a trigram index serves. Full-text search with the `simple` configuration is an option for message bodies
  later; a Ukrainian hunspell dictionary may not be installable on managed hosting.
- Ranking measures `word_similarity` only for near misses. A row that contains the word is graded by where it
  sits (whole word, start, middle), as trigram scoring of thousands of rows took most of a common search.
- Global search compares `workspace_id::text` when the words have trigrams, so the planner cannot choose the
  `workspace_id` b-tree and score every row of a large workspace. With stale statistics it did, which was
  several times slower. `search/plan.test.ts` checks the plan.
- The database must be UTF-8 with a non-`C` locale. Sort names with an ICU collation so і, ї, є, ґ land
  correctly.
- Normalise phones to E.164 and unify apostrophe variants (’ ʼ ') before storing search keys.

## 8. Performance

- Cursor pagination everywhere; virtualise long tables and timelines.
- Index by the real queries, all starting with `workspace_id`; check plans against the seeded data.
- Load a record panel in one request; no query per row.
- Prefetch on hover, keep previous data while filtering. Global search asks on every keystroke and shows
  placeholders only when an answer takes over 250 ms.
- Route-level code splitting; a bundle-size check in CI.

## 9. Security

Workspace scoping with tests that prove one workspace cannot read another; role checks on the server;
tokens encrypted with a key from the environment; webhook signature or secret verification; rate limits on
auth and public endpoints; sanitised rendering of email HTML in a sandbox.

Rules that hold in every phase:

- **Roles:** `ownerProcedure` refuses members. `ServiceContext.role` narrows what a member reads of copied Google
  data: a new query over meetings or mail has to apply `meetingShared` (`calendar/visibility.ts`) or `threadShared`
  (`messaging/visibility.ts`). Both rest on `contact_channel.vouched`, which only an owner's own action sets.
  A removal locks the membership before any record, so a write that names a member does too (`assertMember` first).
  `team.test.ts` fails when a procedure is added without saying who may call it.
- **Markup:** stored text is rendered as text. A link built from stored data allows only `http`, `https`, `mailto`
  and `tel`. `scripts/check-banned.ts` fails lint on `innerHTML` and its relatives, `eval` and `sql.raw`.
- **SQL:** values reach the database only as parameters, through Drizzle or its `sql` template. Sort and filter
  fields come from a fixed list.
- **Headers:** `platform/security.ts` sets them on every response. A new outside resource (font, image, API) has to
  be added to the content security policy there.
- **Origins:** no CORS headers. A tRPC request other than GET must carry the app's own `Origin`; better-auth checks
  its routes itself. A webhook route stays outside that check and verifies a signature or secret instead.

## 10. Testing

- **Services:** Vitest against a real PostgreSQL (the `nytka_test` database), no database mocks.
- **Adapters:** recorded provider payloads as fixtures.
- **End to end:** a few Playwright flows matching the phase exit checks, plus accessibility checks.

## 11. Local development

- PostgreSQL 18 runs in Docker through [docker-compose.yml](../docker-compose.yml). The app itself runs
  directly on Node for fast reloads.
- Docker Desktop is installed per user; if `docker` is not found, its CLI is in
  `%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin`.
- Verified on this image: `uk-x-icu` collation orders Ukrainian names correctly and `pg_trgm` works on Cyrillic.
- Install pnpm with `npm install -g pnpm`.
- Tests use separate databases in the same container. PGlite is not used.
