import { eq, from, type Ctx, type FnSpec, type Row } from '@ketvietlab/ketjs'
import {
  AccountingCommandRefused as InvoiceCommandRefused,
  joinAccountingTransaction,
} from '../../account/transaction-stages.ts'
import { reachedModules, type WrappedModule } from '../../account/module-reach.ts'
import { addDecimals, compareDecimals, multiplyDecimals } from '../../account/money.ts'
import { saleUnitRatio } from '../line/unit-ratio.ts'
import { invalid, refreshStatus, SaleRefused } from '../functions/shared.ts'
import { settleOrderCollections } from '../collection/invoices.ts'
import { collectionCommand } from '../collection/ledger.ts'
import { company, ours, oursIn } from '../shared/scope.ts'
import { COLLECTION_EFFECTS } from '../collection/collections-functions.ts'
import { applyDepositsOnPosting, depositsFunctions } from './deposits-functions.ts'

/**
 * What a line has invoiced on invoices still in force (D10): a cancelled invoice and a reversed one no longer
 * count, a refund takes its quantity back.
 */
export async function liveInvoicedQuantity(ctx: Ctx, line: Row) {
  let quantity = '0'
  for (const item of await ctx.db.select('account.MoveLine', { saleLineId: line.id })) {
    if (item.productId !== line.productId) continue
    const move = (await ctx.db.select('account.Move', { id: item.moveId }))[0]
    if (!move || move.state === 'cancel' || move.reversedById) continue
    const ratio =
      item.productUomId && line.productUomId
        ? await saleUnitRatio(ctx, item.productUomId, line.productUomId)
        : !item.productUomId && !line.productUomId
          ? 1
          : null
    if (ratio == null) throw new SaleRefused(invalid('productUomQty', 'sale.error.gridHistory'))
    quantity = addDecimals(
      quantity,
      multiplyDecimals(item.quantity, String(move.moveType === 'out_refund' ? -ratio : ratio)),
    )
  }
  return quantity
}

/** Source invoice references protect reductions before the cached quantity has synced. */
export async function invoicedQuantity(ctx: Ctx, line: Row) {
  const quantity = await liveInvoicedQuantity(ctx, line)
  return compareDecimals(quantity, line.qtyInvoiced ?? '0') > 0 ? quantity : String(line.qtyInvoiced ?? '0')
}

/** Each line of the orders counts again what it has invoiced, and the orders' invoice status follows. */
export async function syncInvoicedQuantities(ctx: Ctx, orderIds: Iterable<string>) {
  for (const orderId of new Set(orderIds)) {
    for (const line of await ctx.db.select('sale.OrderLine', { orderId })) {
      if (line.displayType || line.comboBasePrice != null) continue
      const quantity = await liveInvoicedQuantity(ctx, line)
      if (compareDecimals(quantity, line.qtyInvoiced ?? '0') !== 0)
        await ctx.db.update('sale.OrderLine', { id: line.id }, { qtyInvoiced: quantity })
    }
    await refreshStatus(ctx, orderId)
  }
}

/** The sales orders whose lines an invoice was made for. */
async function ordersInvoicedBy(ctx: Ctx, moveId: unknown): Promise<string[]> {
  const orders = new Set<string>()
  for (const item of await ctx.db.select('account.MoveLine', { moveId })) {
    if (!item.saleLineId) continue
    const line = (await ctx.db.select('sale.OrderLine', { id: item.saleLineId }))[0]
    if (line?.orderId) orders.add(String(line.orderId))
  }
  return [...orders]
}

/** Bank undo changes the allocated invoice lines, not just the bank move.
 * Keep reversed partials in this lookup so the same scope survives the undo stage.
 */
async function affectedOrders(ctx: Ctx, id: unknown, operation: string): Promise<string[]> {
  if (operation !== 'undoBankReconciliation') return ordersInvoicedBy(ctx, id)
  const reconciliation = (await ours(ctx, 'account.BankReconciliation', { id }))[0]
  if (!reconciliation) return []
  const allocations: Row[] = Array.isArray(reconciliation.allocations)
    ? reconciliation.allocations.filter((row): row is Row => row != null && typeof row === 'object')
    : []
  const partials = await oursIn(
    ctx,
    'account.PartialReconcile',
    'id',
    allocations.map((_, index) => `${String(id)}:partial:${index + 1}`),
  )
  const lineIds = [
    ...allocations.map((row) => row.moveLineId),
    ...partials.flatMap((row) => [row.debitMoveId, row.creditMoveId]),
  ]
  const lines = await oursIn(ctx, 'account.MoveLine', 'id', lineIds)
  const moveIds = new Set([reconciliation.moveId, ...lines.map((line) => line.moveId)].filter(Boolean))
  const orders = new Set<string>()
  for (const moveId of moveIds) for (const orderId of await ordersInvoicedBy(ctx, moveId)) orders.add(orderId)
  return [...orders]
}

