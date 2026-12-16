# BillionVerify Actors for Apify

Apify Actors that wrap the BillionVerify API. Users pay per event on Apify; the Actors call the API with one service key stored as a secret environment variable on Apify.

| Actor | Directory | Store URL | Primary event |
|---|---|---|---|
| Email Checker by BillionVerify | `actors/email-checker` | [apify.com/billionverify/email-checker](https://apify.com/billionverify/email-checker) | `email-verified` |

To check addresses without writing code, the [BillionVerify Email Checker](https://billionverify.com/email-checker) is free and needs no sign-up: paste one address for a live SMTP mailbox and catch-all check (up to 20 a day), or paste or upload unlimited lists of up to 1,000 addresses each to screen format, domain mail records, disposable domains, role names and typos.

## Layout

The repository follows Apify's monorepo layout (`apify/actor-monorepo-example`): an npm workspace with the Actors in `actors/*` and shared code in `packages/core`. Each Actor's `.actor/actor.json` sets `dockerContextDir` to the repository root, and its `.actor/Dockerfile` bundles the Actor with esbuild and installs only that Actor's runtime dependencies.

- `packages/core`: API client with retries, email helpers, file parsing (CSV, TSV, TXT, XLSX, Google Sheets), spending and free-plan limits.
- `actors/*/src`: Actor entry points.
- `actors/*/.actor`: `actor.json`, input, dataset and output schemas, README shown on the Store, Dockerfile.

## Development

```sh
npm install
npm test            # unit tests (no network)
npm run typecheck
```

Run an Actor locally (real API calls, keep inputs small):

```sh
cd actors/email-checker
BILLIONVERIFY_API_KEY=... apify run --purge --input '{"emails":["support@apify.com"]}'
```

To simulate pay-per-event charging locally, also set `ACTOR_TEST_PAY_PER_EVENT=true`, `APIFY_CHARGED_ACTOR_EVENT_COUNTS={}`, `APIFY_ACTOR_PRICING_INFO` (with `apify-default-dataset-item` priced at 0, as on the platform where that event is removed) and optionally `ACTOR_MAX_TOTAL_CHARGE_USD`. Charges are logged to the `charging-log` dataset.

## Charging rules

- `email-verified`: one per email with a definitive result. `unknown` results and strings that fail the local syntax check are free.
- Before each API call the Actor computes how many events the user's maximum cost per run still allows and never asks the API for more.
- Users on the Apify free plan can be capped per run with the `FREE_PLAN_MAX_EMAILS_PER_RUN` environment variable (empty = no cap).
- The synthetic `apify-default-dataset-item` event must be removed in the monetization settings; `apify-actor-start` stays.

## Deploy

Fill `APIFY_TOKEN` and `BILLIONVERIFY_API_KEY` in `.env` (see `.env.example`), set free-plan caps, Store settings and pricing in `deploy.config.json`, then:

```sh
node scripts/deploy.mjs                 # all Actors
node scripts/deploy.mjs email-checker  # one Actor
```

The script pushes with the Apify CLI, stores `BILLIONVERIFY_API_KEY` as a secret environment variable of the Actor version, rebuilds, then applies the Store settings and pay-per-event pricing (Apify accepts pricing only after payout billing details are set on the account). Publishing (`isPublic`) is a separate API call.
