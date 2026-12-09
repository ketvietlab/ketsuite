---
title: Sales order pricelists
description: Default pricelist and payment term of a new quotation, and Update prices.
---

A new quotation (`sale.createOrder`, quotation templates, saving a draft from the page, CRM quotations) that does not name a pricelist takes the customer's pricelist from `sale.CustomerTerms`; a customer without one gets the company's first active pricelist by sequence, then id. The payment term follows the customer's terms the same way. A caller that names a value keeps it, including an explicit `null` for no pricelist or no term. The storefront passes its own pricelist (or none) and no term, so a web order keeps the prices its cart showed.

`sale.updatePrices` (bundle `sale.quote-operate`) reprices a draft or sent, locally owned, unlocked quotation at its current revision. It may switch the pricelist first; the new one must be active and in the order's currency. Every product line with no stock move, no invoice line and nothing delivered or invoiced is priced again by that pricelist as if just added: a manual price and discount on such a line give way. Rewards, discounts, combo items and lines with history keep their prices. A quotation that already has stock or invoice history (a cancelled order set back to draft) edits its lines one by one, as a confirmed order does, with the computed price and discount. With nothing to reprice, the pricelist change still moves the order to a new revision. Any refusal rolls back the pricelist change. A confirmed order keeps the pricelist it was sold under.

There is no default flag: the company's default pricelist is its first active pricelist by sequence, then id (`defaultPricelistId` in `pricing/defaults.ts`). `sale.createOrder` and the new quotation form use the same rule. The form comes with that pricelist chosen; while the seller leaves the picker alone, the create command does not name it, so a customer's own pricelist still wins on the server, and the picker's help says so. Once the seller picks a pricelist, the default picked again included, it is sent. A pricelist with no rule prices every product at its listed sale price (`pricing/line-price.ts`), so a new pricelist sells at once.

### Default pricelist of a new tenant

`planDefaultPricelist(companyId, existing, locale)` returns the `pricing.savePricelist` input a company still needs: id `pricing-default-<companyId>`, name **Bảng giá chung** (Vietnamese) or **Default price list** (English) by the tenant's locale, sequence 10 (before the 16 that `savePricelist` gives a new pricelist, so it stays first until someone reorders or archives it), no rule. `savePricelist` takes the company's currency. A company that has any pricelist, active or archived, renamed included, gets nothing, and nothing is rewritten: a rerun keeps the seller's choices. The plan never runs by itself: the deployment decides which tenants get it, for example only when a tenant is provisioned and never on one that already runs. Két Việt's provision gives it to every active company when it creates the tenant; a rerun completes only a provision that stopped before this step (the default units are there and no pricelist at all), for the administrator's company only.

The quotation page shows **Update prices** beside the products table when the viewer may run it; the dialog picks the pricelist (pre-filled with the current one) and posts with the order revision and an idempotency key. VI/EN screen Help documents the defaults and the action.

Changing a quantity keeps a negotiated price; only automatic prices follow the pricelist's quantity breaks.
