import type { Ctx, Row } from '@ketvietlab/ketjs'
import { ours } from '../shared/scope.ts'
import { claimRevision, invalid, SaleRefused } from '../functions/shared.ts'
import { applyQuotationGrid, DEFAULT_TAX } from '../line/quotation-grid.ts'

/**
 * Who a quotation sells to, changed before it is sold (TT99 C22/C23): the customer and whether
 * the invoice goes in the organisation's name. Lines whose tax is the product's take it again for
 * the new buyer through the lines grid, at the price they had; a tax a person chose stays. A
 * quotation that delivered or invoiced anything keeps its buyer. One transaction: a refused
 * retax leaves the buyer as it was.
 */
export async function setOrderBuyer(ctx: Ctx, args: Row) {
  try {
    return await ctx.tx(async (tx) => {
      const order = (await ours(tx, 'sale.Order', { id: args.id }))[0]
      if (
        !order ||
        !['draft', 'sent'].includes(String(order.state)) ||
        order.locked ||
        (order.orderAuthority != null && order.orderAuthority !== 'local')
      )
        return invalid('id', 'sale.error.buyerLocked')
      if (Number(order.revision) !== Number(args.expectedRevision))
        return invalid('expectedRevision', 'sale.error.orderChanged')
      const partnerId =
        args.partnerId == null || args.partnerId === '' ? order.partnerId : String(args.partnerId)
      if (!(await tx.db.select('partner.Partner', { id: partnerId }))[0])
        return invalid('partnerId', 'sale.error.buyerCustomer')
      const choice =
        args.invoiceToOrganisation === undefined
          ? (order.invoiceToOrganisation ?? null)
          : args.invoiceToOrganisation === null
            ? null
            : args.invoiceToOrganisation === true
      if (partnerId === order.partnerId && choice === (order.invoiceToOrganisation ?? null))
        return { ok: true, id: order.id, revision: Number(order.revision), duplicate: true }
      const lines = await ours(tx, 'sale.OrderLine', { orderId: order.id })
      for (const line of lines)
        if (
          (await tx.db.select('stock.Move', { saleLineId: line.id })).length ||
          (await tx.db.select('account.MoveLine', { saleLineId: line.id })).length
        )
          return invalid('id', 'sale.error.buyerHistory')
      const changed = await tx.db.compareAndSet(
        'sale.Order',
        { id: order.id },
        { revision: order.revision ?? null },
        { partnerId, invoiceToOrganisation: choice },
      )
      if (!('dryRun' in changed) && !changed.matched)
        throw new SaleRefused(invalid('expectedRevision', 'sale.error.orderChanged'))
      const automatic = lines.filter(
        (line) => line.taxAutomatic === true && line.productId && !line.displayType,
      )
      if (!automatic.length) {
        if (!(await claimRevision(tx, order, order.revision)))
          throw new SaleRefused(invalid('expectedRevision', 'sale.error.orderChanged'))
        return { ok: true, id: order.id, revision: Number(order.revision) + 1 }
      }
      const retaxed = await applyQuotationGrid(
        tx,
        {
          id: order.id,
          expectedRevision: order.revision,
          changes: {
            added: [],
            updated: automatic.map((line) => ({ id: line.id, values: { taxId: DEFAULT_TAX } })),
            removed: [],
            order: null,
          },
        },
        true,
      )
      if (retaxed.ok !== true) throw new SaleRefused(retaxed as Row)
      return retaxed
    })
  } catch (error) {
    if (error instanceof SaleRefused) return error.result
    throw error
  }
}
