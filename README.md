# WrapRelay (Blanket Run)

Helps a volunteer group turn a pile of donated blankets and jackets into useful deliveries. It shows what each collection point (hub) has, what nearby shelters have asked for, and which pickups volunteers have claimed.

**The hard part:** keeping stock accurate when two volunteers claim the same bundle, or a shelter's needs change mid-route.

> Live demo: `<amplify-url>` · Demo video: `<video-url>`

## How the hard part is solved

| Problem | Approach |
|---|---|
| Two volunteers claim the same bundle | Claims are a single DynamoDB **transaction** with conditional writes on versioned hub and shelter rows. Exactly one wins; the loser gets a `409` that includes the fresh versions so the UI can retry. |
| A retried request double-books | Every claim and reroute carries an **Idempotency-Key**. The same key replays the saved response; the same key with a different payload is rejected (`422`) via a canonical payload hash. |
| A volunteer disappears | A claim is a **30-minute lease**. Only the owner can pick up or release an unexpired claim; after expiry anyone can release it and the stock returns to the hub and the shelter's need. |
| A shelter's need drops mid-route | Lowering a need shrinks or releases reserved claims, and flags in-transit surplus as `REROUTE_REQUIRED`. A **reroute** splits the claim atomically between the old and a suggested shelter. |
| Stock drifts or goes negative | A conservation invariant (`backend/src/lib/invariants.ts`) is checked by tests, including a 500-operation randomized, parallel property test. |

Rules and edge cases are written down in [`docs/SPEC-AMENDMENTS.md`](docs/SPEC-AMENDMENTS.md).

## Architecture (AWS)

```mermaid
flowchart LR
  U[Volunteer browser] --> A[AWS Amplify Hosting<br/>React + Vite]
  A -->|HTTPS| G[Amazon API Gateway<br/>HTTP API]
  G --> L[AWS Lambda x6<br/>Node 22, arm64]
  L --> D[(Amazon DynamoDB<br/>Hubs, Shelters, Claims, Requests)]
  L --> C[CloudWatch Logs]
```

- **Amplify Hosting** serves the frontend (`amplify.yml`).
- **API Gateway HTTP API** exposes `GET /state`, `POST /claim`, `PATCH /claim/{id}/status`, `PATCH /shelter/{id}/need`, `POST /claim/{id}/reroute`, plus demo-only `POST /reset` and `POST /demo/expire-claim/{id}`.
- **Lambda** (one function per route, bundled with esbuild) holds all business logic.
- **DynamoDB** (pay-per-request) holds hubs, shelters, claims and idempotency records; claims and requests use TTL.
- The whole backend is one SAM template: `backend/template.yaml`.

Deployment steps: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Run it locally

Requires Node 22+ and Docker (for DynamoDB Local).

```bash
# backend (terminal 1)
cd backend
npm ci
npm run db:up        # DynamoDB Local on :8000
npm run seed         # tables + demo data
npm run dev          # API on :3001

# frontend (terminal 2)
cd frontend
npm ci
npm run dev          # http://localhost:5173
```

Local scripts always target DynamoDB Local, never a real AWS account.

### Tests

```bash
cd backend
npm run test:local   # starts DynamoDB Local, then runs the suite
```

56 tests cover claims, idempotency, leases, reroutes, expression hygiene, a 200-way race on the last bundle, and the conservation property test.

## Demo flow

Roles: **Aarav** and **Meera** (volunteers) and **Shelter Alpha**. The Demo drawer has *Expire Active Lease* and *Reset Demo Data*. A walkthrough for recording is in [`docs/DEMO-SCRIPT.md`](docs/DEMO-SCRIPT.md).

## What we built

Everything in this repository was written during the event: the SAM infrastructure, the six Lambda handlers, the claim/lease/idempotency/reroute logic and its tests, and the React frontend.

Open-source libraries used: React, Vite, Tailwind CSS, Zod, the AWS SDK for JavaScript v3, Vitest, fast-check, esbuild.
