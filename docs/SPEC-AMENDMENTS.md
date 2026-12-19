# Spec amendments (supersede the master prompt where they conflict)

1. **Race test quantities.** Every request in `race.test.ts` claims `qty: 10` from `hub-north` BLANKET to `shelter-alpha` (unmet 10). Exactly one request can win. Assert no 5xx.
2. **Unmet need.** `unmet = requestedQty - allocatedQty - deliveredQty`.
   `allocatedQty` = quantity in claims RESERVED or IN_TRANSIT bound to that shelter.
   - Claim created: `allocatedQty += q`
   - Release / shrink on need drop: `allocatedQty -= q`
   - Delivered: `allocatedQty -= q`, `deliveredQty += q`
   - Flagged REROUTE_REQUIRED: the surplus leaves the old shelter's `allocatedQty` in the same transaction
3. **Conservation.** A REROUTE_REQUIRED claim keeps its full `quantity` in In-Transit. Its allocation to the old shelter is `quantity - excessQty`; the excess counts as allocated to no shelter until rerouted or returned. The invariant check in `lib/invariants.ts` enforces this per shelter.
4. **Reroute split.** Parent claim shrinks to the quantity the old shelter still needs, a child claim (`parentClaimId`) carries `rerouteQty` to the target. Transaction: idempotency row, parent, child, old shelter, target shelter (5 items).
5. **`updateNeed` ceiling.** At most 40 affected claims per call (claim item + aggregated hub item each, plus shelter and margin, under 100). Above that return `413` with a message (async chunking is the scaling path for larger shelters).
6. **Local vs cloud contention.** The race test accepts `ConditionalCheckFailed` and `TransactionConflict` losers (both `409`).
7. **Demo safety.** `POST /reset` and `POST /demo/expire-claim/{id}` return `404` unless `DEMO_MODE=true`. The SAM parameter `DemoMode` defaults to `false`.
8. **Time fields.** `claimExpiresAt` and `serverTime` are Unix seconds (so the UI countdown does not depend on the browser clock); `updatedAt` is epoch milliseconds.
