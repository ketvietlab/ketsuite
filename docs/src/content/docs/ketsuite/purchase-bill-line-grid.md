---
title: Draft vendor bill line grid
---

Commerce's accounting bill page opens the native `purchase.billLines` record modal
when a draft vendor bill has purchase lines and the reader holds
`purchase.applyBillLineGrid`. FaifoGrid edits quantity, unit price before discount and
discount only. It cannot add/delete rows, change the product, source order, unit,
posting account or tax. Both commands also require `purchase.createVendorBill` and
`account.getMove`. The functions belong to `purchase.configure`.

`purchase.previewBillLineGrid` takes `{id, expectedRevision, changes}` and returns
quoted totals and the same `billMatch` result used by the #1864 posting gate, using
candidate lines without writing. After any edit, the old preview is hidden. The
saved-draft matching remains clearly labelled until the next preview.

`purchase.applyBillLineGrid` re-reads the draft, validates all changes, quotes taxes
through `quoteVendorBillItem`, and builds goods/tax/payable lines with
`buildVendorBillLines`, the same builder used by `createVendorBill`. It passes the
complete result to accounting's `replaceDraftMove`, which shares all monetary,
company, journal and open-item checks with `insertDraftMove`. The accounting boundary
claims the exact revision, replaces lines and advances that revision once in the
caller's transaction. Any refusal rolls everything back; there is no partial save.
Posting races use the same move revision. The native modal sends an idempotency key;
the kernel replays the same keyed save without applying another revision. A different
save with an old revision is refused. No stale save is silently retried.

Only unmodified generated bill structures are supported: a bill with extra manual
journal lines is refused rather than dropping those lines. Quantity and unit price
must be positive; discount must be at least zero and below 100%, as the ledger does
not accept zero-value journal items. Existing source, unit, discount, expense and
tax account choices are preserved unless the corresponding editable value changes.
All money remains decimal text; posting still checks quantity and price tolerance.

Help is provided in Vietnamese and English. Verification uses Commerce HTTP tests
for preview purity, totals/tax/payable, stale/concurrent revisions, rollback,
permissions, posted bills and the existing matching gate, plus the
`e2e/commerce_supply/purchase-bill-line-grid.spec.ts` browser flow. The host deployment
is `apps/faifosuite/apps/commerce.ts`; `commerce_supply` is its browser lane.

Creation quotes use the purchase order tax-price snapshot; grid previews and saves use the bill
snapshot. Changing the company price policy later never reinterprets these saved prices.
