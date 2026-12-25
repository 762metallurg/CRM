# Nytka: product plan

**Name:** Nytka (Ukrainian "нитка", thread): every customer has one unbroken thread of history and a next step.
Working name, chosen for now.

## 1. What we are building

**Audience:** a portfolio project, designed as if for a sales team of 2–20 people that talks to customers
through Telegram, email and calls. Reviewers will spend a few minutes in a live demo, so the demo matters
as much as the code.

**One-line positioning:** the CRM where you always see what to do next, and the whole conversation is already there.

**Not building:** marketing campaigns, invoicing, a help desk, a visual workflow builder, custom object
types, native mobile apps, billing.

## 2. What the research says

| Product | Take | Avoid |
| --- | --- | --- |
| Pipedrive | The pipeline is the home of sales work; very low learning curve | Add-ons that feel bolted on |
| Attio | Polished, flexible tables and views | Modelling decisions before first use; reviewers call reporting weak |
| HubSpot | One timeline per record, broad integrations | Configuration weight and price steps |
| Twenty (open source, TypeScript) | Proof the stack works for a CRM | A metadata-driven model, far too much for this project |
| Linear (not a CRM) | Instant feedback, keyboard first | A full local-first sync engine |

Most comparison sources are vendor or affiliate blogs, so treat these as direction, not measurement.
Links are in [REFERENCES.md](REFERENCES.md).

**Where we can stand out:** next-action focus, a real unified timeline with Telegram, proper Ukrainian
support, and speed you can feel.

## 3. Scope

### Core
Contacts, companies, deals, pipelines and stages, tasks with a calendar, notes, timeline, global search,
saved views, CSV import/export, duplicate warnings, users and roles (owner, member).

The calendar is a view inside Tasks: month and week, with a list for one day on a phone. It shows tasks
first; Google Calendar meetings join it in Phase 4.

Decided for now:

- CSV import skips a row whose email or phone already belongs to a contact; it does not update that contact.
- Filtering a list by several owners waits until teammates can be invited.

### The four extras, smallest useful version

| Area | First version | Later |
| --- | --- | --- |
| Messengers | Telegram bot: inbox, reply, create lead from chat, link to contact | Telegram Business connection, WhatsApp |
| Email and calendar | Gmail read and send, matched to contacts; Google Calendar meetings; polling | Push notifications, Outlook |
| Automation | Fixed triggers, conditions and actions chosen in a form; run log | More actions, outgoing webhooks |
| Reports | Pipeline value, weighted forecast, win rate, stage conversion, sales cycle, stale deals | Custom report builder |

Example automations: deal idle for N days → task for the owner; new Telegram lead → contact, deal and
notification; deal won → onboarding task.

## 4. Roadmap

Each phase ends with something demonstrable and deployed. Do not start a phase until the previous one meets
its exit check.

| Phase | Contents | Exit check |
| --- | --- | --- |
| **0. Foundation** | Monorepo, database, auth, app shell, i18n, design tokens, CI, deploy. Short spike on the new major versions | Sign in on the deployed URL, switch uk/en |
| **1. Records** | Contacts, companies, tables, record panel, notes, search, CSV import, seed data | Import 10,000 contacts and find one instantly |
| **2. Pipeline** | Deals, kanban, stage history, tasks, task calendar, Today screen, command palette | A full lead-to-won flow using only the keyboard |
| **3. Telegram** | Adapter, simulator adapter, inbox, lead capture, live updates | A message to the bot appears in the inbox within seconds |
| **4. Google** | OAuth, Gmail sync and send, Calendar sync, timeline and task calendar merge | Email and meeting show on the right contact |
| **5. Automation** | Rules, scheduler, run log | An idle deal creates exactly one task |
| **6. Reports** | Dashboard | Figures match hand-checked seed data |
| **7. Showcase** | Public demo, accessibility pass, performance numbers, README with screenshots | A stranger can understand it in two minutes |

Phases 0–2 alone are already a presentable portfolio piece. If time runs short, finish Telegram and
reports, and leave Google for last.

**Phase 0 status:** done. Live at https://nytka.onrender.com (Render, database on Neon, Frankfurt), where
sign-in and the uk/en switch were checked.

