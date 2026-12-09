// The cards that list what came out of the order: its saved unit costs, deliveries, invoices,
// deposits and history. Each is one table in one titled card.

import { ActionGroup, DataTable, LinkButton, Surface } from 'faifo-design'
import { dialog, locallyOwned, stateLabel, t } from './shared.tsx'
import type { Context } from './shared.tsx'

/** A delivery or invoice opens where the viewer may read it. */
const linked = (label: string, href: unknown) =>
  href ? <LinkButton label={label} href={String(href)} variant="tertiary" /> : label

/** Saved lines' unit costs: what the order earns is for staff, never on the customer's copy. */
export const costsCard = (c: Context) => (
  <Surface
    title={t(c, 'cost.saved')}
    body={
      <DataTable
        rows={c.data.lineCosts ?? []}
        id={(row) => String(row.lineId)}
        label={t(c, 'cost.saved')}
        responsive="scroll"
        columns={[
          { key: 'name', label: t(c, 'field.product'), cell: (row) => String(row.name) },
          { key: 'unitName', label: t(c, 'field.uom'), cell: (row) => String(row.unitName) },
          {
            key: 'unitCost',
            label: t(c, 'cost.perUnit'),
            align: 'end',
            kind: 'currency',
            cell: (row) => String(row.unitCostLabel ?? t(c, 'cost.unknown')),
          },
          {
            key: 'margin',
            label: t(c, 'cost.margin'),
            align: 'end',
            kind: 'currency',
            cell: (row) => String(row.marginLabel ?? t(c, 'cost.unknown')),
          },
          { key: 'currency', label: t(c, 'cost.currency'), cell: (row) => String(row.currency) },
        ]}
        emptyTitle={t(c, 'cost.noSnapshot')}
        emptyMessage=""
      />
    }
  />
)

export const deliveriesCard = (c: Context) => (
  <Surface
    title={t(c, 'modal.deliveries')}
    body={
      <DataTable
        rows={c.data.record.moves ?? []}
        id={(row) => String(row.id)}
        label={t(c, 'modal.deliveries')}
        responsive="scroll"
        emptyTitle={t(c, 'delivery.empty')}
        emptyMessage={t(c, 'delivery.emptyHint')}
        columns={[
          {
            key: 'name',
            label: t(c, 'field.name'),
            cell: (row) => linked(String(row.origin ?? row.pickingId ?? row.id), row.pickingHref),
          },
          { key: 'product', label: t(c, 'field.product'), cell: (row) => String(row.productName ?? '') },
          {
            key: 'quantity',
            label: t(c, 'field.delivered'),
            align: 'end',
            kind: 'number',
            cell: (row) => String(row.quantity),
          },
          { key: 'state', label: t(c, 'field.state'), cell: (row) => stateLabel(c, 'delivery', row.state) },
        ]}
      />
    }
  />
)

export const canInvoice = (c: Context) =>
  locallyOwned(c) && c.data.record.state === 'sale' && c.data.permissions.createOrderInvoice === true

export const invoicesCard = (c: Context) => (
  <Surface
    title={t(c, 'modal.invoices')}
    actions={canInvoice(c) ? dialog(c, 'bill', 'createInvoice') : undefined}
    body={
      <DataTable
        rows={c.data.record.invoices}
        id={(row) => String(row.id)}
        label={t(c, 'modal.invoices')}
        responsive="scroll"
        emptyTitle={t(c, 'invoice.empty')}
        emptyMessage={t(c, 'invoice.emptyHint')}
        columns={[
          { key: 'name', label: t(c, 'field.name'), cell: (row) => linked(String(row.name), row.href) },
          { key: 'state', label: t(c, 'field.state'), cell: (row) => stateLabel(c, 'invoice', row.state) },
          {
            key: 'total',
            label: t(c, 'field.amountTotal'),
            align: 'end',
            kind: 'currency',
            cell: (row) => String(row.amountTotalLabel ?? row.amountTotal),
          },
        ]}
      />
    }
  />
)

/** Who changed the order and how (D7): the mock's last block, newest first. */
export const historyCard = (c: Context) => (
  <Surface
    title={t(c, 'modal.history')}
    body={
      <DataTable
        rows={c.data.history ?? []}
        id={(row) => String(row.id)}
        label={t(c, 'modal.history')}
        responsive="scroll"
        emptyTitle={t(c, 'history.empty')}
        emptyMessage={t(c, 'history.emptyHint')}
        columns={[
          { key: 'when', label: t(c, 'history.when'), cell: (row) => row.when },
          { key: 'actor', label: t(c, 'history.actor'), cell: (row) => row.actor },
          { key: 'action', label: t(c, 'history.action'), cell: (row) => row.action },
          { key: 'detail', label: t(c, 'history.detail'), cell: (row) => linked(row.detail, row.detailHref) },
        ]}
      />
    }
  />
)

/**
 * A deposit is a customer receipt, not an invoice (D9): taken on a sent quotation or a confirmed
 * order, then set off against the order's posted invoice.
 */
export const canDeposit = (c: Context) =>
  locallyOwned(c) &&
  ['sent', 'sale'].includes(String(c.data.record.state)) &&
  c.data.permissions.collectDeposit === true &&
  c.data.record.collectionEnabled !== true

export const openDeposits = (c: Context) =>
  (c.data.record.deposits ?? []).filter((row) => Number(row.unapplied) > 0)
export const postedInvoices = (c: Context) => c.data.record.invoices.filter((row) => row.state === 'posted')

export const canApplyDeposit = (c: Context) =>
  locallyOwned(c) &&
  c.data.permissions.applyDeposit === true &&
  openDeposits(c).length > 0 &&
  postedInvoices(c).length > 0

export const depositsCard = (c: Context) => (
  <Surface
    title={t(c, 'modal.deposits')}
    actions={
      canDeposit(c) || canApplyDeposit(c) ? (
        <ActionGroup
          actions={[
            canDeposit(c) && dialog(c, 'deposit', 'collectDeposit'),
            canApplyDeposit(c) && dialog(c, 'applyDeposit', 'applyDeposit'),
          ]}
        />
      ) : undefined
    }
    body={
      <DataTable
        rows={c.data.record.deposits ?? []}
        id={(row) => String(row.id)}
        label={t(c, 'modal.deposits')}
        responsive="scroll"
        emptyTitle={t(c, 'deposit.empty')}
        emptyMessage={t(c, 'deposit.emptyHint')}
        columns={[
          { key: 'name', label: t(c, 'field.receipt'), cell: (row) => linked(String(row.name), row.href) },
          {
            key: 'date',
            label: t(c, 'field.depositDate'),
            cell: (row) => String(row.dateLabel ?? row.date ?? ''),
          },
          {
            key: 'journal',
            label: t(c, 'field.depositJournal'),
            cell: (row) => String(row.journalName ?? ''),
          },
          {
            key: 'amount',
            label: t(c, 'field.amountTotal'),
            align: 'end',
            kind: 'currency',
            cell: (row) => String(row.amountLabel ?? row.amount),
          },
          {
            key: 'unapplied',
            label: t(c, 'field.unapplied'),
            align: 'end',
            kind: 'currency',
            cell: (row) => String(row.unappliedLabel ?? row.unapplied),
          },
        ]}
      />
    }
  />
)
