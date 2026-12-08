import { createHash, randomUUID } from 'node:crypto'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { csvRows, spreadsheetRows, priceImportColumns } from './import-file.ts'
import { lockSupplierTemplate, supplierRowsKey, SupplierRefused } from './product-supplier-policy.ts'
import { saveSupplierInfo } from './save-supplier-info.ts'
import { importCatalogue } from '../product/import/catalogue.ts'
import { holdsFunction } from '../product/functions/shared.ts'

export type ImportIssue = {
  row: number
  column: string
  field: string
  code: string
  params: { row: number; column: string }
}
export const issue = (row: number, column: string, reason: string): ImportIssue => ({
  row,
  column,
  field: 'data',
  code: `purchase.import.${reason}`,
  params: { row, column },
})
export class ImportRefused extends Error {
  readonly issues: ImportIssue[]
  constructor(issues: ImportIssue[]) {
    super('Supplier import refused')
    this.issues = issues
  }
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const key = (value: unknown) =>
  String(value ?? '')
    .trim()
    .toUpperCase()
const day = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value
const decimal = (value: string) => /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value))

export function importRows(args: Row): string[][] {
  try {
    let rows: string[][]
    if (args.fileName) {
      if (
        typeof args.data !== 'string' ||
        args.data.length > 128000 ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(args.data)
      )
        throw new Error('file')
      rows = spreadsheetRows(Buffer.from(args.data, 'base64'), String(args.fileName))
    } else {
      if (typeof args.data !== 'string' || !args.data.trim()) throw new Error('empty')
      rows = csvRows(args.data, {
        maxBytes: 64 * 1024,
        delimiter: args.data.split(/\r?\n/)[0]!.includes('\t') ? '\t' : ',',
      })
    }
    if (rows.length < 2 || rows[0]!.join(',') !== priceImportColumns.join(',')) throw new Error('header')
    if (rows.slice(1).some((row) => row.length !== 9)) throw new Error('columns')
    return rows.slice(1)
  } catch {
    throw new ImportRefused([issue(1, 'data', 'format')])
  }
}

export async function supplierImportPlan(ctx: Ctx, args: Row) {
  if (!ctx.scope.company || !(await holdsFunction(ctx, 'purchase.saveSupplierInfo')))
    throw new ImportRefused([issue(1, 'data', 'permission')])
  const cells = importRows(args)
  const [partners, products, templates, prices] = await Promise.all([
    importCatalogue(ctx, 'partner.Partner'),
    importCatalogue(ctx, 'product.Product'),
    importCatalogue(ctx, 'product.Template'),
    importCatalogue(ctx, 'purchase.SupplierInfo'),
  ])
  const errors: ImportIssue[] = []
  const changes: { row: number; values: Row; created: boolean }[] = []
  const seen = new Set<string>(),
    counts = new Map<string, number>()
  for (const price of prices)
    counts.set(String(price.productTemplateId), (counts.get(String(price.productTemplateId)) ?? 0) + 1)
  for (const [index, values] of cells.entries()) {
    const row = index + 2,
      [vendor, product, minQty, price, lead, validFrom, validTo, vendorCode, id] = values as [
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
        string,
      ]
    const fail = (column: string, reason: string) => errors.push(issue(row, column, reason))
    if (values.some((value) => /^[=+@-]/.test(value))) fail('data', 'formula')
    const vendors = partners.filter(
      (item) => key(item.ref) === key(vendor) && key(vendor) && item.active !== false,
    )
    const variants = products.filter(
      (item) => key(item.defaultCode) === key(product) && key(product) && item.active !== false,
    )
    if (vendors.length !== 1) fail('vendor', 'code')
    if (variants.length !== 1) fail('product', 'code')
    const variant = variants[0],
      template = templates.find((item) => item.id === variant?.templateId)
    if (!template || template.active === false || template.purchaseOk !== true || template.type === 'combo')
      fail('product', 'product')
    if (!decimal(minQty || '0')) fail('minQty', 'value')
    if (!decimal(price)) fail('price', 'value')
    if (!/^\d+$/.test(lead || '0') || Number(lead) > 365) fail('lead', 'value')
    if ([...vendorCode].length > 40) fail('vendorCode', 'value')
    if (validFrom && !day(validFrom)) fail('validFrom', 'date')
    if (validTo && (!day(validTo) || (validFrom && validTo < validFrom))) fail('validTo', 'date')
    const existing = id ? prices.find((item) => item.id === id) : undefined
    if (
      id &&
      (!existing ||
        existing.partnerId !== vendors[0]?.id ||
        existing.productTemplateId !== template?.id ||
        (existing.productId && existing.productId !== variant?.id))
    )
      fail('id', 'ownership')
    if (id && seen.has(id)) fail('id', 'duplicate')
    if (id) seen.add(id)
    if (!id && template) {
      const count = (counts.get(String(template.id)) ?? 0) + 1
      counts.set(String(template.id), count)
      if (count > 20) fail('product', 'limit')
    }
    if (template && variant && vendors[0])
      changes.push({
        row,
        created: !id,
        values: {
          id: id || randomUUID(),
          partnerId: vendors[0].id,
          productTemplateId: template.id,
          productId: existing ? existing.productId : variant.id,
          productUomId: existing?.productUomId ?? template.uomId,
          productName: existing?.productName ?? null,
          productCode: vendorCode || null,
          minQty: minQty || '0',
          price,
          delay: Number(lead || '0'),
          discount: existing?.discount ?? '0',
          sequence: existing?.sequence ?? 1,
          dateStart: validFrom ? `${validFrom}T00:00:00.000Z` : null,
          dateEnd: validTo ? `${validTo}T00:00:00.000Z` : null,
        },
      })
  }
  const templateIds = [...new Set(changes.map((change) => String(change.values.productTemplateId)))].sort()
  const revision = hash([
    cells,
    supplierRowsKey([...prices].sort((a, b) => String(a.id).localeCompare(String(b.id)))),
    templateIds.map((id) => {
      const t = templates.find((t) => t.id === id)!
      return [id, t.revisionId ?? null]
    }),
  ])
  return { cells, errors, changes, templateIds, revision, digest: hash(cells) }
}

