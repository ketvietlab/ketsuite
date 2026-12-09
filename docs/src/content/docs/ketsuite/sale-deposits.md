---
title: Sales deposits
description: Collecting a deposit on a quotation or order as a customer receipt, and setting it off against the order's invoice.
---

A deposit secures a sale before the goods are delivered. For goods the invoice is made when ownership passes, paid or not (Vietnam, Decree 123/2020, article 9), so a deposit is **not invoiced**: it is a posted customer receipt in Accounting against the customer's receivable account, linked to the order (`sale.OrderDeposit`, one row per `account.Payment`). Once the order's invoice is posted, the receipt is set off against it, and the invoice then owes only what is left. Posting the invoice does this itself for every unapplied receipt of the order on the same receivable account; `sale.applyDeposit` stays for a receipt collected after the invoice was posted.

## Functions

`sale.collectDeposit({ id, orderId, amount? | percent?, method, date?, memo? })` takes a deposit on a sent quotation or a confirmed order of the company that is not owned by an external channel. Exactly one of `amount` (positive) or `percent` (more than 0, at most 100, of the order's `amountTotal`) is given. It registers an inbound customer payment (`account.registerPayment`) named and keyed `id`, by `method` (`cash`, `transfer`, `cod` or `card`), into the cash or bank journal accounting bound to that method (see Payment methods below) and crediting the company's default receivable account (`account.Defaults`), with the order's name as its payment reference, and posts it. The order's deposits that are not reversed never add up to more than its total. Retrying with the same `id` returns the same receipt; an `id` already used by another order's deposit is refused. The request carries no journal or account: a request that names `journalId` or `receivableAccountId` is refused as unknown input, so a seller cannot redirect the money. Errors: `sale.error.deposit.{missing, reused, state, amountOrPercent, percent, amount, exceeds}` and `sale.error.paymentMethod.{unknown, unconfigured}`; a method that is not set up (or a company without a receivable default) collects nothing.

`sale.applyDeposit({ orderId, paymentId, invoiceId })` sets a deposit of the order off against one of the order's posted customer invoices (an `out_invoice` with a line billing a line of the order): a partial reconcile `<paymentId>:apply:<invoiceId>` between the invoice's receivable line and the receipt's, for the smaller of what the invoice still owes and what the receipt has not yet set off. Both must use the same receivable account. Retrying changes nothing. Errors: `sale.error.deposit.{missing, invoice, invoicePosted, account, nothing}`.

Both functions are idempotent and agent-enabled. `collectDeposit` needs only the `sale.deposit` bundle, which sellers hold (no accounting right); `applyDeposit` stays the accountant's (`approve`, `invoice`, `sale.domain-policy`). `sale.getOrder` returns `deposits`: each receipt's `id`, `name` (its posted entry number, e.g. `BNK/2026/00001`), `moveId`, `amount`, `unapplied`, `date`, `journalId`, `journalName`, `receivableAccountId`, `state` and `currency`. A reversed receipt (`account.reverseMove` on its entry) shows `state: 'reversed'` and nothing unapplied, and no longer counts toward the order's total.

## Screen

The order page has a **Deposits** card beside **Invoices** once the order has a deposit or the reader may collect one. It lists each receipt (linked to its accounting entry for readers of invoices), the date, the journal, the amount and what is not yet set off. **Collect deposit** (sent quotation or confirmed order) asks for a percent of the total or an amount, the payment method, the date and a note, with a notice that no invoice is made. A method accounting has not set up shows a notice and cannot be collected; accounting's notice links to the setup. **Set off against invoice** appears while a receipt still holds something and a posted invoice exists. Sellers collect but do not set off. The order Help (VI/EN) has a **Deposits** section.

## Payment methods

The four methods are fixed: cash, bank transfer, COD, card. Accounting binds each to one cash or bank journal under **Sales → Configuration → Payment methods** (`/admin/sales/payment-methods`); the money's account is that journal's default account, and the other side is the company's default receivable account. `sale.listPaymentMethods` tells any collector which methods are ready; `sale.listPaymentMethodSetup` (journal and account) and `sale.savePaymentMethod({ method, journalId, expectedRevisionId? })` need the `sale.payment-methods` bundle, held by accountants, so sellers never see which journal or account a method uses. Only an active cash or bank journal with a default account can be bound. Invoice and tax work reads the same `sale.PaymentMethod` rows.

## Commerce order payments

On the order’s **Payments** tab, **Collect payment** records a deposit or applies a receipt to posted invoices for that order. The seller enters the amount or percentage, payment method, date and reference. The payment method supplies the configured journal and payment account.

New receipts appear as **Recorded**. Accounting compares the receipt to the bank statement or cash book in **Accounting → Payment reconciliation**, then marks it **Reconciled** or rejects it with a reason. An authorised seller can cancel their own recorded receipt with a reason before reconciliation. Cancelling a posted receipt records its accounting reversal.

**Refund** links a new request to an original receipt. Open requests reserve the refundable balance. A different authorised person approves the request before Accounting posts the outbound payment. A deposit refund is applied against the remaining unapplied credit on the original order’s receivable account. The approved refund then enters the reconciliation queue.

## Branch collections

Once branch funds are configured, use [Collections and branch funds](./collections/) for cash, employee custody and pending bank declarations. Its receipts apply automatically to posted order invoices.
