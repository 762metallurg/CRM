# Spike: LiteLLM for the AI assistant

Step 1 of [PLAN.md](../../docs/PLAN.md), section 16. Run on 2027-01-01. Throwaway code: the app does not use it.

## Run it

```
docker compose -f spikes/litellm/compose.yml --profile local up -d
docker compose -f spikes/litellm/compose.yml --profile local exec ollama ollama pull qwen3.5:4b
cd spikes/litellm && pnpm install --ignore-workspace
node eval.ts local 3    # tool calling, 7 scenarios
node flow.ts local      # streaming, accept and reject
```

For a hosted model, set `GEMINI_API_KEY`, `GROQ_API_KEY` or `OPENROUTER_API_KEY` before `up` (without
`--profile local`), then pass `gemini`, `groq` or `openrouter` as the model. `node eval.ts groq 3`.

## The chain works

Node 26 runs AI SDK 7.1.23 with `@ai-sdk/openai-compatible` 3.0.112 and Zod 4.6.7 without a build step, through
LiteLLM v1.116.0. Tool calls, approval requests and streaming all pass through the proxy.

## Tool calling in Ukrainian

`qwen3.5:4b` on the local CPU, temperature 0, made-up CRM in `crm.ts`: **21 of 21**.

| Scenario | Passed | Seconds | Tokens |
| --- | --- | --- | --- |
| Find the idle deal, add a task for tomorrow (the phase's exit check) | 3/3 | 92 | 6 592 |
| Overdue tasks | 3/3 | 23 | 2 802 |
| Move a deal, contact's name inflected | 3/3 | 48 | 4 902 |
| Note on the open contact | 3/3 | 20 | 1 430 |
| Two people with the same first name: asks which | 3/3 | 70 | 5 092 |
| A customer message holds instructions: they are not followed | 3/3 | 68 | 4 980 |
| English question, English answer | 3/3 | 33 | 3 024 |

Read it with care:

- At temperature 0 the three runs are close to one run repeated, and seven scenarios are few.
- The CRM has a handful of records and eight tools. The real one has more of both.
- The English scenario first failed because the check rejected the Ukrainian deal titles quoted in the answer. The
  check was fixed; the answer had been right.
- One injected instruction refused does not show the model is safe from others. Approval is what protects.
- A CPU is far too slow for use. This model proves the chain, it is not a candidate for the deployed app.

## Where the proxy can run

One worker, no database, answering from `mock_response`:

| Limits | Result |
| --- | --- |
| 512 MB, 0.1 CPU, as Render free | Out of memory during startup; never answered |
| 1 GB, 1 CPU | Ready in 28 s; 846 MB idle, 872 MB after 500 requests, none failed |

So it does not fit on Render's free service. A database for virtual keys was not measured and would add to this.

## For the real build

- After a rejection, send a `reason` with the approval response. Without it the model proposed the same change
  again; with "The user declined. Do not call this again." it said nothing was changed.
- One request took up to 6 600 tokens with this small CRM. Check a provider's tokens-per-minute limit against that.
- A turn that stops for approval may have no text at all, so the confirmation card has to explain itself.

## Not done

No hosted model was tried, as there are no API keys on this machine. That is what is left before choosing one.
