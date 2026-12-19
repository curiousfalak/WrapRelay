# WrapRelay (Blanket Run)

**WrapRelay** helps winter volunteer groups turn donated blankets and jackets into accurate shelter deliveries. It shows what each collection hub has in stock, what nearby shelters need, and which pickups volunteers have claimed—in real time.

> **Live App:** [https://wraprelay.amplify.app](https://wraprelay.amplify.app)  
> **Demo Video (under 3 min):** `<add-youtube-unlisted-link>`

---

## Who It's For & The Problem

During winter drives, volunteer teams usually coordinate over WhatsApp and spreadsheets. That breaks down in two ways:

1. **Double-booking:** Two volunteers claim the same blankets at the same time (or a slow mobile connection submits a claim twice), leading to wasted trips.
2. **Mid-route changes:** A shelter's need drops while a volunteer is already on the road, leaving extra blankets unaccounted for.

WrapRelay keeps stock accurate across every hub, shelter, and active delivery so nothing is double-booked or lost.

---

## Architecture (Built on AWS)

WrapRelay is a serverless web app deployed in `ap-southeast-2` using **AWS SAM** (`backend/template.yaml`) and **AWS Amplify** (`amplify.yml`).

```mermaid
flowchart LR
  U[Volunteer / Shelter Admin / Coordinator] --> A[AWS Amplify<br/>React + Vite + Leaflet Map]
  A -->|HTTPS| G[Amazon API Gateway<br/>HTTP API]
  G --> R[GetState Lambda<br/>Reads Live State]
  G --> W[Write Lambdas<br/>Claim · Status · Need · Reroute · ManageOps]
  R -->|Read| D[(Amazon DynamoDB<br/>Hubs · Shelters · Claims · Requests)]
  W -->|Atomic Transactions| D
  G & R & W -.-> C[Amazon CloudWatch<br/>Logs & Alarms]
```

### Where Each AWS Service Fits

* **AWS Amplify:** Builds and hosts the React + Vite frontend with automatic deploys on push to `main`.
* **Amazon API Gateway (HTTP API):** Routes frontend requests to backend Lambdas with CORS protection and rate limiting (`25 req/s`, `50 burst`).
* **AWS Lambda (Node.js 22, ARM64):** Runs 7 focused functions—one read handler (`getState`) and six write handlers (`claimBundle`, `updateStatus`, `updateNeed`, `rerouteClaim`, `manageOps`, `resetDemo`).
* **Amazon DynamoDB (Pay-Per-Request):** Stores all live data across 4 tables:
  * **`HubsTable`** — Collection hub stock (`availableQty`, `reservedQty`, `version`) plus an atomic `META#LEDGER` total counter.
  * **`SheltersTable`** — Shelter demand (`requestedQty`, `allocatedQty`, `deliveredQty`, `urgency`) with `GSI_OpenNeeds` to find shelters that still need items.
  * **`ClaimsTable`** — Active and completed volunteer pickups with `GSI_ByShelter` and TTL cleanup.
  * **`RequestsTable`** — Stores idempotency keys (24h TTL) so duplicate retries safely return the original response.
* **Amazon CloudWatch & AWS X-Ray:** Captures structured JSON logs, traces Lambda/DynamoDB calls, and monitors API 5xx / Lambda errors with alarms.

---

## How We Solved "The Hard Part"

* **Preventing Double-Booking:** Claiming a bundle runs a single DynamoDB `TransactWriteItems` call that checks both hub stock and version numbers. If 10 volunteers click Claim at the same instant, **1 succeeds (`200`)** and **9 are blocked (`409`)**—stock never goes negative.
* **Handling Double-Taps & Retries:** Every claim and reroute sends an `Idempotency-Key`. Retrying the same request replays the original result instead of reserving stock twice.
* **Preventing Abandoned Pickups:** Reserved bundles expire after a **30-minute lease**. If a volunteer doesn't pick them up in time, anyone can release the stock back to the hub.
* **Mid-Route Rerouting:** When a shelter lowers its need:
  * Unpicked (`RESERVED`) claims are automatically shrunk or released back to the hub.
  * Already-driving (`IN_TRANSIT`) surplus is flagged as `REROUTE_REQUIRED`. WrapRelay ranks nearby shelters with open need (by urgency, full-coverage fit, and straight-line Haversine distance) and atomically transfers or splits the claim to the new shelter.
* **Live Inventory Integrity:** Hub inventory and shelter demand are tracked separately. Adding or removing hub stock and registering new hubs update both the hub and `META#LEDGER` in one atomic transaction—preventing negative inventory and keeping totals balanced across page refreshes.

### Key Edge Cases Handled

* **Concurrent claims:** Only one volunteer wins (`200`); simultaneous conflicts fail safely (`409`) with no negative stock.
* **Partial vs. full mid-route surplus:** Partial surplus splits into two legs (original + new shelter); full surplus re-points in place.
* **Target shelter fills up first:** If another volunteer claims the suggested shelter first, the reroute returns `409` with the next-best shelter.
* **No nearby shelter needs stock:** The volunteer can click **Return to Hub** to restore hub inventory atomically.

---

## How to Use the App

No login is required to try the demo:

1. **Pick a role** in the top-right (`Aarav` / `Meera` as volunteers, or `Shelter Alpha · Admin`).
2. **Claim & Deliver:** On the **Dispatch** tab, pick a hub, item, shelter, and quantity, then click **Claim Bundle**. Track it under **Pickups** (`Picked Up` → `Mark Delivered`) and view past trips under **Completed & Released**.
3. **Change Shelter Demand:** Switch to `Shelter Alpha · Admin` and adjust blanket or jacket demand under **Shelters**.
4. **Manage Hub Stock & Sites:** Click **`+ Manage`** in the top bar to add/remove hub stock or register a new hub or shelter on the map.
5. **Run Built-In Tests:** Use the bottom bar (**10x Race**, **Double-Tap**, **Mid-Route Reroute**, **Expire Lease**, **Reset Data**) and open **Logs** to inspect live HTTP responses.

---

## Scaling Beyond a Single City

This prototype is sized for a single city (`getState` scans the tables, `updateNeed` reconciles up to 40 claims synchronously, and rerouting uses straight-line Haversine distance). To scale to 100+ shelters across multiple cities:

* **Partitioned Reads:** Partition hubs and shelters by `cityId` or 5-char Geohash (`GEO#<hash>`) and replace `Scan` with paginated `Query` calls.
* **Async Reconciliation:** Publish shelter need drops via **DynamoDB Streams → SQS FIFO** to process large claim batches in the background and notify volunteers via **Amazon SNS**.
* **Road-Aware Routing:** Keep Haversine as a fast Stage 1 filter to pick the top 3 shelters, then call **Amazon Location Service (Routes)** for real drive times.
* **Authentication & Role Enforcement:** Auth is intentionally omitted in this demo (using a client-side role switcher) so judges can test multi-volunteer races and admin controls with zero friction. In production, **Amazon Cognito** JWT authorizers on API Gateway would verify identity and derive `volunteerId` and shelter-admin permissions server-side instead of trusting request bodies.

---

## Run Locally & Automated Tests

Requires **Node.js 22+** and **Docker** (for DynamoDB Local).

```bash
# 1. Start backend + DynamoDB Local
cd backend
npm ci
npm run db:up
npm run seed
npm run dev          # http://localhost:3001

# 2. Start frontend (new terminal)
cd frontend
npm ci
npm run dev          # http://localhost:5173
```

Run the automated test suite (64 tests covering race conditions, idempotency, lease expiry, mid-route rerouting, and atomic hub stock add/remove):

```bash
cd backend
npm run test:local
```

Every pull request runs typechecking, the full DynamoDB Local test suite, and the frontend production build automatically via **GitHub Actions** (`.github/workflows/ci.yml`).

---

## AI Tools & Open-Source Credits

* **AI Tools Used:** Claude, Google Gemini, ChatGPT (all changes reviewed, tested, and deployed by the team).
* **Open-Source Libraries:** React, Vite, Tailwind CSS, Leaflet, OpenStreetMap tiles, Zod, AWS SDK for JavaScript v3, Vitest, fast-check, esbuild.
