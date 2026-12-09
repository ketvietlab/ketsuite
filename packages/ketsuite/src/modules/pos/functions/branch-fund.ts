import { and, defineFn, deleteFrom, eq, type Ctx, type Row } from '@ketvietlab/ketjs'
import { collectionCommand, refuseCollection } from '../../sale/collection/ledger.ts'
import { fundOf } from '../../sale/collection/collections.ts'
import { COLLECTION_EFFECTS } from '../../sale/collection/collections-functions.ts'

export async function bindBranchFundHandler(ctx: Ctx, args: Row) {
  return collectionCommand(ctx, async (tx) => {
    const fund = await fundOf(tx, args.fundId)
    const config = (await tx.db.select('pos.Config', { id: args.configId, companyId: tx.scope.company }))[0]
    if (!config) refuseCollection('configId', 'missing')
    if (config!.branchFundId === fund.id) return { ok: true, id: config!.id, duplicate: true }
    if (
      (await tx.db.select('pos.Session', { configId: config!.id })).some(
        (row) => !['closed', 'cancelled'].includes(String(row.state)),
      )
    )
      refuseCollection('configId', 'settled')
    const methods = new Map((await tx.db.select('pos.PaymentMethod')).map((row) => [row.id, row]))
    for (const link of await tx.db.select('pos.ConfigPaymentMethod', { configId: config!.id })) {
      if (!methods.get(link.paymentMethodId)?.isCash) continue
      const table = tx.table('pos.ConfigPaymentMethod')
      await tx.db.del(
        deleteFrom(table).where(and(eq(table.id, link.id), eq(table.companyId, tx.scope.company))),
      )
    }
    const paymentMethodId = `branch-fund:${String(fund.id)}`
    await tx.db.insertIfAbsent('pos.PaymentMethod', {
      id: paymentMethodId,
      name: fund.name,
      journalId: fund.journalId,
      settlementKind: 'liquidity',
      isCash: true,
      active: true,
    })
    await tx.db.insertIfAbsent('pos.ConfigPaymentMethod', {
      id: `${String(config!.id)}:${paymentMethodId}`,
      configId: config!.id,
      paymentMethodId,
    })
    await tx.db.update(
      'pos.Config',
      { id: config!.id },
      { branchFundId: fund.id, maximumDifference: fund.differenceLimit },
    )
    return { ok: true, id: config!.id }
  })
}
export const branchFundFunctions = {
  bindBranchFund: defineFn({
    input: { configId: 'id', fundId: 'id' },
    idempotent: true,
    effects: [
      ...COLLECTION_EFFECTS,
      'read:pos.Config',
      'write:pos.Config',
      'read:pos.Session',
      'read:pos.PaymentMethod',
      'write:pos.PaymentMethod',
      'read:pos.ConfigPaymentMethod',
      'write:pos.ConfigPaymentMethod',
    ],
    handler: bindBranchFundHandler,
  }),
}
