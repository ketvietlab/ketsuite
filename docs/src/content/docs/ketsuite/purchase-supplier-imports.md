---
title: Supplier price imports
---

The vendor pricelist collection opens `purchase.supplierImport` in the native record
modal. It accepts UTF-8 CSV or a single-sheet XLSX (96,000 bytes), or pasted CSV/TSV
(64 KiB), at most 500 data rows. The header is exactly
`vendor,product,minQty,price,lead,validFrom,validTo,vendorCode,id` in that order.
Formula cells are refused. Monetary values remain decimal strings; date cells must
be ISO calendar days, stored at midnight UTC like the ordinary form and interpreted
by the company-calendar supplier-validity contract.

`vendor` resolves only the active partner's `ref`; `product` resolves only an active
SKU's `defaultCode`, in the active catalogue company. Missing or ambiguous codes
are row errors, never name matching. A blank ID creates a supplier price. An ID must
already belong to that supplier/template and, when variant-specific, that SKU.
Updates preserve the existing unit, discount, sequence and product name. Each product
still admits at most 20 supplier prices. Importing 500 rows therefore spans products.

`purchase.previewSupplierImport` validates and returns rows, field errors and an
expected revision without storing anything. `purchase.importSupplierInfo` requires
that revision, re-resolves the source, locks affected templates in sorted order and
uses `saveSupplierInfo` in one caller-owned transaction. A writer refusal aborts all
rows. Ordinary single-price saves use the same service and template locks.

The revision covers current supplier rows and affected template revisions. Changing
the submitted text/file requires a fresh preview. A company-scoped import sequence
serializes submissions; append-only `SupplierImport` receipts are addressed by a
hash of the company, canonical parsed cells and expected preview revision. Retrying
the same request returns the original receipt, even after a response is lost, and
creates no duplicate prices. A fresh preview after a manual price change allows
the same file to be applied again.
A changed price must be imported with its explicit ID. Receipts record actor, time,
source cells and create/update counts; no public receipt writer is exposed.

Both functions belong to `purchase.configure` and also check the existing
`purchase.saveSupplierInfo` grant. The context and import link enforce those grants.
The native collection uses shared row-list islands, retaining filters, grouping,
favorites, URL state and refresh after import. VI/EN Help documents the complete
preview/commit flow and limits.

Verification is scoped to Commerce: `purchase-supplier-import-format`,
`purchase-supplier-import-http`, directly affected single-price contracts, and
`e2e/commerce_supply/supplier-price-import.spec.ts` (paste, file picker, mobile Help,
permission refusal). The private host composition is `apps/faifosuite/apps/commerce.ts`;
`commerce_supply` names its public Commerce browser fixture/lane, not a host file.