const SYNC_EFFECTS = [
  'read:account.Move',
  'read:account.MoveLine',
  'read:sale.Order',
  'write:sale.Order',
  'read:sale.OrderLine',
  'write:sale.OrderLine',
  'read:product.Product',
  'read:product.Template',
  'read:uom.Unit',
]

/** An unlocked attempt must roll back before retrying behind the collection gate. */
class CollectionScopeChanged extends Error {}

async function hasBranchFund(ctx: Ctx): Promise<boolean> {
  const fund = ctx.table('sale.BranchFund')
  return (
    (
      await ctx.db.all(
        from(fund)
          .where(eq(fund.companyId, company(ctx)))
          .limit(1),
      )
    ).length > 0
  )
}

/** Existing entries have immutable ownership. A missing entry must be checked
 * again under the gate: a concurrent collection writer may still be creating it.
 */
async function independentCorrection(ctx: Ctx, args: Row, operation: string): Promise<boolean> {
  if (!['cancelMove', 'reverseMove', 'undoBankReconciliation'].includes(operation)) return true
  const moveId =
    operation === 'undoBankReconciliation'
      ? (await ours(ctx, 'account.BankReconciliation', { id: args.id }))[0]?.moveId
      : args.id
  if (!moveId) return false
  const move = (await ours(ctx, 'account.Move', { id: moveId }))[0]
  if (!move) return false
  // Ownership survives reversal. Native carrier COD also has an indexed link.
  if (move.collectionOwned || (await ours(ctx, 'stock.Shipment', { codEntryId: moveId })).length)
    throw new InvoiceCommandRefused({
      ok: false,
      errors: [{ field: 'id', messageKey: 'sale.collection.error.useWorkflow' }],
    })
  return true
}

/** Join these accounting lifecycles to one transaction. They can run several
 * stages; none may commit before Sales settlement succeeds. Only invoices linked
 * to Sales in a company with branch collections need the collection gate.
 * This is deliberately local to these composed handlers, not adapter-level nesting.
 */
export function withSaleInvoices(spec: FnSpec, operation = ''): FnSpec {
  return {
    ...spec,
    effects: [
      ...new Set([
        ...(spec.effects ?? []),
        ...SYNC_EFFECTS,
        ...COLLECTION_EFFECTS,
        ...(operation === 'postMove' ? (depositsFunctions.applyDeposit?.effects ?? []) : []),
      ]),
    ],
    handler: async (ctx, args) => {
      try {
        const ownershipKnown = await independentCorrection(ctx, args as Row, operation)
        const needsLock =
          !ownershipKnown ||
          ((await affectedOrders(ctx, (args as Row).id, operation)).length > 0 && (await hasBranchFund(ctx)))
        const run = (locked: boolean) => {
          const body = async (tx: Ctx) => {
            if (!ownershipKnown) await independentCorrection(tx, args as Row, operation)
            return joinAccountingTransaction(tx, async (joined) => {
              // Recheck bank allocations before the residual read/write stage. A
              // link or fund committed after preflight must not run undo unlocked.
              const beforeOrders =
                operation === 'undoBankReconciliation'
                  ? await affectedOrders(joined, (args as Row).id, operation)
                  : []
              if (!locked && beforeOrders.length && (await hasBranchFund(joined)))
                throw new CollectionScopeChanged()
              const result = await spec.handler(joined, args)
              if ((result as Row | null)?.ok !== true) return result
              const orderIds = [
                ...new Set([...beforeOrders, ...(await affectedOrders(joined, (args as Row).id, operation))]),
              ]
              // Recheck after accounting writes: configuration or invoice links may have
              // changed since preflight. Never settle without the gate, or acquire it
              // after accounting locks (the opposite order to collection writers).
              const settle = orderIds.length > 0 && (await hasBranchFund(joined))
              if (settle && !locked) throw new CollectionScopeChanged()
              await syncInvoicedQuantities(joined, orderIds)
              if (operation === 'postMove')
                for (const id of orderIds) await applyDepositsOnPosting(joined, id, (args as Row).id)
              if (settle) for (const id of orderIds) await settleOrderCollections(joined, id)
              return result
            })
          }
          return locked ? collectionCommand(ctx, body) : ctx.tx(body)
        }
        try {
          return await run(needsLock)
        } catch (error) {
          if (!(error instanceof CollectionScopeChanged)) throw error
          return await run(true)
        }
      } catch (error) {
        if (error instanceof InvoiceCommandRefused) return error.result
        throw error
      }
    },
  }
}

/**
 * The module with the named functions cancelling or reversing invoices through withSaleInvoices.
 * Sales reaches modules the wrapped module does not depend on, so they become optional to it.
 */
export function moduleWithSaleInvoices<M extends WrappedModule>(module: M, names: string[]): M {
  const functions = { ...module.functions }
  for (const name of names) {
    const spec = functions[name]
    if (!spec) throw new Error(`moduleWithSaleInvoices: no function ${name}`)
    functions[name] = withSaleInvoices(spec, name)
  }
  return {
    ...module,
    functions,
    optional: reachedModules(
      module,
      names.map((name) => functions[name]!),
    ),
  }
}
