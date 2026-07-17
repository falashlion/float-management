# Float Management System

An integrated float monitoring platform for payment aggregators: live consumption tracking, adaptive low-float thresholds, maker-checker top-up approvals, SOB/COB reconciliation and multi-format reporting.

Built with **React + Vite + TypeScript** (client) and **Express + TypeScript** (API). Data is stored as a single document — in a JSON file locally, or in Postgres when `DATABASE_URL` is set (required for serverless/Vercel).

## Quick start

```bash
make setup    # installs dependencies and creates .env
make seed     # creates server/data/db.json with demo data
make dev      # starts API (:4000) and client (:5173) together
```

The seed loads 18 services with 30 days of consumption history: the 5 float accounts
from the reference float sheet, plus the services distributed on Smobilpay — bill
payment (ENEO, CamWater), Pay-TV (Canal+), airtime (MTN, Orange, Nexttel, Camtel,
Yoomee), mobile money top-up/withdrawal, Express Union transfers and insurance
(Activa, AcamVie). Bank allocations and float amounts in the Smobilpay catalogue are
illustrative demo values — see `server/src/seed.ts` to set the real positions.

```bash
```

Run `make` on its own to list every target. The npm scripts (`npm run setup|seed|dev`) still work identically.

Open http://localhost:5173 and sign in with one of the demo accounts:

| Username    | Password     | Role                                        |
| ----------- | ------------ | ------------------------------------------- |
| `admin`     | `Admin@123`  | Administrator — everything                  |
| `initiator` | `Maker@123`  | Initiator (Maker) — creates float requests  |
| `approver`  | `Checker@123`| Approver (Checker) — approves / rejects     |
| `viewer`    | `Viewer@123` | Read-only                                   |

### Production build

```bash
make build    # compiles server to server/dist and client to client/dist
make serve    # builds, then serves API + client from one process on :4000
```

## Deploying to Vercel

The app runs on Vercel as a static client plus one serverless function (`api/index.ts`),
with the consumption engine driven by Vercel Cron. Two things about the platform shape
the setup, and neither is optional:

1. **The serverless filesystem is read-only and instances do not share memory**, so the
   JSON file store cannot be used. Set `DATABASE_URL` and the app stores its document in
   Postgres instead (Neon, Supabase, RDS — anything that speaks Postgres).
2. **A frozen function cannot run `setInterval`**, so the in-process scheduler is disabled
   on Vercel (`ENABLE_SCHEDULER` defaults to off there). Vercel Cron calls `/api/tick` on
   the schedule in `vercel.json` instead.

```bash
# 1. Provision a Postgres database and copy its connection string.
# 2. Set the environment variables on the Vercel project:
#      DATABASE_URL   postgres://...?sslmode=require
#      JWT_SECRET     a long random string (sessions are signed with it)
#      CRON_SECRET    a long random string (Vercel sends it to /api/tick)
# 3. Seed the database once, from your machine:
DATABASE_URL='postgres://...' npm run seed --prefix server

make deploy      # vercel --prod   (make preview for a preview deploy)
```

`GET /api/health` reports which store is live (`"store": "postgres"` or `"file"`).

> **Cron frequency needs a paid plan.** `vercel.json` schedules `/api/tick` every 15
> minutes, which requires Vercel Pro. On the Hobby plan cron jobs run **once per day**, so
> the engine would only tick daily — statuses and alerts would go stale between runs. On
> Hobby, either deploy the API to an always-on host (where the built-in scheduler works),
> or drive `/api/tick` from an external scheduler.

### Testing the production storage locally

The Postgres driver is what runs in production, so it is worth exercising before deploying:

```bash
make pg-up      # starts a local Postgres in Docker
make pg-seed    # seeds it
make pg-serve   # serves the app against Postgres, as production does
make pg-down    # tears it down
```

## What it does

