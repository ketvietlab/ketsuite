---
title: Service cost allocation
---

Service costing reads posted ledger lines, freezes evidence on `account.CostRun`, and proposes allocation and recognition separately. It does not own inventory valuation or manufacturing WIP.

## Sources and objects

`ServiceCostObject` is a company-scoped management reference (code/name), not a product SKU or an implicit contract integration. The caller selects source account IDs and explicit ledger-line assignments. The Vietnam screen offers 621/622/627 and the selected WIP account. Direct WIP sources are already capitalized and do not generate another transfer.

`createServiceCostRun` reserves source lines atomically, freezes their financial fingerprints and explicit confirmed-output drivers, allocates shared signed amounts with integer largest remainders, and creates a multi-line `ServiceCostProposal`. The bases are quantity, quantity times coefficient, and total direct cost. Object totals cannot be negative. All inputs, object labels and results remain frozen even after cancellation or reversal. Late costs are selected in a later run.

## Approval and ledger ownership

The proposer and approver must be different authenticated actors. Approval uses `insertDraftMove` inside the proposal transaction; no posting occurs. `postServiceCostProposal` uses Accounting's `postMoveById` on the same transaction, including normal date, account, period-lock, sequence and audit checks. Generated entries are source-owned; ordinary draft editing, posting, cancellation and reversal direct users to the costing workspace.

`createServiceCostRecognition` requires an applied allocation. Each selected object's percentage is cumulative, from 0 to 100. The new amount is rounded cumulative cost less already posted recognition, never a second percentage of the remaining balance. One unresolved recognition per run is permitted. Approval/posting are separate again. Unrecognized amounts remain in WIP.

## Corrections and concurrency

A company-scoped fence serializes allocation claims, proposal changes and source reversals. Fence and policy primary keys include the active company because database ids are tenant-wide. Source lines are fetched by the selected moves and active claims by line-id chunks, rather than scanning the entire line/claim tables. Stable request IDs compare input hashes; retries cannot silently adopt different requests. Source facts are checked again before approval and allocation posting. Cancel drafts; reverse posted proposals on an open-period date. Allocation cancellation/reversal is refused until dependent recognition proposals are cancelled/reversed. Claims are then released, while snapshots and audit events remain.

## User interface and access

`/admin/accounting/costing` is an operational workspace using native forms, relation pickers, FaifoGrid and shared confirmations. A selected run displays evidence, frozen results, cumulative recognized/unrecognized amounts and linked entries. History displays the latest 100 allocations. The old reconciliation snapshot screen is at `/admin/accounting/costing/snapshots`.

Readers use `account.sensitive`, preparation uses `account.operate`, and approval/posting/correction use `account.approve`. Domain checks additionally prevent self-approval. The UI preserves refused grid edits and has VI/EN Help. Automatic late-cost/depreciation/draft-source alerts and manufacturing costing are not part of this service workflow.

## Verification boundary

Consumer verification uses the Commerce composition in `apps/faifosuite/apps/commerce.ts`. Run the scoped service-costing and monthly asset-period tests, including the journal screen's `reverseNetting` adapter, and directly affected producer checks; no other deployment suites are needed locally.

The consumer checks are reproducible from `apps/faifosuite` after building the shared packages:

```sh
# Run from: apps/faifosuite
./node_modules/.bin/tsc -p tsconfig.commerce-costing.test.json
node tools/prepare-commerce-costing.mjs
TZ=UTC node --test --test-force-exit --test-timeout=60000 .test-build-costing/e2e/commerce-service-costing.e2e.test.js .test-build-costing/e2e/accounting-asset-period.e2e.test.js
../../faifosuite/node_modules/.bin/tsx --tsconfig tsconfig.json tools/service-costing-permissions.ts
```

The permission helper checks only the affected account modules as composed by Commerce, preserving the other deployments' recorded membership/effect unions. It does not replace the full permission gate on develop. The shared package build compiles more than Commerce; no other deployment test suites are run by these commands.

2026-11-04 local evidence: five Commerce SQLite tests passed (allocation bases and signed rounding, source reservation concurrency, HTTP forms/locales/CSRF, approval separation, recognition, locked posting/reversal rollback, cancellation/reversal and existing WIP). The focused producer test `account costing: immutable snapshots reproduce and only propose draft adjustments` also passed. The new malformed-number and missing-run assertions failed against the previous artifacts before their fixes, then passed against the rebuilt artifacts.

