import { addDecimals } from '../account/money.ts'
import type { Route, ServeContext, Row } from '@ketvietlab/ketjs'
import type { FaifoGridIslandColumn } from 'faifo-design'
import { editGridControl } from '../backend/edit-grid.ts'
import { ketGridLocale } from '../../ui/ket-grid-locale.ts'

export function documentRows(move: Row): Row[] {
  const lines = (move.lines as Row[]) ?? []
  return lines
    .filter((line) => move.moveType === 'entry' || String(line.id).startsWith(`${move.id}:base`))
    .map((line) => ({
      ...line,
      description: line.name,
      accountId: line.accountId,
      lineAmount: addDecimals(line.debit ?? '0', line.credit ?? '0'),
    }))
}

/** Replay only edits to rows in this server snapshot; the domain claims its revision before writing. */
export function documentGridRows(value: string | undefined, rows: Row[]): Row[] | null {
  try {
    const posted = JSON.parse(value ?? '')
    if (
      !posted ||
      !Array.isArray(posted.added) ||
      !Array.isArray(posted.updated) ||
      !Array.isArray(posted.removed)
    )
      return null
    const byId = new Map(rows.map((row) => [String(row.id), { ...row }]))
    for (const edit of posted.updated) {
      if (!byId.has(edit.id) || !edit.values || typeof edit.values !== 'object') return null
      const values = { ...edit.values }
      // A deliberate tax-picker change replaces the selection; unrelated edits
      // retain the complete server snapshot, including compound taxes.
      if (Object.hasOwn(values, 'taxId') && values.taxId !== byId.get(edit.id)?.taxId)
        values.taxIds = values.taxId ? [values.taxId] : []
      byId.set(edit.id, { ...byId.get(edit.id), ...values, id: edit.id })
    }
    for (const id of posted.removed) {
      if (!byId.has(id)) return null
      byId.delete(id)
    }
    for (const added of posted.added) {
      if (!added.id || byId.has(added.id) || !added.values || typeof added.values !== 'object') return null
      byId.set(added.id, { ...added.values, id: added.id })
    }
    if (posted.order !== null && posted.order !== undefined) {
      if (
        !Array.isArray(posted.order) ||
        new Set(posted.order).size !== byId.size ||
        posted.order.length !== byId.size ||
        posted.order.some((id: string) => !byId.has(id))
      )
        return null
      return posted.order.map((id: string) => byId.get(id)!)
    }
    return [...byId.values()]
  } catch {
    return null
  }
}

export async function documentGridControl(
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  move: Row,
  accounts: { value: string; label: string }[],
  taxes: Row[],
  carry?: string,
) {
  const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
  const _ = ctx.translate(lang)
  const col = (key: string, label: string, width = 100): FaifoGridIslandColumn => ({
    key,
    label: _(label),
    type: 'text',
    editable: true,
    width,
  })
  const account: FaifoGridIslandColumn = {
    ...col('accountId', 'account_backend.field.accountId', 140),
    type: 'combobox',
    options: accounts,
    required: true,
  }
  const columns: FaifoGridIslandColumn[] =
    move.moveType === 'entry'
      ? [
          account,
          col('description', 'account_backend.field.name', 180),
          {
            ...col('partnerId', 'account_backend.field.partnerId', 150),
            type: 'combobox',
            search: { listFunction: 'partner.listPartners', labelField: 'name' },
          },
          col('debit', 'account_backend.field.debit', 120),
          col('credit', 'account_backend.field.credit', 120),
        ]
      : [
          {
            ...col('productId', 'account_backend.document.product', 150),
            type: 'combobox',
            search: { listFunction: 'product.listVariants', labelField: 'name' },
            resets: ['productUomId'],
          },
          col('description', 'account_backend.field.name', 170),
          {
            ...col('productUomId', 'account_backend.document.unit', 80),
            type: 'combobox',
            search: { listFunction: 'uom.listUnits', labelField: 'name' },
          },
          col('quantity', 'account_backend.document.quantity', 75),
          col('priceUnit', 'account_backend.document.price', 110),
          col('discount', 'account_backend.document.discount', 65),
          {
            ...col('taxId', 'account_backend.document.tax', 95),
            type: 'select',
            options: [
              { value: '', label: '—' },
              ...taxes.map((t) => ({ value: String(t.id), label: String(t.name) })),
            ],
          },
          account,
          { ...col('lineAmount', 'account_backend.document.savedAmount', 115), editable: false },
        ]
  return editGridControl(ctx, url, req, 'document-lines', {
    name: 'lines',
    label: _('account_backend.lines.title'),
    ...ketGridLocale(lang),
    rows: documentRows(move),
    columns,
    carry: carry ?? null,
    removable: true,
    reorderable: true,
    newRow: {
      description: '',
      accountId: '',
      quantity: '1',
      priceUnit: '0',
      discount: '0',
      debit: '0',
      credit: '0',
    },
  })
}
