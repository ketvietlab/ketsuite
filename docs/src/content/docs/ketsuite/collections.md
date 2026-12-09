---
title: Collections and branch funds
description: Order receipts, employee custody, bank matching, carrier advances and one physical cash book per branch.
---

The Commerce web workspace at `/admin/sales/collections` groups customer collections,
employee hand-ins, bank matches, branch cash counts, bank deposits, carrier advances
and batch handover receipts. An order links to this workspace with its received,
pending and remaining amounts. Shipment records link to COD corrections, cash freight
and partial-delivery returns. The workflow uses company-scoped records and checks
allowed branches on every fund operation.

## Configure before collecting

Create a cash journal and a distinct cash account for each branch. Configure its
customer receivable, employee custody, carrier advance and cash-in-transit accounts.
A physical cash account cannot back two branch funds. Once the fund has ledger or
custody activity, account mappings cannot change; limits remain editable. Configure
a cash-difference account to enable automatic posting within the configured limit.
Otherwise differences wait for approval. Above-limit differences always wait.

Set the company default COD mode and the modes supported by each carrier. Both
settings currently apply within the selected company. Configuration changes do not
change the collection mode on existing shipments. Existing carriers default to
carrier collection. Select the branch fund on a shipment before
handover when receiving a driver advance or assigning an internal shipper.

`pos.bindBranchFund` links a register to this same cash journal while all its sessions
are closed. Cash payments, ordinary-order receipts and carrier advances then share
the branch ledger. Session cash balances read that ledger. Bound-register cash
movements require a counterpart account and post a ledger entry; reversing a movement
reverses its entry. Opening counts do not create cash a second time.

## Received, pending and remaining

Counter cash credits customer receivables and debits the branch cash account.
Employee-held cash credits customer receivables immediately and debits the employee's
custody account, with the employee partner on the ledger line. The customer is paid
while the employee still owes the business. This is not a second customer receipt
when the employee hands the cash in.

Bank declarations remain pending without ledger entries until a posted incoming
statement transaction is matched. Remaining money is the order total minus received
and pending amounts. A receipt before invoicing is linked as an order deposit;
posting the invoice applies it automatically. A receipt after invoicing applies
against the existing invoice. Legacy deposit entry is refused once branch funds
are configured, so it cannot bypass custody or pending-payment limits.

Collecting against an existing open shipment reduces its COD. With several open
shipments, choose the shipment whose COD should fall. Advances must be corrected
before accepting an incompatible payment. When the customer pays by transfer at
delivery, the bank declaration can reduce COD to zero without recording received
money. Withdrawing an unmatched declaration restores COD on an open shipment; after
delivery it instead leaves the order's remaining amount outstanding.

## Hand-ins and bank reconciliation

A hand-in reserves selected employee-held collections. Submitted reservations prevent
the same cash being included twice. The cashier confirms actual cash received.
Shortages stay with the employee; surpluses and shortages require a reason. A bank
hand-in also requires an exact, unused incoming statement transaction. Reversing a
hand-in reverses its entry, releases any bank match and restores employee custody.

Bank matching supports one statement transaction allocated to several declarations,
and several transactions against one declaration. All allocations must total the
actual bank transaction. A larger receipt requires a reason and available order
capacity. A smaller receipt leaves the rest pending; the reconciler can close the
remainder with a reason. Closing a short declaration restores the unpaid COD on an
open parcel; reversing the bank match reserves the declared amount again. Same-order, same-bank, same-day duplicate declarations for
the same amount and trimmed reference are refused. Separate equal installments use distinct transfer references; blank references still detect repeated declarations. Rejected and withdrawn declarations require reasons.

Suggestions score the order/reference, customer, amount and nearby booking date.
They are suggestions only: confirmation is explicit. The workspace also shows
collections outstanding since prior days, shortages and unfinished advances.

