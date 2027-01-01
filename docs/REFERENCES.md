# References

Researched 2026-12-25. Limits and prices change; re-check before relying on them.

## Official documentation

| Area | Link |
| --- | --- |
| TypeScript | https://www.typescriptlang.org/docs/ |
| Node.js | https://nodejs.org/docs/latest/api/ |
| pnpm workspaces | https://pnpm.io/workspaces |
| React | https://react.dev |
| Vite | https://vite.dev |
| TanStack Router | https://tanstack.com/router/latest |
| TanStack Query | https://tanstack.com/query/latest |
| TanStack Table | https://tanstack.com/table/latest |
| TanStack Virtual | https://tanstack.com/virtual/latest |
| Tailwind CSS | https://tailwindcss.com/docs |
| shadcn/ui | https://ui.shadcn.com |
| cmdk | https://github.com/pacocoursey/cmdk |
| dnd-kit | https://dndkit.com |
| React Hook Form | https://react-hook-form.com |
| i18next | https://www.i18next.com |
| Recharts | https://recharts.org |
| Fastify | https://fastify.dev/docs/latest/ |
| tRPC | https://trpc.io/docs |
| Zod | https://zod.dev |
| Drizzle | https://orm.drizzle.team |
| better-auth | https://www.better-auth.com/docs |
| pg-boss | https://github.com/timgit/pg-boss |
| PGlite | https://pglite.dev |
| PostgreSQL | https://www.postgresql.org/docs/current/ |
| pg_trgm | https://www.postgresql.org/docs/current/pgtrgm.html |
| Vitest | https://vitest.dev |
| Playwright | https://playwright.dev |
| Biome | https://biomejs.dev |

## Integrations

| Topic | Link |
| --- | --- |
| Google OAuth, token expiry | https://developers.google.com/identity/protocols/oauth2 |
| When verification is not needed | https://support.google.com/cloud/answer/13464323 |
| Restricted scopes | https://support.google.com/cloud/answer/13464325 |
| Gmail API | https://developers.google.com/workspace/gmail/api/guides |
| Gmail sync | https://developers.google.com/workspace/gmail/api/guides/sync |
| Gmail push | https://developers.google.com/workspace/gmail/api/guides/push |
| Calendar sync | https://developers.google.com/workspace/calendar/api/guides/sync |
| Calendar push | https://developers.google.com/workspace/calendar/api/guides/push |
| Telegram Bot API | https://core.telegram.org/bots/api |
| Telegram connected business bots | https://core.telegram.org/bots/api#businessconnection |
| grammY (Telegram library) | https://grammy.dev |
| WhatsApp Cloud API | https://developers.facebook.com/docs/whatsapp/cloud-api/get-started |

## AI assistant

Added 2027-01-01.

| Topic | Link |
| --- | --- |
| LiteLLM proxy, sizing | https://docs.litellm.ai/docs/proxy/prod |
| LiteLLM security notice, March 2026 | https://docs.litellm.ai/blog/security-update-march-2026 |
| AI SDK, tools and approval | https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling |
| AI SDK, OpenAI-compatible providers | https://ai-sdk.dev/providers/openai-compatible-providers |
| OpenAI Agents SDK (alternative) | https://openai.github.io/openai-agents-js/ |
| Gemini API terms | https://ai.google.dev/gemini-api/terms |
| Google API user data policy | https://developers.google.com/terms/api-services-user-data-policy |

## UX and accessibility

| Topic | Link |
| --- | --- |
| WCAG 2.2, dragging movements | https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements |
| WCAG 2.2 quick reference | https://www.w3.org/WAI/WCAG22/quickref/ |
| ARIA patterns | https://www.w3.org/WAI/ARIA/apg/ |
| Core Web Vitals | https://web.dev/articles/vitals |
| Why Linear feels instant | https://performance.dev/how-linear-feels-instant |
| CRM UX overview (vendor blog) | https://www.eleken.co/blog-posts/crm-ux-design |

## Market comparison (vendor and affiliate blogs, directional only)

- https://ziellab.com/post/attio-vs-pipedrive-2026-revops-honest-comparison
- https://devtoolpicks.com/blog/hubspot-vs-attio-vs-pipedrive-indie-hackers-2026
- https://www.coffee.ai/articles/attio-crm-reviews-comparisons-2026/
- https://www.capterra.com/compare/152373-132666/Pipedrive-vs-HubSpot-CRM
- Twenty, open-source reference: https://github.com/twentyhq/twenty

## Hosting candidates

Render for the app, Neon for PostgreSQL. Both sleep when idle; Render's free database expires, so do not use it.

- https://render.com/pricing
- https://neon.com/pricing

## npm versions on 2026-12-25

typescript 7.1.2 · react 19.3.1 · vite 8.4.6 · @tanstack/react-router 1.172.1 · @tanstack/react-query 5.108.9 ·
@tanstack/react-table 9.3.8 · fastify 5.12.10 · @trpc/server 11.37.2 · drizzle-orm 0.45.4 (rc: 1.0.0-rc.6) ·
zod 4.6.7 · better-auth 1.7.32 · pg-boss 12.43.0 · pglite 0.6.4 · tailwindcss 4.3.5 · @dnd-kit/core 6.3.1 ·
i18next 27.2.17 · vitest 5.1.2 · @playwright/test 1.66.1 · @biomejs/biome 2.6.12 · grammy 1.48.0

Start with Drizzle 1.0 RC (pinned) to avoid migrating its API later; fall back to 0.45 if Phase 0 finds
problems with better-auth or pg-boss.
