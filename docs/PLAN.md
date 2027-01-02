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
- Filtering a list by several owners came with teammates, in Phase 4b (section 12).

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
| **4b. Team** | Sign in with Google; the owner invites employees, who work in the same CRM | A second person signs in with Google, joins the workspace and sees the same records |
| **5. Automation** | Rules, scheduler, run log | An idle deal creates exactly one task |
| **6. Reports** | Dashboard | Figures match hand-checked seed data |
| **7. Showcase** | Public demo, accessibility pass, performance numbers, README with screenshots | A stranger can understand it in two minutes |
| **8. AI assistant** | Chat with an agent that reads the CRM and carries out tasks, through LiteLLM (section 16) | Asked in Ukrainian to add a task for an idle deal, it finds the deal, shows the change and makes it once confirmed |

Phases 0–2 alone are already a presentable portfolio piece. If time runs short, finish Telegram and
reports, and leave Google for last.

**Phase 4b**, added on 2026-12-26, to be settled when it starts: how invitations reach people (no email service is
set up, so an invite link is the simple way), what a member may not do, what happens to a member's records when
they are removed, and filtering lists by several owners. Google sign-in adds a second redirect URI to the Google
client. Check then whether people who only sign in count towards the unverified app's 100-user cap.

**Phase 0 status:** done. Live at https://nytka.onrender.com (Render, database on Neon, Frankfurt), where
sign-in and the uk/en switch were checked.

**Phase 1 status:** done on 2026-12-25. On the live site, 10,000 contacts imported in 9 s. A single contact was
then found by name, part of a name, a typo, phone or email in 81-93 ms (global search, median, including about
50 ms of network). The slowest query, a word matching every contact, took 153 ms. Measured through the API.

**Phase 5 status:** built on 2026-12-26, see section 13.

**Phase 2 status:** done on 2026-12-25. The keyboard-only flow from lead to won (`e2e/keyboard.spec.ts`) was run
against the live site and passed. Pipeline settings were included; importing deals and saved views were not.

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
| Google tokens expire after 7 days while the OAuth app is in "Testing" | Publish the app ("In production"), unverified; fewer than 100 users and only listed addresses (section 11) |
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
  Deals and tasks use them; the contact and company lists do not yet.
- Passwords are hashed with Argon2id (a one-way hash, not reversible encryption), using Node's own
  `crypto.argon2` with 19 MiB of memory, 2 passes and 1 lane. Accounts that still hold a better-auth scrypt
  hash are verified against it and rehashed with Argon2id on their next successful sign-in.
- XSS and SQL injection protection is a requirement. Do the hardening in its own pull request after the Phase 1
  review fixes and before Phase 2; the rules then apply to every later phase.
  - **XSS:** send a Content-Security-Policy that runs only the app's own scripts, with `X-Content-Type-Options`,
    `Referrer-Policy` and frame blocking. No `dangerouslySetInnerHTML` or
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

## 10. Phase 3

Done: started on 2026-12-25, exit check passed with a real bot on the live site on 2026-12-26. Decided with the owner:

- Each workspace connects its own bot by pasting the token under Settings; the token is stored encrypted.
- The inbox is text only. An incoming attachment is shown by its kind and caption.
- A simulator can be switched on in any workspace, clearly marked, and makes up incoming messages.
- Each pull request is merged once its review is resolved and CI has passed.

Order of work: the server (tables, adapters, webhook, send job, live stream, API), then the screens in parallel
(inbox; settings, simulator, Today and timelines), then a medium review and a test with a real bot on the live site.

Left open after Phase 3:

- Done on 2027-01-01: the browser asks before leaving while a change has not reached the server (on its way,
  queued or made offline) or a message has not been accepted. Changes are sent at once; Undo takes them back, so
  nothing waits for its window.
- A failed reply that the server holds can be retried but not deleted.
- On touch screens Enter makes a new line and the button sends.
- What a member who is not the owner sees has not been checked on screen: members cannot be added yet.
- A browser test can still time out when the machine is overloaded.

Left open after Phase 2:

- Not built from the mockups: a day view in the calendar, the phone day sheet, deal import and export, bulk actions
  in the deals table.
- Filter chips are on the new screens; the contact and company lists do not use them yet.
- The command menu has not been tried with a real screen reader.