**Services** — CRUD for biller services with category, associated bank and the **initial service float**. Thresholds per service are either **AUTO** (derived from consumption history) or **MANUAL** (configured low/medium values).

**Consumption engine** — runs on a configurable cycle (**default 15 minutes**, `CONSUMPTION_CHECK_INTERVAL_MINUTES`). Each tick it:

1. Ensures a Start-of-Business record exists for the day.
2. Recomputes today's consumption: `SOB + top-ups − current balance`.
3. Recomputes the average daily consumption over the lookback window (`THRESHOLD_LOOKBACK_DAYS`, default 7).
4. Derives thresholds — AUTO mode: `low = avg × LOW_COVER_DAYS`, `medium = avg × MEDIUM_COVER_DAYS`.
5. Sets the float status — **OK / MEDIUM / LOW** — and estimates days of cover remaining.
6. Raises alerts when a service transitions to MEDIUM or LOW.

A "Run consumption check now" button on the dashboard triggers a tick on demand. In demo mode (`SIMULATE_CONSUMPTION=true`) the engine drains balances slightly each tick so statuses evolve without a live platform feed; turn it off when balances are fed by real reconciliation.

**Maker-checker float requests** — an *initiator* raises a float top-up (with a suggested amount computed from average consumption × cover days); an *approver* reviews it against the bank receipt reference and approves (crediting the float immediately) or rejects. Initiators cannot approve their own requests. The register filters by status, service, date range and free-text search (reason, maker, checker, receipt reference), each row opens a **details view** with the full maker-checker trail, and the filtered set downloads in **CSV, XLSX, PDF and JSON**.

**Balances SOB / COB** — daily reconciliation view per biller platform: start-of-business, live position, close-of-business, top-ups, daily consumption and COB−SOB variation, with totals.

**Reports** — daily, monthly, quarterly and yearly aggregation with filters (date range, service, status), on-screen preview and downloads in **CSV, XLSX, PDF and JSON**.

**Alerts** — automatic on status transitions, acknowledgeable, with a live unread count in the top bar.

**Access control** — four roles plus per-user **service scoping**: a user can be restricted to specific services, and every endpoint (services, requests, balances, reports, alerts, dashboard) filters by that scope.

**Audit trail** — every mutating action is journaled (`GET /api/audit`, admin).

## Configuration

Environment variables (`.env`, defaults shown):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | API port |
| `JWT_SECRET` | dev value | Token signing secret — change in production |
| `DATABASE_URL` | _(unset)_ | Postgres connection string. Unset = JSON file store. **Required on Vercel** |
| `DATABASE_SSL` | `true` | TLS for Postgres (`false` for a local container) |
| `DATABASE_POOL_MAX` | `3` | Pool size per instance — keep small on serverless |
| `DB_FILE` | `server/data/db.json` | JSON database location (ignored when `DATABASE_URL` is set) |
| `CRON_SECRET` | _(unset)_ | Bearer token required by `/api/tick`. Vercel sends it automatically |
| `ENABLE_SCHEDULER` | on (off on Vercel) | In-process `setInterval` engine scheduler |
| `CONSUMPTION_CHECK_INTERVAL_MINUTES` | `15` | Engine cycle |
| `THRESHOLD_LOOKBACK_DAYS` | `7` | History window for the AUTO threshold algorithm |
| `LOW_COVER_DAYS` | `1` | Days of cover below which status = LOW |
| `MEDIUM_COVER_DAYS` | `3` | Days of cover below which status = MEDIUM |
| `SIMULATE_CONSUMPTION` | `true` | Demo consumption simulation |

Env vars seed the defaults; afterwards the same settings are editable live in **Engine Settings** (admin), which also reschedules the engine without a restart.

## Architecture

