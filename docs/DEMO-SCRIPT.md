# Demo video script (about 3 minutes)

The rules require the video to **show AWS in use**, not just name it. Record in this order. Have the AWS console tabs open and signed in beforehand, and click **Reset Demo Data** right before recording.

## 0:00 The problem (20s)
One sentence: donated blankets and jackets pile up at hubs while shelters run short, and the hard part is keeping stock correct when volunteers collide or needs change mid-route.

## 0:20 The live app on AWS (30s)
- Show the browser address bar on the **Amplify URL**, and the API host next to the green dot in the header (`...execute-api.ap-southeast-2.amazonaws.com`).
- Point at the three columns: hubs (stock), shelters (needs), pickups (claims).

## 0:50 Two volunteers, one bundle (45s)
- Open two windows: **Aarav** and **Meera**. Both claim the last 10 blankets for Shelter Alpha.
- One succeeds; the other sees a clear conflict message. The stock bars stay balanced.
- Say: this is a DynamoDB transaction with conditional writes, not a UI check.

## 1:35 A shelter's need changes mid-route (45s)
- Aarav picks up the bundle (IN_TRANSIT).
- As **Shelter Alpha**, drop the blanket need from 10 to 4.
- The claim flips to REROUTE_REQUIRED with a suggested shelter; reroute it and show the quantity split. Totals still balance.
- Optional: *Expire Active Lease* on a reserved claim to show stock returning.

## 2:20 Prove it is AWS (40s)
Switch to the AWS console, in this order:
1. **Amplify**: the deployed app and its build.
2. **API Gateway**: the HTTP API and its routes.
3. **Lambda**: the six functions; open one and show the CloudWatch log lines from the claims you just made.
4. **DynamoDB**: Explore items in `Claims`, showing the new claim and its `version`.

## 3:00 Close (10s)
One line on the invariants and the tests (56 tests, including a 200-way race against DynamoDB).

## Before you record
- [ ] Deployed with `DemoMode=true` and `AllowedOrigin=https://<your-amplify-domain>` (see `docs/DEPLOYMENT.md`)
- [ ] `VITE_API_URL` set in Amplify and the site shows live data
- [ ] Reset Demo Data clicked once
- [ ] After judging closes: deploy with `DemoMode=false` and the same `AllowedOrigin`
