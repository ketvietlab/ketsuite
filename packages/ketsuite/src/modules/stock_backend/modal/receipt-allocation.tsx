import { Button, DataTable, FAIFO_GRID_NO_CHANGES, Notice, Stack, Surface } from 'faifo-design'
import type { FaifoGridIslandConfig } from 'faifo-design'
import { recordIsland } from '../../../ui/client/record-runtime.tsx'
import type { RecordContext } from '../../../ui/client/record-runtime.tsx'
import { RecordFieldForm } from '../../../ui/client/record-form.tsx'
import { ketGridLocale } from '../../../ui/ket-grid-locale.ts'

type Row = Record<string, unknown>
/** K61: what `stock.getReceiptAllocation` answers for a receipt. */
export type ReceiptAllocation = {
  open: boolean
  brings: Array<{ productId: string; productName: string; productCode: string; quantity: string }>
  candidates: Array<{
    pickingId: string
    name: string
    kind: string
    origins: string[]
    productId: string
    productName: string
    productCode: string
    demand: string
    reserved: string
    elsewhere: string
    allowance: string
    allocated: string | null
  }>
  given: Array<{
    pickingId: string
    name: string
    productName: string
    productCode: string
    quantity: string
    delivered: string | null
  }>
}
type Data = {
  record: Row & { moves: Row[] }
  permissions: Record<string, boolean>
  allocation?: ReceiptAllocation | null
}
type Context = RecordContext<Data>
const t = (c: Context, key: string) => c.t(`stock_backend.${key}`)
const lang = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi')

export const ALLOCATION_GRID_FORM = 'stock-receipt-allocation-form'
const rowId = (pickingId: string, productId: string) => `${pickingId}|${productId}`
const product = (row: { productName: string; productCode: string }) =>
  row.productCode ? `${row.productName} · ${row.productCode}` : row.productName

/** The grid's rows: one per operation and product, its allocation the only cell a person types. */
export function allocationGridConfig(c: Context, allocation: ReceiptAllocation): FaifoGridIslandConfig {
  const editable = c.data.permissions.allocateReceipt === true
  return {
    label: t(c, 'allocation.title'),
    ...ketGridLocale(lang()),
    columns: [
      {
        key: 'operation',
        label: t(c, 'allocation.operation'),
        type: 'text',
        editable: false,
        width: 200,
        grow: 1,
      },
      // A sales channel's package reads by the order number its moves carry.
      { key: 'origin', label: t(c, 'allocation.origin'), type: 'text', editable: false, width: 180, grow: 1 },
      { key: 'product', label: t(c, 'field.product'), type: 'text', editable: false, width: 200, grow: 1 },
      { key: 'lacks', label: t(c, 'allocation.lacks'), type: 'number', editable: false, width: 96 },
      { key: 'allowance', label: t(c, 'allocation.allowance'), type: 'number', editable: false, width: 104 },
      {
        key: 'quantity',
        label: t(c, 'allocation.quantity'),
        type: 'number',
        editable,
        min: 0,
        maxField: 'allowance',
        width: 112,
      },
    ],
    rows: allocation.candidates.map((row) => ({
      id: rowId(row.pickingId, row.productId),
      operation: row.name,
      origin: row.origins.join(', '),
      product: product(row),
      lacks: Math.max(0, Number(row.demand) - Number(row.reserved)),
      allowance: Number(row.allowance),
      quantity: row.allocated == null ? null : Number(row.allocated),
    })),
    newRows: [],
    removable: false,
    readOnly: c.busy || !editable,
    visibleRows: 8,
    ...(editable
      ? {
          name: 'allocations',
          form: ALLOCATION_GRID_FORM,
          carry: c.draft('allocations', FAIFO_GRID_NO_CHANGES),
        }
      : {}),
  }
}

/** What a malformed post sends: not a list, so the server refuses it under the grid (`allocationInvalid`). */
const MALFORMED: Row = { malformed: true }

/**
 * Reads the grid's posted changes against the candidates as `allocateReceipt` entries: every candidate,
 * its changed quantity or the one already saved. Removing or adding rows is refused here; the server
 * checks every quantity and operation again.
 */
export function postedAllocations(
  allocation: ReceiptAllocation | null | undefined,
  raw: string,
): Row[] | Row {
  if (!allocation) return MALFORMED
  const quantities = new Map(
    allocation.candidates.map((row) => [rowId(row.pickingId, row.productId), row.allocated ?? '']),
  )
  if (raw) {
    try {
      const changes = JSON.parse(raw) as Row
      if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return MALFORMED
      for (const key of ['added', 'removed'])
        if (Array.isArray(changes[key]) && (changes[key] as unknown[]).length) return MALFORMED
      for (const change of (Array.isArray(changes.updated) ? changes.updated : []) as Row[]) {
        const id = String(change?.id ?? '')
        const values = change?.values as Row | undefined
        if (!quantities.has(id) || !values || typeof values !== 'object') return MALFORMED
        if (Object.hasOwn(values, 'quantity'))
          quantities.set(id, values.quantity == null ? '' : String(values.quantity))
      }
    } catch {
      return MALFORMED
    }
  }
  return allocation.candidates.map((row) => ({
    pickingId: row.pickingId,
    productId: row.productId,
    quantity: quantities.get(rowId(row.pickingId, row.productId)) ?? '',
  }))
}

/**
 * K61: the receipt's Allocation box. Open, it lists the operations waiting for what it brings and takes
 * the quantities in a grid saved at once; done, it lists what it held for each operation.
 */
export const allocationSurface = (c: Context) => {
  const allocation = c.data.allocation
  if (!allocation) return null
  if (!allocation.open) {
    if (!allocation.given.length) return null
    return (
      <Surface
        title={t(c, 'allocation.title')}
        body={
          <DataTable
            rows={allocation.given}
            id={(row) => `${row.pickingId}|${row.productName}`}
            responsive="scroll"
            columns={[
              { key: 'operation', label: t(c, 'allocation.operation'), cell: (row) => row.name },
              { key: 'product', label: t(c, 'field.product'), cell: (row) => product(row) },
              {
                key: 'quantity',
                label: t(c, 'allocation.quantity'),
                kind: 'number',
                cell: (row) => row.quantity,
              },
              {
                key: 'delivered',
                label: t(c, 'allocation.delivered'),
                kind: 'number',
                cell: (row) => row.delivered ?? '—',
              },
            ]}
          />
        }
      />
    )
  }
  const error = c.fieldError('allocations')
  const grid = recordIsland('backend.ket-grid', {
    id: `stock-receipt-allocation-${c.id}`,
    config: allocationGridConfig(c, allocation),
  })
  const empty = !allocation.candidates.length
  const body = empty ? (
    <Notice title={t(c, 'allocation.none')} message={t(c, 'allocation.noneHint')} />
  ) : c.data.permissions.allocateReceipt === true ? (
    <RecordFieldForm
      kind={c.kind}
      id={ALLOCATION_GRID_FORM}
      command="allocate"
      fields={[]}
      body={
        <Stack
          items={[
            error ? <Notice tone="danger" title={c.t('recordModal.errorTitle')} message={error} /> : null,
            grid,
          ]}
        />
      }
      actions={[<Button type="submit" label={t(c, 'allocation.save')} variant="primary" disabled={c.busy} />]}
    />
  ) : (
    grid
  )
  return (
    <Surface
      title={t(c, 'allocation.title')}
      body={
        <Stack
          items={[<Notice title={t(c, 'allocation.hintTitle')} message={t(c, 'allocation.hint')} />, body]}
        />
      }
    />
  )
}
