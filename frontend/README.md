# WrapRelay frontend (Dev B)

```bash
cd frontend
copy .env.example .env      # macOS/Linux: cp .env.example .env
npm install
npm run dev                 # http://localhost:5173
```

Run the backend first (`npm run db:up`, `npm run seed`, `npm run dev` in `backend/`), or point `VITE_API_URL` at the deployed API.

## Structure
- `src/api.ts` fetch client; every `POST /claim` and `POST /claim/:id/reroute` sends a fresh `Idempotency-Key`
- `src/hooks.ts` 3s polling of `GET /state`; lease countdown uses `serverTime`, not the browser clock
- `src/components/` Header (role switcher), ConservationBars, HubsColumn, SheltersColumn, PickupsColumn, DemoDrawer

## Dev B checklist
1. Run it locally and click through every flow (claim, pick up, release, deliver, shelter need `- / +`, reroute, return to hub).
2. Polish: spacing, phone width, empty and error states.
3. Amplify: new app from the GitHub repo, branch `main`, monorepo app root `frontend`, env var `VITE_API_URL=<ApiUrl from sam deploy>`.
4. Record the demo (reset, 10x race, double-tap, expire lease, drop a shelter need mid-route, reroute).
