import { createHash } from 'node:crypto'
import { defineFn, type Row } from '@ketvietlab/ketjs'
import { postMoveById } from '../../account/posting.ts'
import { minorText } from '../../account/money.ts'
import { InventoryRefused } from '../inventory-validation.ts'
import { ours } from '../scope.ts'
import { isStorable, mutateQuant, trackingOf } from '../stock-ledger.ts'
import {
  accountingSettingOf,
  moneyMinor,
  OWNED,
  scaleFor,
  share,
  units,
  unitsText,
  VALUATION_EFFECTS,
} from '../valuation.ts'

const reject = (message: string): never => {
  throw new InventoryRefused({ ok: false, errors: [{ field: 'batchId', message }] })
}
type Position = {
  productId: string
  locationId: string
  lotId: string | null
  quantity: string
  value: string
}

export const openingInventoryFunctions = {
  postOpeningInventory: defineFn({
    input: { batchId: 'id', positions: 'json', expectedRevision: 'int' },
    output: { ok: 'bool', moveId: 'id?', errors: 'json?' },
    effects: [
      ...new Set([
        ...VALUATION_EFFECTS,
        'read:stock.OpeningInventory',
        'write:stock.OpeningInventory',
        'read:stock.Move',
        'read:stock.Lot',
        'write:stock.Quant',
        'write:product.Template',
        'read:account.OpeningBatch',
        'write:account.OpeningBatch',
      ]),
    ],
    idempotent: true,
    agent: true,
    handler: async function postOpeningInventoryHandler(ctx, args) {
      try {
        if (!ctx.manifest.models['account.OpeningBatch']) reject('Accounting opening balances are required')
        const scale = await scaleFor(ctx)
        if (!Array.isArray(args.positions) || !args.positions.length) reject('Opening stock needs positions')
        const positions: Position[] = []
        const seen = new Set<string>()
        for (const input of args.positions as Row[]) {
          if (!input || typeof input !== 'object') reject('Invalid opening position')
          const productId = String(input.productId ?? '')
          const locationId = String(input.locationId ?? '')
          const lotId = input.lotId ? String(input.lotId) : null
          const key = JSON.stringify([productId, locationId, lotId])
          if (!productId || !locationId || seen.has(key)) reject('Opening positions must be unique')
          seen.add(key)
          if (
            !/^\d+(\.\d{1,6})?$/.test(String(input.quantity)) ||
            units(input.quantity) <= 0n ||
            units(input.quantity) > BigInt(Number.MAX_SAFE_INTEGER)
          )
            reject('Opening quantity must be positive, in the product unit, with at most six decimals')
          if (typeof input.value !== 'string' || !/^\d+(\.\d+)?$/.test(input.value))
            reject('Opening value must be nonnegative decimal text')
          let value: bigint
          try {
            value = moneyMinor(input.value, scale)
          } catch {
            reject('Invalid opening money precision')
          }
          positions.push({
            productId,
            locationId,
            lotId,
            quantity: unitsText(units(input.quantity)),
            value: minorText(value!, scale),
          })
        }
        positions.sort((a, b) => {
          const left = JSON.stringify(a)
          const right = JSON.stringify(b)
          return left < right ? -1 : left > right ? 1 : 0
        })
        const checksum = createHash('sha256')
          .update(JSON.stringify({ batchId: args.batchId, positions }))
          .digest('hex')
        return await ctx.tx(async (tx) => {
          // One company-wide claim serializes competing opening batches, including different ids.
          // A failure below rolls this claim back with the stock and accounting writes.
          const id = `opening-inventory:${String(tx.scope.company)}`
          const held = (await ours(tx, 'stock.OpeningInventory', { id }))[0]
          if (held) {
            if (held.batchId !== args.batchId || held.checksum !== checksum)
              reject('Opening stock already belongs to different data')
            return { ok: true, moveId: held.accountMoveId }
          }
          const batch = (await tx.db.select('account.OpeningBatch', { id: args.batchId }))[0]
          if (batch?.state !== 'validated') reject('Use a validated, unposted opening batch')
          if (Number(batch!.revision) !== Number(args.expectedRevision))
            reject('Opening batch changed; review and retry')
          const claim = await tx.db.insertIfAbsent('stock.OpeningInventory', {
            id,
            batchId: args.batchId,
            checksum,
            accountMoveId: batch!.moveId,
          })
          if (!('dryRun' in claim) && !claim.inserted) reject('Opening stock changed; retry')
          const claimed = await tx.db.compareAndSet(
            'account.OpeningBatch',
            { id: args.batchId },
            { revision: batch!.revision, state: 'validated' },
            { revision: Number(batch!.revision) + 1 },
          )
          if (!('dryRun' in claimed) && !claimed.matched) reject('Opening batch changed; retry')
          const setting = await accountingSettingOf(tx)
          if (!setting?.valuationAccountId) reject('Configure the inventory account before opening stock')
          if (
            (await ours(tx, 'stock.ProductValuation')).length ||
            (await ours(tx, 'stock.Move', { state: 'done' })).length ||
            (await ours(tx, 'stock.Quant')).some(
              (row) => units(row.quantity) !== 0n || units(row.reservedQuantity) !== 0n,
            )
          )
            reject(
              'Stock already has quantities or valuation history; reconcile the existing opening instead',
            )
          const posted = new Set(
            (await tx.db.select('account.Move', { state: 'posted' })).map((row) => String(row.id)),
          )
          const accountLines = await tx.db.select('account.MoveLine', {
            accountId: setting!.valuationAccountId,
          })
          if (
            accountLines.some(
              (row) =>
                posted.has(String(row.moveId)) &&
                (moneyMinor(row.debit, scale) !== 0n || moneyMinor(row.credit, scale) !== 0n),
            )
          )
            reject('The inventory account already has posted balances; do not import it twice')
          const move = (await tx.db.select('account.Move', { id: batch!.moveId }))[0]
          if (move?.state !== 'draft' || move.sourceModule)
            reject('The opening entry must remain an unowned draft')
          const openingLines = accountLines.filter((row) => row.moveId === batch!.moveId)
          if (!openingLines.length || openingLines.some((row) => moneyMinor(row.credit, scale) !== 0n))
            reject('The batch must debit the inventory account')
          const total = positions.reduce((sum, row) => sum + moneyMinor(row.value, scale), 0n)
          if (openingLines.reduce((sum, row) => sum + moneyMinor(row.debit, scale), 0n) !== total)
            reject('Stock value must equal the batch inventory debit')
          const totals = new Map<string, { quantity: bigint; value: bigint }>()
          const serials = new Set<string>()
          for (const [at, row] of positions.entries()) {
            if (!(await isStorable(tx, row.productId))) reject('Opening product must be storable')
            const location = (await ours(tx, 'stock.Location', { id: row.locationId }))[0]
            if (!location || !OWNED.includes(String(location.usage)))
              reject('Opening location must be owned by this company')
            const tracking = await trackingOf(tx, row.productId)
            if (tracking !== 'none' && !row.lotId) reject('Tracked opening stock needs a lot or serial')
            if (row.lotId) {
              const lot = (await ours(tx, 'stock.Lot', { id: row.lotId }))[0]
              if (!lot || lot.productId !== row.productId)
                reject('Opening lot must belong to the product and company')
            }
            if (tracking === 'serial') {
              if (units(row.quantity) !== 1_000_000n || serials.has(row.lotId!))
                reject('A serial can be opened once with quantity one')
              serials.add(row.lotId!)
            }
            const quant = await mutateQuant(tx, {
              productId: row.productId,
              locationId: row.locationId,
              lotId: row.lotId,
              quantity: Number(row.quantity),
              reserved: 0,
            })
            await tx.db.update(
              'stock.Quant',
              { id: quant.id },
              { inDate: `${String(batch!.accountingDate)}T00:00:00.000Z` },
            )
            const quantity = units(row.quantity)
            const value = moneyMinor(row.value, scale)
            const prior = totals.get(row.productId) ?? { quantity: 0n, value: 0n }
            totals.set(row.productId, { quantity: prior.quantity + quantity, value: prior.value + value })
            await tx.db.insert('stock.ValuationLayer', {
              id: `${id}:${at}`,
              productId: row.productId,
              pickingId: null,
              moveId: null,
              moveLineId: null,
              kind: 'opening',
              quantity: row.quantity,
              value: row.value,
              unitCost: minorText(share(value, 1_000_000n, quantity), scale),
              accountMoveId: batch!.moveId,
              date: `${String(batch!.accountingDate)}T00:00:00.000Z`,
            })
          }
          for (const [productId, total] of totals) {
            await tx.db.insert('stock.ProductValuation', {
              id: `${String(tx.scope.company)}:${productId}`,
              productId,
              quantity: unitsText(total.quantity),
              value: minorText(total.value, scale),
              revision: 0,
            })
            const standardPrice = minorText(share(total.value, 1_000_000n, total.quantity), scale)
            const cost = (await ours(tx, 'product.Cost', { productId }))[0]
            if (cost) await tx.db.update('product.Cost', { id: cost.id }, { standardPrice })
            else
              await tx.db.insert('product.Cost', {
                id: `${String(tx.scope.company)}:${productId}`,
                productId,
                standardPrice,
              })
          }
          // The existing balanced batch supplies every counterpart; no additional 156/411 entry.
          await tx.db.update('account.Move', { id: batch!.moveId }, { sourceModule: 'stock' })
          const result = await postMoveById(tx, batch!.moveId, undefined, { inTransaction: true })
          if (result.ok !== true) throw new InventoryRefused(result)
          await tx.db.update(
            'account.OpeningBatch',
            { id: args.batchId },
            { state: 'posted', postedAt: new Date().toISOString() },
          )
          return { ok: true, moveId: batch!.moveId }
        })
      } catch (error) {
        if (error instanceof InventoryRefused) return error.result
        throw error
      }
    },
  }),
}