Reverse bank matches from the collection workflow. This reverses every allocation,
restores declarations and releases the statement transaction for a corrected match.
A replacement retains the preceding reconciliation snapshot in accounting audit.
Generic ledger reversal is blocked for collection, hand-in, transfer and COD entries
because reversing only their journal entry would leave operational balances wrong.

Proof images or PDFs are uploaded through the storage service, private to the
company, with a 5 MB request limit. The record stores the attachment link. The public
`sale.collectionPaymentQr` contract returns unavailable unless the deployment supplies
a country-specific payment-instructions adapter. Generating or displaying a QR code
does not create a declaration or mark money received.

## Carrier COD

- Carrier collection: delivery debits the carrier receivable and credits the customer.
  The existing carrier-statement workflow settles COD and charges separately.
- Driver advance: handover debits branch cash and credits the carrier advance liability.
  Delivery clears the advance against the customer; only any remainder becomes
  carrier-held COD. A failed return refunds the advance from branch cash.
- Internal shipper: delivery records employee custody; later hand-in moves it to cash
  or bank without paying the customer twice.

Cash freight is a separate expense/payment and is removed from the carrier statement's
unpaid fees. Return freight can be added with a reason when the parcel is returned.
Partial delivery records actual COD, refunds excess advance and creates a return
picking for selected quantities. That picking follows the existing receipt workflow;
creating it does not silently validate stock receipt or issue a credit note.
Batch handover records list the successfully handed-over shipments and their advances.

COD mode can be changed after handover without a mandatory reason. The command
reverses prior custody/advance entries and posts the new mode, retaining the correction
history. Any active carrier-statement line, including a draft statement, or submitted/
received employee hand-in blocks the change. Resolve that document first. Period locks
and manual receivable settlements also refuse unsafe corrections atomically.

## Cash control and authorization

Bank deposits post cash to transit first, then an exact bank match clears transit.
Cash counts include all posted cash, including advances and POS movements. A stale
count cannot overwrite intervening cash activity. Posting a count difference is
idempotent. The company collection gate serializes competing custody commands on both
SQLite and PostgreSQL; money calculations use exact minor-unit integers.

`sale.collection` permits taking money and submitting hand-ins. The separate
`sale.collection-reconcile` bundle permits matching, receiving, reversing and approving
cash differences. `sale.collection-configure` owns funds and company COD defaults.
Shipment correction uses stock transfer authority; partial delivery uses stock approval.
Every rendered action also checks its function permission. No mobile or external
carrier API rollout is implied by enabling these web screens.


Accounting lifecycle and collection settlement share one transaction in Commerce.
The company collection gate is taken only for moves linked to Sales orders when the
company has a branch fund. Bank reconciliation undo resolves the affected orders
through its allocations and both sides of the partial reconciliations, including
ordinary bank matches against sales invoices. It checks this scope before the
residual read/write stage and again before settlement; reversed partials retain
the links needed for that final check. Unrelated accounting moves and unconfigured companies do
not wait on this gate. Ownership refusals for existing entries are checked before waiting. Corrections of
missing entries conservatively take the gate and recheck ownership, so a concurrent
collection entry cannot appear between the guard and the accounting stage. Scope is checked
again inside the transaction: if a newly configured fund or sale link requires the gate,
the unlocked attempt rolls back and retries with the gate before accounting writes.
Configuration committed after the last scope check applies to later collection commands. Automatic collection settlement is enabled only after branch funds are configured; legacy deposits otherwise keep explicit application. Posting, cancelling, reversing and undoing bank reconciliation join their
accounting stages to that transaction; a returned refusal or failed settlement rolls
back all stages. Concurrent commands wait on an unconditional update of the company
lock, then re-read balances. Invoice/receipt items are fetched only through the order's
sale-line and move IDs, in bounded batches; automatic reversal allocations use indexed
debit/credit-line lookups. The existing has-many relations supply the sale-line and
move indexes. Collection-owned entries retain `account.Move.collectionOwned` through
reversals, so direct accounting correction checks ownership by primary key without
scanning the collections or shipment histories. Native carrier COD uses its indexed
shipment entry link.
