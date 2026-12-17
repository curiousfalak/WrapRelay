# WrapRelay

Work in progress. See `docs/SPEC-AMENDMENTS.md`.

## Local (backend)
```bash
cd backend
npm install
npm run db:up        # DynamoDB Local on :8000
npm run seed         # creates tables, seeds 16 BLANKET / 12 JACKET
npm run dev          # API on http://localhost:3001
npm run typecheck
npm test
```

Try it: `curl http://localhost:3001/state`