```
├── api/index.ts            Vercel serverless entry point (exports the Express app)
├── vercel.json             Static client + function + cron wiring
├── Makefile                Build, serve, Postgres and deploy tasks
├── server/                 Express + TypeScript API
│   ├── src/
│   │   ├── index.ts        Long-running entry point: listen + scheduler start
│   │   ├── app.ts          Express app factory, unit-of-work middleware, /api/tick
│   │   ├── config.ts       Env vars with defaults
│   │   ├── types.ts        Domain model
│   │   ├── db.ts           Document store: Postgres or JSON file, transactions
│   │   ├── auth.ts         scrypt password hashing, JWT, role + service-scope middleware
│   │   ├── engine.ts       Consumption calc, threshold algorithm, status, alerts, scheduler
│   │   ├── reports.ts      Aggregation + CSV/XLSX/PDF/JSON exporters
│   │   ├── routes.ts       REST endpoints
│   │   └── seed.ts         Demo users, services and 30 days of history
│   ├── sql/schema.sql      Postgres schema (the app also creates it on connect)
│   └── data/db.json        The database (JSON file store only)
└── client/                 React + Vite + TypeScript
    └── src/
        ├── api.ts          Fetch wrapper, token storage, file downloads
        ├── context.tsx     Auth + toast providers
        ├── components.tsx  Layout, sidebar, pills, modal, KPI cards, icons
        ├── pages/          Dashboard, Services, Requests, Balances, Reports, Alerts, Settings, Users
        └── styles.css      Design system (teal/navy, Public Sans + IBM Plex Mono)
```

## API overview

All endpoints under `/api`, JSON, `Authorization: Bearer <token>`.

| Method & path | Role | Purpose |
| --- | --- | --- |
| `POST /auth/login` | — | Sign in |
| `GET /dashboard` | any | KPIs, service statuses, recent alerts |
| `GET/POST /services`, `PUT/DELETE /services/:id` | read: any / write: initiator+ / delete: admin | Service CRUD |
| `POST /services/:id/balance` | initiator+ | Record COB or balance correction |
| `GET /balances/today` | any | SOB/COB reconciliation rows |
| `GET/POST /requests` | read: any / create: initiator | Float requests (filters: `status`, `serviceId`, `from`, `to`, `q`) |
| `GET /requests/export?format=csv\|xlsx\|pdf\|json` | any | Download the filtered float requests |
| `POST /requests/:id/decision` | approver | Approve / reject (maker ≠ checker enforced) |
| `DELETE /requests/:id` | initiator (own) / admin | Cancel a pending request |
| `GET /reports` · `GET /reports/export?format=csv|xlsx|pdf|json` | any | Aggregated reports & downloads |
| `GET /alerts` · `POST /alerts/:id/ack` | any | Alerts |
| `GET/PUT /settings` | read: any / write: admin | Engine configuration |
| `POST /engine/run` | initiator/approver+ | Manual consumption check |
| `GET/POST /tick` | `CRON_SECRET` | Consumption check for external schedulers (Vercel Cron) |
| `GET/POST/PUT/DELETE /users…` | admin | User & access management |
| `GET /audit` | admin | Audit trail |

## Notes & limits

- **Storage.** The whole database is one document. The JSON file store (writes are atomic: temp-file + rename) suits a single-node pilot; `DATABASE_URL` switches it to Postgres for multi-instance and serverless deployments. Only `db.ts` knows the difference.
- **Concurrency.** Every request runs in a unit of work (`withDb`). Postgres writers take a `SELECT … FOR UPDATE` row lock on the document, so concurrent read-modify-writes cannot lose an update; the file driver serialises writers in-process. The transaction commits *before* the response is written, so a failed write can never follow a `2xx`.
- **Scale.** The document is read and written whole, which is comfortable at pilot size (tens of KB) but is the thing to revisit first under sustained load — the natural next step is normalising `fms_document` into per-entity tables behind the same module.
- Snapshot and alert logs are automatically capped to keep the document compact.
- Tokens are stored in `sessionStorage`; sessions expire after `TOKEN_TTL_HOURS` (default 12h).
# float-management
