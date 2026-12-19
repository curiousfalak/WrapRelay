# WrapRelay — Serverless Winter Donation Dispatch

**WrapRelay** helps winter volunteer drives turn donated blankets and jackets into accurate, zero-waste shelter deliveries—replacing chaotic WhatsApp groups and stale spreadsheets with atomic, real-time inventory dispatch on AWS.

> **Live App:** [https://wraprelay.amplify.app](https://wraprelay.amplify.app) · **Demo Video:** `<add-youtube-unlisted-link>`

---

## Problem Statement

Volunteer relief drives break down at two distributed-systems failure points:
1. **Concurrent Double-Booking:** Two volunteers claim the same stack of blankets at the same time (or a flaky mobile network retries a request), causing ghost inventory and wasted trips.
2. **Mid-Route Demand Shifts:** A shelter's need drops while a volunteer is already driving with stock—leaving blankets unallocated or miscounted.

---

## System Design & AWS Architecture

WrapRelay uses a **serverless CQRS-lite** pattern deployed via AWS SAM (`backend/template.yaml`) and AWS Amplify (`amplify.yml`) in `ap-southeast-2`:

```mermaid
flowchart LR
  U[Volunteer / Shelter Admin / Coordinator] --> A[AWS Amplify Hosting<br/>React 19 + Vite + Leaflet Map]
  A -->|HTTPS · Locked CORS| G[Amazon API Gateway<br/>HTTP API · 25 rps / 50 burst]
  G --> L1[GetState Lambda<br/>Read Side · CQRS-lite]
  G --> L2[Claim / Status / Need / Reroute / ManageOps<br/>Write Side · Node.js 22 arm64 · X-Ray Active]
  L1 -->|Eventually Consistent Scan| D[(Amazon DynamoDB<br/>4 Pay-Per-Request Tables)]
  L2 -->|TransactWriteItems + Optimistic Lock + Atomic Ledger| D
  G -.->|5xx Metric| CW[Amazon CloudWatch<br/>JSON Logs + Alarms]
  L1 & L2 -.->|Errors & Traces| CW
```

### Core Distributed-Systems Mechanisms

| Failure Mode | System Design Pattern | Implementation in WrapRelay |
|---|---|---|
| **Two volunteers claim the same bundle** | Optimistic Concurrency Control + ACID Transactions | Single DynamoDB `TransactWriteItems` mutates `HubsTable`, `SheltersTable`, `ClaimsTable`, and `RequestsTable` atomically with `version = :expected` conditions. Exactly one request succeeds (`200`); concurrent losers receive `409 STALE_HUB_VERSION` with fresh versions. |
| **Network double-tap / retry** | Idempotent Write API | Every `POST /claim` and `POST /claim/{id}/reroute` requires an `Idempotency-Key` header. `RequestsTable` stores the SHA-256 canonical payload hash and cached response: identical retries replay `200`, while mismatched payloads under the same key fail fast with `422`. |
| **Volunteer abandons a pickup** | Time-Bounded Lease | Every `RESERVED` claim holds a 30-minute lease (`claimExpiresAt`). Only the owning volunteer can pick up or release before expiry; once expired, any user can release it back to hub stock. |
| **Shelter need drops mid-route** | State-Aware Reconciliation + Proximity Rerouting | Lowering `requestedQty` automatically shrinks/releases `RESERVED` claims back to hubs, while flagging `IN_TRANSIT` surplus as `REROUTE_REQUIRED`. The backend ranks candidate shelters via Haversine distance + urgency (`GSI_OpenNeeds`) and atomically splits the claim across old and target shelters in one transaction. |
| **Inventory drift on new donations** | Atomic Ledger + Conservation Invariant | Across every state transition—including live donation intake (`POST /hubs/{id}/intake`) and dynamic hub registration (`POST /hubs`)—`Hub.availableQty` and a per-`itemType` `META#LEDGER` `expectedTotal` counter update in the same `TransactWriteItems` call so `Available + Reserved + In-Transit + Delivered === ExpectedTotal` holds continuously. |

### DynamoDB Data Model (4 Tables, Pay-Per-Request)

| Table | Primary Key | GSI / TTL | Purpose |
|---|---|---|---|
| `HubsTable` | `PK: hubId`, `SK: itemType` | — | Collection point `availableQty`, `reservedQty`, `lat`/`lng`, monotonic `version`, plus `META#LEDGER` atomic `expectedTotal` counters |
| `SheltersTable` | `PK: shelterId`, `SK: itemType` | `GSI_OpenNeeds` (`cityItemPk`, `shelterId`) | Shelter `requestedQty`, `allocatedQty`, `deliveredQty`, `urgency`, `lat`/`lng`, `version` |
| `ClaimsTable` | `PK: claimId` | `GSI_ByShelter` (`shelterId`, `itemTypeStatus`) · TTL | Active & historical deliveries, 30-min lease expiry, `excessQty`, reroute suggestion |
| `RequestsTable` | `PK: requestKey` | TTL (24h) | Idempotency ledger (`payloadHash`, `responseStatus`, `responseBody`) |

---

## Design Tradeoffs & Scaling Path

| Area | Current Prototype Choice | Production Evolution (100+ Shelters / 50+ Hubs) |
|---|---|---|
| **Read Path (`getState`)** | Scans `Hubs`, `Shelters`, and `Claims` for a single city (~20 items). | Partition by `cityId` or **5-char Geohash** (`PK = GEO#<geohash5>`). Replace `GET /state` with paginated `Query` endpoints (`Limit` + `LastEvaluatedKey`) and a `cityId-status-index` GSI on `Claims` to exclude historical `DELIVERED` rows. |
| **Hub Concurrency (`expectedHubVersion`)** | Pins `version = :expectedHubVersion` on the hub row for strict read-your-own-view consistency and clear `10x Race` conflict demos. Two volunteers claiming different bundles from the same hub collide (`409`). | Drop `expectedHubVersion` on the hub row and enforce a pure conditional decrement (`availableQty >= :qty` with atomic `ADD`). For extreme hot-hub throughput, shard hub stock across *N* sub-items (`hub#0..7`) with randomized selection and fallback. |
| **Mid-Route Reconciliation (40-Claim Cap)** | `updateNeed` reconciles up to 40 affected claims synchronously inside the HTTP request (bounded by DynamoDB's 100-item `TransactWriteItems` limit and API Gateway's 29s timeout). | Commit only the shelter's new `requestedQty` + `version`, then fan out via **DynamoDB Streams → SQS FIFO (grouped by `shelterId`)** to reconcile affected claims in idempotent batches of 25 and dispatch **Amazon SNS / SES** alerts when a claim flips to `REROUTE_REQUIRED`. |
| **Reroute Ranking & Distance** | **Stage 1 (Haversine):** Deterministic straight-line score `urgency × (1.5 if full-cover else 1.0) ÷ max(distanceKm, 0.25)`, tie-broken by `shelterId`. Fast and zero-dependency inside the write path, though straight-line distance ignores roads, rivers, and traffic. | **Stage 2 (Road Routing):** Keep Haversine as a microsecond pre-filter to pick the **top 3 candidates**, then call **Amazon Location Service (Routes)** asynchronously to re-rank by real drive time with automatic fallback to Stage 1 on timeout. Final assignment remains guarded by `TransactWriteItems`. |
| **Bundle Scope** | Single `(hubId, itemType)` per claim keeps transactions small (3–4 items) and isolates blanket contention from jacket claims. | Support mixed-item volunteer trips via a composite `TripId` grouping child `Claim` items (or a multi-item `TransactWriteItems` touching both item rows). |
| **Auth & Governance** | Role switcher (`Aarav`, `Meera`, `Shelter Alpha`) + `+ Manage` Coordinator modal for frictionless evaluation; `POST /reset` and `/demo/expire-claim/{id}` gated behind `DemoMode`. | Attach an **Amazon Cognito JWT Authorizer** (`Volunteer`, `ShelterAdmin`, `Coordinator` groups), derive `volunteerId` strictly from JWT `sub`, and archive state transitions to S3 via DynamoDB Streams. |

---

## Live Dispatch UI & Hard-Part Verification

The frontend (`frontend/`) provides:
* **Interactive Live Dispatch Map (Leaflet + OpenStreetMap/CARTO):** Real zoomable Ghaziabad street map plotting hub inventory, urgency-coded shelters, dashed `In Transit` routes, and live `Reroute` vectors with explicit straight-line distance labels.
* **Coordinator Controls (`+ Manage`):** Add donated blankets/jackets to any hub and register new hubs or shelters live without breaking inventory conservation.
* **Delivery History & 1-Click Stress Tests:** Run **10x Race**, **Double-Tap**, **Mid-Route Reroute**, and **Expire Lease** directly against live AWS Lambda + DynamoDB, inspect responses in the slide-over `Logs` drawer, and review completed/released trips under **Completed & Released**.

---

## Local Development & Automated Tests

Requires Node.js 22+ and Docker (for DynamoDB Local).

```bash
# Backend (Terminal 1)
cd backend
npm ci
npm run db:up        # Starts DynamoDB Local on :8000
npm run seed         # Creates local tables + demo seed data
npm run dev          # Local HTTP wrapper on :3001

# Frontend (Terminal 2)
cd frontend
npm ci
npm run dev          # http://localhost:5173
```

### Verification Suite (62 Passing Tests)

```bash
cd backend
npm run test:local
```

Covers atomic claims, optimistic lock conflicts, idempotency replay & `422` hash mismatch, 30-minute lease expiry, mid-route reroute splitting, atomic donation intake & dynamic hub/shelter registration, a 200-way parallel race on the last bundle, and a 500-operation randomized conservation invariant test.

---

## Deployment & Docs

* Deployment guide: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
* Spec & edge-case rules: [`docs/SPEC-AMENDMENTS.md`](docs/SPEC-AMENDMENTS.md)
* Demo walkthrough: [`docs/DEMO-SCRIPT.md`](docs/DEMO-SCRIPT.md)

---

## AI Tools & Open-Source Disclosure

* **AI Tools Used:** Google Gemini (architecture review, TypeScript/UI refinement, documentation) and Google Flow / Veo (intro/outro B-roll visuals for the demo video). All system design decisions, AWS deployments, and automated tests were verified live by the team.
* **Open-Source Libraries:** React, Vite, Tailwind CSS, Leaflet, Zod, AWS SDK for JavaScript v3, Vitest, fast-check, esbuild.