The owner's way of working: ask when something is unclear; independent work goes to parallel agents, each in its
own worktree and pull request; a light review on each pull request and a medium review at the end of a phase;
merge after review and passing CI; free tiers only.

## 11. Phase 4

Started on 2026-12-26. Decided with the owner:

- **Gmail:** only mail to or from an email address saved on a contact is copied, the last 30 days at first.
  Everything else never leaves Gmail.
- Only the addresses in `GOOGLE_ALLOWED_EMAILS` may be connected. An empty list means nobody.
- **Calendar:** read-only meetings from the primary calendar.
- Each pull request is merged once its review is resolved and CI has passed.

Defaults taken: email bodies are plain text (HTML is converted to text and never rendered, which replaces the
sandboxed frame in section 9); you can reply in a thread and write a new email to a contact; one Google account
per workspace, connected by the owner; members see the copied mail; polling, no push.

Order of work: the foundation (connecting, tables, interfaces, sync job), then in parallel Gmail sync and send,
Calendar sync, and the screens; then a medium review and a test with a real account on the live site.

### Google Cloud setup, once

Done by the owner in [Google Cloud console](https://console.cloud.google.com). It is free.

1. Create a project, for example `nytka`.
2. **APIs & Services → Library:** enable **Gmail API** and **Google Calendar API**.
3. **Google Auth Platform → Branding:** app name, support email, developer contact email.
4. **Audience:** user type **External**. Then **Publish app**, so that the publishing status is
   **In production**. In "Testing" the access expires after 7 days. Do not submit for verification.
5. **Data access → Add or remove scopes:** `openid`, `.../auth/userinfo.email`,
   `https://www.googleapis.com/auth/gmail.readonly`, `https://www.googleapis.com/auth/gmail.send`,
   `https://www.googleapis.com/auth/calendar.events.readonly`.
6. **Clients → Create client:** type **Web application**, with these **Authorised redirect URIs**, exactly:
   - `https://nytka.onrender.com/oauth/google/callback`
   - `http://localhost:5173/oauth/google/callback`

   No JavaScript origins are needed. Copy the client ID and the client secret; keep the secret out of the
   repository.
7. On Render, under the service's **Environment**, set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and
   `GOOGLE_ALLOWED_EMAILS` (your Google address; several are separated by commas). For local work put the same
   three in `.env`.

When connecting, Google warns "Google hasn't verified this app": choose **Advanced**, then continue to the app.
Tick all the permissions; one left unticked switches that part off. This is allowed for an app with fewer than
100 users. Google can also end the access later (a changed password, six months unused, or removed in the
Google account); Nytka then asks to connect again. A work account may be blocked by its administrator.

The server polls only while it is awake, and a free host sleeps when idle.

## 12. Phase 4b: team

Started on 2026-12-26. Decided with the owner:

- **Invite link.** The owner enters an email, copies a link and sends it themselves. It works once, only for that
  address, for 7 days, and can be revoked. Only a hash of the token is stored; the token travels after the `#` of
  the link and in request bodies, so it reaches no log.
- **Members** see and edit all contacts, companies, deals and tasks and use the inbox, replying and sending mail
  included. Only the owner manages people, integrations, pipelines, and import and export. The server enforces
  this; the screens then hide what would be refused.
- **Google data: only the owner's contacts.** A member sees mail and meetings only for email addresses the owner
  put in or took over ("vouched for"). Otherwise a member could read the owner's mail with anyone, a doctor say, by
  adding a contact with that address. What exists at the time of release counts as the owner's.
  - The mark is on the address, not the contact. An address a member adds or changes, on anybody's contact, is not
    vouched for. Giving a contact to the owner, or records passing to them when a member is removed, changes
    nothing: only the owner's own action does.
  - The contact shows "Not shared with the team yet" under such an address, with **Share** for the owner. The owner
    typing or changing an address vouches for it too.
  - A meeting is shown when a guest is a live contact at a vouched address. A mail thread is shown when its contact
    is live and every message, the reader's own aside, is to or from a vouched address. It is all or nothing, so that
    no preview, count or reply address says anything about a hidden message. One forward to an unshared address
    takes the thread from members until the owner shares it.
  - So a member who adds a new lead and writes to them sees their letter, but not the answer until the owner shares
    the address.
  - Member removing an address and pressing Undo brings it back unshared. A contact the owner deleted cannot be
    restored by a member.
  - Mail with an unshared address does not move the contact's "last activity".
  - Other meetings are the owner's alone, as are threads whose contact was deleted or unlinked.
- Each pull request is merged once its review is resolved and CI has passed.

Defaults taken:

- One workspace per user. An invited person joins the inviting workspace; the empty one made at their first visit
  is removed. A workspace that holds records or connected accounts, or has a team, is never removed or merged:
  the invitation is refused and nothing changes. The owner can invite another address.
- Removing a member ends their sessions and live streams at once and gives their contacts, companies, deals and
  tasks, finished and deleted ones included, to the owner. Notes, messages and history stay under their name.
  Signing in later, they get an empty workspace of their own.
- There is one role to invite, so the invite form has no role to choose.
- With email and password, the address of a new account is not verified, so the link itself is what proves the
  invitation was received.
- A member may still create the first pipeline of a workspace that has never had one, as work needs one. A member
  may not restore a deal whose pipeline was deleted, unlink a Google mail thread from its contact, or check Google
  for new mail.
- The owner filter on contacts and deals takes several owners.
- A signed-out invitee is sent to `/login?redirect=/invite` and comes back after signing in either way; the token
  waits in the tab's storage, never in an address. Acceptance takes the link and a matching address; a confirmed
  address is not required.

### Sign in with Google

It uses the same client as section 11 (`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`); without them there is no
button. `GOOGLE_ALLOWED_EMAILS` does not limit who may sign in, only which mailbox may be connected.

**To do once, by the owner:** in Google Cloud console, **Google Auth Platform → Clients →** the existing client
**→ Authorised redirect URIs**, add exactly:

- `https://nytka.onrender.com/api/auth/callback/google`
- `http://localhost:5173/api/auth/callback/google` (local work)

The two `/oauth/google/callback` addresses stay. Any difference in scheme, path or trailing slash gives
`redirect_uri_mismatch`, and a change in the console can take a few minutes to apply.

**Test users.** While the publishing status is "Testing", people who only sign in (`openid`, `email`, `profile`)
do **not** have to be listed as test users: Google names this as the only exception, with no warning screen and no
7-day expiry ([Manage app audience](https://support.google.com/cloud/answer/15549945)). The exception ends for a
request that asks for anything else, so connecting Gmail and Calendar in "Testing" still needs the test user list.
The project is "In production" (section 11), where the list does not apply.

**The 100-user cap** of an unverified app counts people who are shown the "unverified app" screen
([Google's page](https://support.google.com/cloud/answer/7454865)), which Google shows for sensitive and restricted
scopes. That sign-in alone therefore does not count is our reading; Google does not say so outright.

**Accounts with the same email.** Password sign-up does not prove who owns an address, so a Google sign-in is never
joined to a password account: anyone who registered someone else's address first would end up sharing the account
with them. Such a person is told to use the password. The other way round, sign-up refuses an address that a Google
account already has. The cost: Nytka sends no email, so someone whose address was registered by another person
cannot reclaim it by themselves, and an existing user cannot add Google to their account. Joining them would need
proof of the address first.

**For invitations:** `/login?redirect=/some/path` returns to that path after signing in by either way (only paths
on this site). Google's address is confirmed and a password account's is not, so an invitation rests on its secret
link as well as the matching address.

## 13. Phase 5: automation

Started on 2026-12-26, before the Phase 4 test with a real Google account was done. Decided with the owner:

- **Notification** in "new lead → contact, deal and notification" is a task, which shows on Today.
- **Only the owner** creates, edits, switches and deletes rules. Members see the rules and the run log.

What a rule can do:

| Trigger | Conditions | Actions |
| --- | --- | --- |
| Deal has no activity for N days | stages, amount at least | tasks |
| Deal is won | stages, amount at least | tasks |
| New person writes to the Telegram bot (or the simulator) | none | contact, deal, tasks |

Defaults taken:

- Activity is the deal's own (notes, stage moves, finished tasks) and that of its contacts (their messages).
- A deal gets one run for each stretch without activity, and one for being won, however often it is checked.
- An event's rules run about 10 seconds later, so that taking the change back in that time cancels them.
- What a rule does sets off no other rule. The timeline says which rule did it.
- Time-based rules are checked every 15 minutes while the server is awake, when it starts and when a rule changes.
  A free host that sleeps checks them when it wakes.
- A rule switched on over many neglected deals catches up 100 at a time.
- The log shows the latest 50 runs. A deal or chat that a condition leaves out is logged as skipped for "won"
  rules only; idle rules would otherwise log every deal they pass over.

## 14. Phase 6: reports

Built on 2026-12-30. Decided with the owner:

- **Currencies:** money is counted in one currency at a time, with a switch when a pipeline has more than one. No
  exchange rates.

What the figures mean:

- A month is a calendar month in Europe/Kyiv. Each figure is compared with the month before.
- **Pipeline value** and **forecast** (amount × stage probability): deals open when the month ended.
- **Win rate:** won out of all deals closed within the month. **Sales cycle:** average days from creating a deal to
  winning it, for those won within the month.
- **Stage conversion:** of the deals created in the 90 days before the month ended, the share that entered each
  stage or a later one, or was won.
- **Stalled deals:** open, with no activity for 7 days (the deal's or its contacts'), as of today whatever the month.
- A past month is rebuilt from the stage history, with today's amounts and probabilities. Deleted deals are left out.
- Members see reports too.

The charts are plain HTML bars with their values written out, so Recharts was not added.

## 15. Phase 7: public demo

The first part of Phase 7, built on 2027-01-01 to the description in section 5. Defaults taken:

- **Try the demo** on the sign-in page makes a throwaway user (an address under `.invalid`, a password nobody is
  told) who owns a private copy: 60 contacts, 36 deals dated over the last two months, tasks, three new Telegram
  chats, two emails, test meetings and one "deal gone quiet" rule, in Ukrainian or English.
- A copy lasts 24 hours; an hourly job deletes it with its user. A sleeping host deletes it when it wakes.
- One address may make 5 copies an hour, and 200 may exist at once.
- The server refuses a demo copy: connecting Telegram or Google, inviting or joining, and CSV import. The screens
  hide them. Export works.

Then, the same day: the README with screenshots and the measured times; automated accessibility checks of every
screen, which passed without changes. Search for a word every contact has was over the 200 ms target (section 6) at
about 230 ms p95; a text index on notes and cheaper ranking brought it to 94 ms. Open: INP is not measured; no screen
reader pass has been done.

## 16. Phase 8: AI assistant

Added to the plan on 2027-01-01. Status: the spike, the server side and the chat screen are built (reading only); it
has not been tried with a hosted model. A chat in which a signed-in user asks about their CRM and has tasks
done for them. Models are reached through [LiteLLM](https://docs.litellm.ai/).

### First version

- A chat panel, full screen on a phone, opened from the navigation, the command menu or a shortcut.
- Replies appear as they are written, with a Stop button. Each step is shown ("Searching deals…"), and records
  in an answer open their panel.
- Earlier chats are kept. A chat is private to the person who wrote it, the owner included, as it may hold mail
  that others do not see.
- Ukrainian and English: it answers in the language it is asked in.
- The open record is passed along, so "write a note on this contact" works.
- Not in the first version: voice, file uploads, web browsing, running by itself on a schedule, several agents.

### How it works

- **Gateway:** the server speaks the OpenAI-compatible API, set by `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL`.
  That address is a LiteLLM proxy, so changing the model or provider is configuration. Without the three, the
  feature is off. Provider keys stay with LiteLLM.
- **Agent loop:** the [AI SDK](https://ai-sdk.dev) (`ai`, `@ai-sdk/openai-compatible`) in a new
  `modules/assistant`: tools with Zod schemas, streaming and approval of tool calls. The OpenAI Agents SDK is the
  alternative if this falls short. Steps and tokens per request are capped.
- **Streaming:** the reply runs in the request, not in a pg-boss job, as someone is waiting for it. The route keeps
  the origin check and has its own rate limit.
- **Tables:** `assistant_chat` and `assistant_message` (text, tool calls, their results and approvals), scoped by
  workspace and user, deleted with the membership.

### What the agent can do

It gets data through tools, as needed, not as a copy of the CRM in the prompt. Results are short and paged.

| Area | Reads | Changes, once confirmed |
| --- | --- | --- |
| Contacts, companies | search, record, timeline | create, edit, add a note |
| Deals | list, record, pipelines and stages | create, edit, move, close as won or lost |
| Tasks, calendar | due and overdue, by record; meetings | create, edit, finish |
| Inbox and mail | chats, threads | draft a reply; send it |
| Reports | the dashboard figures and stalled deals | none |
| Team | who can be assigned | none |

The prompt itself holds only today's date and time zone, the user's name, role and language, and the open record.

Deleting, import and export, people, integrations, pipelines and automation rules are left to the screens.

### Rules

- **Same rights as the user.** A tool passes the same role, demo and input checks as the matching tRPC procedure.
  These are in the routers, so calling a service directly would skip them. A member reads only the mail and meetings
  the screens show them.
- **Confirm before changing.** Every change is shown as a card with what will change, and runs only after the user
  accepts it. A message or email is shown in full, with its recipient, and is never sent without that. The server
  holds the pending call, so the browser cannot alter it, and it runs at most once.
- **Messages and mail are untrusted.** Anyone can write to the bot, and their text may try to instruct the agent.
  It is passed as data, no tool reaches outside the CRM, and answers are rendered as text, without remote images or
  outside links.
- What the agent does is written to the timeline like any other change, marked as done through the assistant.
- Logs hold no prompts or replies.

### Order of work

1. Spike: LiteLLM in Docker, one model that calls tools reliably in Ukrainian, where to host the proxy.
2. Server: tables, gateway, agent loop, read tools, streaming.
3. Chat screen (mockups in [UX.md](UX.md) first).
4. Change tools and confirmation cards.
5. Demo limits, then a medium review and a test with a real model on the live site.

Tests use a fake OpenAI-compatible server, as the Google tests do. They cover what a member and another workspace
cannot reach, that nothing changes without confirmation, and that an instruction inside a message does not act.

### Spike results

Run on 2027-01-01, details in [spikes/litellm](../spikes/litellm/README.md).

- LiteLLM, the AI SDK, tool calls, approval and streaming work together on Node 26.
- A small local model (`qwen3.5:4b`) passed all seven Ukrainian and English tool scenarios, three runs each. It is
  far too slow on a CPU for use.
- The proxy does not fit on Render's free service: it ran out of memory at 512 MB. With 1 GB it ran.
- After a rejected change the model has to be told not to propose it again.
- Left: try hosted models, and choose one and the hosting.

### Server (step 2)

Built on 2027-01-01, see [ARCHITECTURE.md](ARCHITECTURE.md#ai-assistant). Defaults taken:

- 15 read tools. Changing anything waits for step 4; asked to, the assistant says what to do on screen.
- Demo copies are refused until they have limits of their own (step 5).
- Checked by hand with the spike's local model through LiteLLM: two Ukrainian questions about overdue tasks and a
  deal's amount got the right answers (the first ran into the 120-second limit near its end, on a CPU).

### Chat screen (step 3)

Built on 2027-01-02, see [UX.md](UX.md#3-key-screens). Defaults taken:

- A panel over the page, as the record panel is. It is offered only when a model is set up, so the deployed site
  shows nothing until the three settings are there.
- Records under an answer are the ones the tools returned **and** the answer names. The model writes no links.
- Earlier chats can be reopened, not deleted or renamed.

### To settle before starting

| Question | Proposed |
| --- | --- |
| Where LiteLLM runs when deployed. Its docs start load tests at 4 GiB a worker; Render's free service has 512 MB | It does not fit on Render free (spike). Point the server at a provider's OpenAI-compatible address in production and keep LiteLLM for local work |
| Which model. Only free tiers are used so far, and their limits are tight | Pick in the spike |
| What a provider may do with the data. On Gemini's unpaid tier Google may use it and people may read it, and apps for users in the EEA, Switzerland or the UK must use the paid one | Use only a provider that does not train on it. Check Google's rules for Gmail and Calendar data before the agent reads them |
| The public demo | Demo data only, a few messages per copy and a daily total; switched off when the limit is reached |

Install LiteLLM from its official Docker image, pinned to a version: its PyPI releases 1.82.7 and 1.82.8 carried
credential-stealing code ([LiteLLM's notice](https://docs.litellm.ai/blog/security-update-march-2026)).