Chromium checks covered the VI desktop workflow at 1440×900/light (self-approval refusal, approval to draft, separate posting, Help) and VI/EN mobile at 390×844/dark (contained horizontal tables, centered confirmation, cancellation, editable native grids and calculation). Preview uses an isolated synthetic database; no real tenant, PostgreSQL or deployment was exercised. Desktop softphone reported an unrelated 503 in the unconfigured fixture; the final mobile costing workflow had no browser errors.

## Review corrections and rollout

The review by Account Leader (#8215) identified a multi-company primary-key collision. `CostingFence` now uses `service:<company>`, and the allocation policy uses `service-allocation-v1:<company>`. The regression exercises manual reversal in the second company and independent allocation/approval/posting/reversal in two companies within one tenant.

That test also exposed the pre-existing singleton `account.PeriodPolicy` collision during source posting. `policyOf` now creates `policy:<company>` for new companies. An existing scoped legacy `policy` row is reused with its dates, period controls and revision intact. The upgrade regression renames an initialized, locked policy to its legacy id and verifies its lock survives while company B can post and reverse independently.

The Vietnam route validates 154/632 selections on the server for both query and form inputs; generic public costing remains chart-neutral. The legacy snapshot screen excludes `service_allocation` runs. Managed templates containing the changed account capabilities have incremented versions (Commerce accountant effective version 18 and auditor 15, plus corresponding cosmetic/hospitality/office templates). During deployment, reapply those managed templates through the normal `user.applyRoleTemplate` revision-checked flow and verify role health; version changes alone do not refresh tenant grants. This local work does not apply roles to a real tenant or authorize a deployment. Runtime checks remain scoped to Commerce; other template version changes are data updates, not claims of cross-deployment testing.

Post-review verification: all eight Commerce SQLite cases passed, including tampered VN account selections (POST and query), legacy-list separation and the three multi-company/upgrade regressions. The two focused producer cases for CostRun and period locks passed; scoped Commerce typecheck, shared build, changed-file Biome, diff checks and Commerce catalogue/role snapshot checks passed. These server/data corrections did not change layout; the earlier browser evidence was not rerun for this review pass.

Regression proof: temporarily replacing the built company-specific fence id with `service` made the company-B manual reversal test fail; replacing only the built allocation policy id with `service-allocation-v1` made the two-company test fail with `E_CROSS_COMPANY_REFERENCE`. Both generated artifacts were restored byte-for-byte immediately after each check. Authored source was not changed by these mutation checks.

Integration reconciliation (2026-11-04): rebased onto `24b1eeddd` after the monthly asset-period work landed. `period.ts` is unchanged from that baseline: reuse the explicitly company-filtered legacy policy before creating a company-specific policy. Both asset and costing draft guards remain, and ordinary reversal retains the depreciation exception alongside costing's source-claim checks and fence. Permission snapshots were regenerated from this combined implementation.

All nine Commerce cases passed on the reconciled baseline, including a new real monthly depreciation flow: create and activate an asset, generate and post `KH/2026-10` with a debit to 627, reserve that line for service costing, refuse reversal with `sourceClaimed` without changing the entry or posted schedule, cancel the costing proposal, then successfully reverse depreciation and restore the asset's accumulated amount. The legacy-policy and both-company cases also passed against the integration implementation. The two focused producer cases, shared package build and scoped Commerce typecheck passed again. No PostgreSQL, other deployment suites or additional browser verification were run for this reconciliation.

Journal-adapter correction (2026-11-04): `reverseNetting` invokes the reversal handler with its own effects, so it must declare the source-claim read and costing-fence read/write as well. Both reversal entry points now reuse `serviceCostReversalEffects`; the account permission snapshot records the same access. The depreciation-source regression checks refusal through both entry points while the source is claimed, then successful reversal through `reverseNetting` after cancellation. The scoped compiler and command above include the monthly asset-period suite to exercise the journal screen adapter.

After this correction, the two Commerce suites passed together with `TZ=UTC`: 9 service-costing cases and 6 asset-period cases (15/15), including the previously failing journal adapter. The focused producer command `TZ=UTC node --test .build/test/account-netting.test.js` passed (1/1). Shared build, scoped Commerce typecheck, changed-file lint/format and regenerated Commerce permission checks passed. PostgreSQL and browser verification were not rerun for this effects-only correction.