**Phase 1 status:** built and reviewed. Still to do: the live exit test (import 10,000 contacts on the deployed
app and find one instantly). See [section 10](#10-where-to-resume).

## 5. Demo mode

Plan it from Phase 1, not at the end.

- Public on the internet.
- One click "Try the demo", no signup, realistic Ukrainian and English seed data.
- Each visitor gets a private copy of the demo workspace, so one visitor cannot spoil it for another.
  Copies expire after 24 hours. Creation is rate limited and the seed stays small to fit free database limits.
- No file uploads and no connecting of real accounts in demo workspaces.
- A **simulator adapter** produces incoming messages and emails, so reviewers see integrations without
  connecting their own accounts.
- Real outbound sending is disabled.

## 6. Quality targets

| Measure | Target |
| --- | --- |
| Visible response to a user action | under 100 ms (optimistic update) |
| LCP / INP | under 2.5 s / 200 ms |
| API p95, seeded with 10k contacts and 100k activities | under 200 ms (warm) |
| Initial JavaScript, gzipped | under 200 KB; charts and editors load on demand |
| Accessibility | WCAG 2.2 AA |

Free hosting sleeps when idle, so the first request after a pause is slow. Measure warm, and show a proper
loading state for the cold case.

## 7. Risks

| Risk | Response |
| --- | --- |
| Scope: four extras is a lot for a portfolio | Phases are independent; cut from the end |
| Google tokens expire after 7 days while the OAuth app is in "Testing" | Use a Personal-mode project for your own account; verify restricted-scope behaviour before inviting others |
| Demo visitors cannot connect Gmail | Simulator adapter |
| WhatsApp needs Meta business setup and charges per message beyond free allowances | Keep it behind the adapter; build later |
| New major library versions | Phase 0 spike; pin exact versions; fall back to the previous major |
| Free-tier terms change often | Check pricing pages at deploy time |
| Personal data from chats and mail | Encrypt tokens, delete/export per contact, no real data in the demo |

## 8. Decisions

| Decision | Why |
| --- | --- |
| Modular monolith | One deploy, clear boundaries, can split later if ever needed |
| PostgreSQL only, pg-boss for jobs | No Redis to run or pay for |
| tRPC | End-to-end types without code generation; webhooks and OAuth stay plain routes |
| Drizzle | Close to SQL, small, also runs on PGlite for tests |
| Optimistic updates, no sync engine | Most of the perceived speed for a fraction of the complexity |
| Telegram before WhatsApp | Free, works locally by long polling |
| `workspace_id` from day one | Cheap now, expensive to add later |
| Calendar is a view inside Tasks, not a sidebar item | It is the same data, and the navigation stays short |

## 9. Settled on 2026-12-25

- Name: Nytka, until a better one appears. Visual direction is in [UX.md](UX.md).
- The demo is public.
- No Viber.
- PostgreSQL runs in Docker ([docker-compose.yml](../docker-compose.yml)).
- A task calendar is in scope. Mockups, including error states and phone layouts, are described in
  [UX.md](UX.md#7-mockups).
- Quick and active filters are shown as 40 px chips, as described in [UX.md](UX.md#4-interaction-rules).
  They are in the mockups, not yet in the app.
- Passwords are hashed with Argon2id (a one-way hash, not reversible encryption). Not yet in the app, which
  uses the better-auth default, scrypt. Do it in its own pull request after the Phase 1 review fixes and
  before Phase 2. Existing accounts must still be able to sign in: verify their scrypt hashes and rehash
  with Argon2id on the next successful sign-in.
- XSS and SQL injection protection is a requirement. Do the hardening in its own pull request after the Phase 1
  review fixes and before Phase 2; the rules then apply to every later phase.
  - **XSS:** send a Content-Security-Policy that runs only the app's own scripts, with `X-Content-Type-Options`,
    `Referrer-Policy` and frame blocking (the app sets none of these today). No `dangerouslySetInnerHTML` or
    `innerHTML`. Links built from stored data allow only `http`, `https`, `mailto` and `tel`. Email HTML
    (Phase 4) is sanitised and shown in a sandboxed frame.
  - **SQL injection:** values reach SQL only as parameters, through Drizzle or its `sql` template. No `sql.raw`
    or string-built queries with user input. Sort and filter fields are chosen from a fixed list.
  - **Checks:** tests that save script and SQL payloads in names, notes, search and CSV import, and confirm they
    stay plain text; a test for the response headers; CI fails on the banned calls.

- CORS, origin checks and the remaining secure headers go with that hardening. They must be in place before
  the demo is public.
  - **CORS:** the SPA and the API share one origin, so send no `Access-Control-Allow-Origin` header. If a second
    origin ever appears, allow it from an explicit list in the configuration; never `*` and never the request's
    `Origin` echoed back, because requests carry cookies.
  - **Origin check:** reject state-changing tRPC requests whose `Origin` is not the app URL. better-auth already
    does this for its routes (`trustedOrigins`). Webhooks are exempt and verify a signature or secret.
  - **Headers:** besides those above, `Strict-Transport-Security` (production only) and `Permissions-Policy`.
    `@fastify/helmet` covers all but `Permissions-Policy`.
  - **Checks:** a test that a foreign origin is refused.

## 10. Where to resume

Delete this section once Phase 1 meets its exit check.

1. Exit test on the live site: import 10,000 invented contacts into a throwaway account and time global search
   and list search, warm. A first attempt was stopped before reporting and may have left data behind.
2. Mark Phase 1 done here and in [CLAUDE.md](../CLAUDE.md).
3. Argon2id passwords, then XSS and SQL injection hardening (section 9), each in its own pull request.
4. Ask the owner before starting Phase 2.
5. Flaky browser test: in `e2e/journey.spec.ts`, focus sometimes does not return to the contact row after Esc
   closes the panel. Seen only in CI, on desktop and phone, since Phase 1 integration. Cause not found.

Local timings on 2026-12-25 after the review fixes (service calls, no network, median of 30): global search
10-42 ms at 10k contacts and 14-81 ms at 20k; list search and count under 10 ms. A word that matches every
contact, such as an email domain, takes global search 133 ms at 10k and 261 ms at 20k.

### How the owner wants the work done

- Ask first when something is unclear.
- Use several agents in parallel where the work is independent, each in its own worktree and pull request.
- A light review on each pull request, an agent that resolves findings, and a medium review at the end of a phase.
- Merge after review and passing CI. Free tiers only.
