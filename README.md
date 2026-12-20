# WrapRelay

A serverless winter aid inventory and volunteer dispatch app built on AWS. WrapRelay tracks collection hub stock, shelter demand, and active volunteer pickups in near real time—preventing double-booking and handling mid-route shelter changes atomically.

> **Live App:** [https://wraprelay.amplify.app](https://wraprelay.amplify.app)  
>  **Demo Video (< 3 min):** [https://youtu.be/-GmsUogrhHY](https://youtu.be/-GmsUogrhHY)
> 
> **Built With:** AWS Amplify · API Gateway · 7 ARM64 Lambdas · 4 DynamoDB Tables · 64 Automated Tests

## Screenshots

![WrapRelay main dispatch map, live zero-sum stock breakdown, and shelter demand panel](doc/mainview.jpeg)

| Mid-Route Reroute Triggered | Chained Multi-Stop Route |
| :---: | :---: |
| ![Mid-route reroute alert and live map](doc/reroute.jpeg) | ![Chained multi-stop volunteer route on map](doc/rerouting.jpeg) |

| 10x Concurrency Race (`1 Won · 9 Blocked`) | Double-Tap Idempotency (`200 · replayed`) |
| :---: | :---: |
| ![Live Logs showing 1 won 200 and 9 blocked 409 responses](doc/race.jpeg) | ![Live Logs showing idempotent double-tap replay](doc/doubletap.jpeg) |

## The Problem

Winter volunteer drives usually run on WhatsApp and spreadsheets, which break down in two ways:
* **Double-booking:** Multiple volunteers claim the same blankets at once—or a flaky connection submits a claim twice—causing wasted trips.
* **Mid-route changes:** A shelter's need drops while a volunteer is already driving, leaving surplus blankets unaccounted for.

## How WrapRelay Solves It

* **Atomic Claims (`TransactWriteItems`):** Every claim checks hub stock and version numbers in one DynamoDB transaction. In a 10-way race, **1 wins (`200`)** and **9 fail safely (`409`)**—stock never goes negative.
* **Idempotent Retries:** Claims and reroutes send an `Idempotency-Key` (stored 24h in `RequestsTable`), so double-taps replay the original response (`200 · replayed`) without reserving stock twice.
* **30-Minute Pickup Leases:** Unclaimed reservations expire after 30 minutes and can be released back to the hub atomically.
* **Mid-Route Rerouting & Multi-Stop Map:** When a shelter lowers its need, unpicked claims auto-shrink and in-transit surplus is flagged for rerouting. WrapRelay ranks nearby shelters (by urgency, full-coverage fit, and Haversine distance), splits or re-points the claim atomically (or lets the volunteer return stock to the hub), and renders one chained multi-stop route per volunteer.
* **Zero-Sum Inventory Ledger:** Hub stock edits and new hubs update both the hub record and `META#LEDGER` in a single atomic transaction, keeping totals balanced across refreshes.

## AWS Architecture

Deployed in `ap-southeast-2` via **AWS SAM** (`backend/template.yaml`) and **AWS Amplify** (`amplify.yml`).

```mermaid
flowchart LR
  U[Volunteer / Admin] --> A[AWS Amplify<br/>React + Vite + Leaflet]
  A -->|HTTPS| G[API Gateway<br/>HTTP API]
  G --> R[Read Lambda<br/>getState]
  G --> W[Write Lambdas<br/>Claim · Status · Need · Reroute · ManageOps]
  R -->|Read| D[(DynamoDB<br/>Hubs · Shelters · Claims · Requests)]
  W -->|TransactWriteItems| D
  G & R & W -.-> C[CloudWatch & X-Ray<br/>Logs · Traces · Alarms]
```

| AWS Service | Role |
| :--- | :--- |
| **AWS Amplify** | Hosts the React + Vite frontend with auto-deploys from `main`. |
| **API Gateway (HTTP API)** | Routes HTTPS requests with CORS and rate limiting (`25 req/s`, `50 burst`). |
| **AWS Lambda (Node.js 22, ARM64)** | 7 focused handlers (`getState`, `claimBundle`, `updateStatus`, `updateNeed`, `rerouteClaim`, `manageOps`, `resetDemo`). |
| **Amazon DynamoDB** | 4 pay-per-request tables: `HubsTable` (stock + `META#LEDGER`), `SheltersTable` (`GSI_OpenNeeds`), `ClaimsTable` (`GSI_ByShelter` + TTL), and `RequestsTable` (idempotency + 24h TTL). |
| **CloudWatch & AWS X-Ray** | Structured JSON logs, distributed traces, and API 5xx / Lambda error alarms. |

## Try the Live Demo

No login required—use the role switcher in the top-right (`Aarav` / `Meera` as volunteers, `Shelter Alpha · Admin` as admin):

1. **Dispatch & Deliver:** Claim a bundle under **Dispatch**, then move it through `Picked Up` → `Mark Delivered` under **Pickups**.
2. **Adjust Demand:** Switch to `Shelter Alpha · Admin` and edit blanket/jacket needs under **Shelters**.
3. **Manage Stock & Sites:** Click **`+ Manage`** to add/remove hub stock or add a new hub/shelter.
4. **Run Stress Tests:** Use the bottom bar (**10x Race**, **Double-Tap**, **Mid-Route Reroute**, **Expire Lease**, **Reset Data**) and open **Logs** to inspect live HTTP status codes.

## Prototype Trade-Offs & Production Path

Scoped intentionally for a single city and frictionless judging:

| Area | Current Prototype | Production Path |
| :--- | :--- | :--- |
| **Auth** | Client-side role switcher for zero-login judging | **Amazon Cognito** JWT authorizer deriving roles server-side |
| **Reads** | `getState` scans 3 small single-city tables | Partition by `cityId` / Geohash (`GEO#<hash>`) + paginated `Query` |
| **Reconciliation** | Sync cap of 40 claims (protects 29s API timeout) | **DynamoDB Streams → SQS FIFO** + **Amazon SNS** alerts |
| **Routing** | Straight-line Haversine in Lambda | Haversine top-3 filter → **Amazon Location Service (Routes)** |
| **Freshness** | Periodic HTTP polling + post-write refresh (atomic writes via `TransactWriteItems` + `409` checks) | **API Gateway WebSockets** or **AWS AppSync** push updates |
| **Alarms** | CloudWatch alarms defined without hardcoded emails for portability | Wire an **Amazon SNS** `AlarmEmail` parameter to `AlarmActions` |

## Run Locally & Tests

Requires **Node.js 22+** and **Docker** (for DynamoDB Local).

```bash
# Backend + DynamoDB Local (http://localhost:3001)
cd backend && npm ci && npm run db:up && npm run seed && npm run dev

# Frontend (http://localhost:5173)
cd frontend && npm ci && npm run dev

# Run all 64 automated Vitest tests
cd backend && npm run test:local
```

Every PR runs typechecking, the 64-test DynamoDB Local suite, and the frontend build via **GitHub Actions** (`.github/workflows/ci.yml`).

## Credits

* **AI Tools:** Claude, Google Gemini, ChatGPT (all code reviewed, tested, and deployed by the team).
* **Open Source:** React, Vite, Tailwind CSS, Leaflet, OpenStreetMap, Zod, AWS SDK v3, Vitest, fast-check, esbuild.
