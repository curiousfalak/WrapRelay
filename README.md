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
  U[Volunteer / Coordinator Browser] --> A[AWS Amplify Hosting<br/>React 19 + Vite + Leaflet Map]
  A -->|HTTPS · Strict CORS| G[Amazon API Gateway<br/>HTTP API]
  G --> L1[GetState Lambda<br/>Read Side · CQRS-lite]
  G --> L2[Claim / Status / Need / Reroute Lambdas<br/>Write Side · Node.js 22 arm64]
  L1 -->|Eventually Consistent Scan| D[(Amazon DynamoDB<br/>4 Pay-Per-Request Tables)]
  L2 -->|TransactWriteItems + ConditionExpressions| D
  L1 & L2 --> C[Amazon CloudWatch Logs<br/>Structured JSON]
```

### Core Distributed-Systems Mechanisms

| Failure Mode | System Design Pattern | Implementation in WrapRelay |
|---|---|---|
| **Two volunteers claim the same bundle** | Optimistic Concurrency Control + ACID Transactions | Single DynamoDB `TransactWriteItems` mutates `HubsTable`, `SheltersTable`, `ClaimsTable`, and `RequestsTable` atomically with `version = :expected` conditions. Exactly one request succeeds (`200`); concurrent losers receive `409 STALE_HUB_VERSION` with fresh versions. |
| **Network double-tap / retry** | Idempotent Write API | Every `POST /claim` and `POST /claim/{id}/reroute` requires an `Idempotency-Key` header. `RequestsTable` stores the SHA-256 canonical payload hash and cached response: identical retries replay `200`, while mismatched payloads under the same key fail fast with `422`. |
| **Volunteer abandons a pickup** | Time-Bounded Lease | Every `RESERVED` claim holds a 30-minute lease (`claimExpiresAt`). Only the owning volunteer can pick up or release before expiry; once expired, any user can release it back to hub stock. |
| **Shelter need drops mid-route** | State-Aware Reconciliation + Proximity Rerouting | Lowering `requestedQty` automatically shrinks/releases `RESERVED` claims back to hubs, while flagging `IN_TRANSIT` surplus as `REROUTE_REQUIRED`. The backend ranks candidate shelters via Haversine distance + urgency (`GSI_OpenNeeds`) and atomically splits the claim across old and target shelters in one transaction. |
| **Inventory drift / negative stock** | Zero-Sum Conservation Invariant | Across every state transition, `Available + Reserved + In-Transit + Delivered === ExpectedTotal` (`16` blankets, `12` jackets) is continuously verified in the UI balance bar and validated by a 500-operation randomized parallel property test. |

### DynamoDB Data Model (4 Tables, Pay-Per-Request)

| Table | Primary Key | GSI / TTL | Purpose |
|---|---|---|---|
| `HubsTable` | `PK: hubId`, `SK: itemType` | — | Collection point `availableQty`, `reservedQty`, `lat`/`lng`, monotonic `version` |
| `SheltersTable` | `PK: shelterId`, `SK: itemType` | `GSI_OpenNeeds` (`cityItemPk`, `shelterId`) | Shelter `requestedQty`, `allocatedQty`, `deliveredQty`, `urgency`, `lat`/`lng`, `version` |
| `ClaimsTable` | `PK: claimId` | `GSI_ByShelter` (`shelterId`, `itemTypeStatus`) · TTL | Active & historical deliveries, 30-min lease expiry, `excessQty`, reroute suggestion |
| `RequestsTable` | `PK: requestKey` | TTL (24h) | Idempotency ledger (`payloadHash`, `responseStatus`, `responseBody`) |

### Production Security & Hardening Roadmap

* **CORS Restriction (Live):** API Gateway `AllowedOrigin` is locked to `https://wraprelay.amplify.app`.
* **Demo Controls Isolation:** `POST /reset` and `POST /demo/expire-claim/{id}` are gated behind the SAM parameter `DemoMode` (`true` for hackathon evaluation, `false` in production).
* **Authentication (Production Next Step):** The hackathon demo uses a role switcher (`Aarav`, `Meera`, `Shelter Alpha`) so judges can test multi-role workflows without sign-up friction. In production, API Gateway attaches an **Amazon Cognito JWT Authorizer** with `volunteer` and `coordinator` groups, deriving `volunteerId` strictly from verified token claims (`requestContext.authorizer.jwt.claims.sub`) rather than the request payload.

---

## Live Dispatch UI & Hard-Part Verification

The frontend (`frontend/`) provides:
* **Interactive Live Dispatch Map (Leaflet + OpenStreetMap/CARTO):** Real zoomable Ghaziabad street map plotting hub inventory, urgency-coded shelters with clickable popups, animated `In Transit` routes, and live amber `Reroute Suggested` vectors with Haversine distance badges.
* **1-Click Hard-Part Tests:** Run **10x Race**, **Double-Tap**, **Mid-Route Reroute**, and **Expire** directly against live AWS Lambda + DynamoDB and inspect HTTP status codes in the collapsible `Logs` drawer.

---

## Local Development & Automated Tests

Requires Node.js 22+ and Docker (for DynamoDB Local).

```bash
# Backend (Terminal 1)
cd backend
npm ci
npm run db:up        # Starts DynamoDB Local on :8000
npm run seed         # Creates local tables + demo seed data
npm run dev          # Local Express wrapper on :3001

# Frontend (Terminal 2)
cd frontend
npm ci
npm run dev          # http://localhost:5173
```

### Verification Suite (56 Passing Tests)

```bash
cd backend
npm run test:local
```

Covers atomic claims, optimistic lock conflicts, idempotency replay & `422` hash mismatch, 30-minute lease expiry, mid-route reroute splitting, a 200-way parallel race on the last bundle, and a 500-operation randomized conservation invariant test.

---

## Deployment & Docs

* Deployment guide: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
* Spec & edge-case rules: [`docs/SPEC-AMENDMENTS.md`](docs/SPEC-AMENDMENTS.md)
* Demo walkthrough: [`docs/DEMO-SCRIPT.md`](docs/DEMO-SCRIPT.md)

---

## AI Tools & Open-Source Disclosure

* **AI Tools Used:** Google Gemini (architecture review, TypeScript/UI refinement, documentation) and Google Flow / Veo (intro/outro B-roll visuals for the demo video). All system design decisions, AWS deployments, and automated tests were verified live by the team.
* **Open-Source Libraries:** React, Vite, Tailwind CSS, Leaflet, Zod, AWS SDK for JavaScript v3, Vitest, fast-check, esbuild.