export async function importSupplierPrices(ctx: Ctx, args: Row) {
  try {
    return await ctx.tx(async (tx) => {
      if (!tx.scope.company || !(await holdsFunction(tx, 'purchase.saveSupplierInfo')))
        throw new ImportRefused([issue(1, 'data', 'permission')])
      const cells = importRows(args),
        digest = hash(cells),
        receiptId = hash([tx.scope.company, digest, args.expectedRevision])
      const sequenceId = `supplier-import:${tx.scope.company}`
      await tx.db.insertIfAbsent('purchase.SupplierImportSequence', { id: sequenceId, revision: 'initial' })
      const sequence = (await tx.db.select('purchase.SupplierImportSequence', { id: sequenceId }))[0]!
      const lock = await tx.db.compareAndSet(
        'purchase.SupplierImportSequence',
        { id: sequenceId },
        { revision: sequence.revision },
        { revision: randomUUID() },
      )
      if (!('dryRun' in lock) && !lock.matched) throw new ImportRefused([issue(1, 'data', 'conflict')])
      const previous = (
        await tx.db.select('purchase.SupplierImport', { id: receiptId, companyId: tx.scope.company })
      )[0]
      if (previous)
        return {
          ok: true,
          id: previous.id,
          rowCount: previous.rowCount,
          createdCount: previous.createdCount,
          updatedCount: previous.updatedCount,
          replay: true,
        }
      let plan = await supplierImportPlan(tx, args)
      if (plan.errors.length) throw new ImportRefused(plan.errors)
      for (const id of plan.templateIds) await lockSupplierTemplate(tx, id)
      plan = await supplierImportPlan(tx, args)
      if (plan.errors.length) throw new ImportRefused(plan.errors)
      if (plan.revision !== args.expectedRevision) throw new ImportRefused([issue(1, 'data', 'conflict')])
      for (const change of plan.changes) {
        try {
          const result = await saveSupplierInfo(tx, change.values)
          if (!result.ok) throw new ImportRefused([issue(change.row, 'data', 'writer')])
        } catch (error) {
          if (error instanceof SupplierRefused) throw new ImportRefused([issue(change.row, 'data', 'writer')])
          throw error
        }
      }
      const saved = {
        id: receiptId,
        digest,
        data: JSON.stringify(plan.cells),
        actor: tx.actor ?? null,
        occurredAt: new Date().toISOString(),
        rowCount: plan.changes.length,
        createdCount: plan.changes.filter((c) => c.created).length,
        updatedCount: plan.changes.filter((c) => !c.created).length,
      }
      await tx.db.insert('purchase.SupplierImport', saved)
      return {
        ok: true,
        id: saved.id,
        rowCount: saved.rowCount,
        createdCount: saved.createdCount,
        updatedCount: saved.updatedCount,
        replay: false,
      }
    })
  } catch (error) {
    if (error instanceof ImportRefused) return { ok: false, errors: error.issues }
    if (error instanceof SupplierRefused) return { ok: false, errors: [issue(1, 'data', 'conflict')] }
    throw error
  }
}
