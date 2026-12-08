import { Button, FAIFO_GRID_NO_CHANGES, Notice, Stack } from 'faifo-design'
import type { FaifoGridIslandConfig } from 'faifo-design'
import { recordIsland } from '../../../ui/client/record-runtime.tsx'
import type { RecordContext } from '../../../ui/client/record-runtime.tsx'
import { RecordDialogTrigger, RecordFieldForm } from '../../../ui/client/record-form.tsx'
import { ketGridLocale } from '../../../ui/ket-grid-locale.ts'
import { formatNumber } from '../../../ui/number-format.ts'
import { heldLineValues } from './transfer-grid-draft.ts'
import { linesInGrid } from './transfer-grid.tsx'
import { moveLines, rowLine } from './transfer-products-draft.ts'
import { doneLabelKey } from '../scheduled.ts'

type Row = Record<string, unknown>
type Data = {
  record: Row & { moves: Row[] }
  /** The operation's kind, which names what its lines did. */
  kind?: string | null
  permissions: Record<string, boolean>
  valuation?: { drafts: Array<{ moveLineId: string; unitCost: string | null }> } | null
  choices: Record<string, Row[]>
}
type Context = RecordContext<Data>
const t = (c: Context, key: string) => c.t(`stock_backend.${key}`)
const lang = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi')
/** The unit tree a unit belongs to: units of one tree convert into each other. */
const rootOf = (unit: Row | undefined) =>
  String(unit?.parentPath ?? '')
    .split('/')
    .filter(Boolean)[0] ?? ''

/** The transfer's products and what was picked of each are one grid, saved at once. */
export const PRODUCTS_GRID_FORM = 'stock-transfer-products-form'

/** Whether this reader adds products to the transfer: an open transfer and both functions. */
export const movesInGrid = (c: Context) =>
  !c.creating &&
  !['done', 'cancel'].includes(String(c.data.record.state)) &&
  c.data.permissions.addMoves === true &&
  c.data.permissions.addMove === true

/** A sales delivery's products are the order's and a return's the delivery's (K21): no product is added. */
const movesLocked = (c: Context) => c.data.record.bound === true
/** Whether this reader adds products to the transfer in the grid. */
const addsProducts = (c: Context) => movesInGrid(c) && !movesLocked(c)

/** Whether the transfer's products are a grid this reader edits: new products, or what was picked. */
export const productsInGrid = (c: Context) => linesInGrid(c) || addsProducts(c)

/** The command the grid's Save sends: picked lines (and new products after them), or only new products. */
export const productsCommand = (c: Context) => (linesInGrid(c) ? 'products' : 'addProducts')

/** Whether some product was picked from several lines, which the picking detail edits. */
export const pickedInDetail = (c: Context) => c.data.record.moves.some((move) => moveLines(move).length > 1)

/** What a move's lines hold, summed: the quantity its row shows. */
export const pickedQuantity = (move: Row) =>
  moveLines(move).reduce((sum, line) => sum + Number(line.quantity ?? 0), 0)

/** The lots a move's lines name, with what each holds: a product picked from several lots. */
export const pickedLots = (c: Context, move: Row) =>
  moveLines(move)
    .map((line) => {
      const lot =
        line.receiptLotNumber ||
        c.data.choices.lots?.find((row) => row.id === line.lotId)?.name ||
        line.receiptLotName ||
        ''
      return lot ? `${String(lot)} · ${formatNumber(lang(), Number(line.quantity ?? 0), 6)}` : ''
    })
    .filter(Boolean)
    .join(', ')

export function productsGridConfig(c: Context): FaifoGridIslandConfig {
  const moves = c.data.record.moves
  const allowed = c.data.permissions
  const products = c.data.choices.products ?? []
  const units = c.data.choices.units ?? []
  const lots = c.data.choices.lots ?? []
  const unitById = new Map(units.map((unit) => [String(unit.id), unit]))
  const lines = linesInGrid(c)
  const receipts = moves.some((move) => move.receiptLotInput === true)
  const plain = moves.some((move) => move.receiptLotInput !== true)
  // K24: a manager prices a receipt's lines before it completes.
  const priced =
    Boolean(c.data.valuation) &&
    allowed.setReceiptUnitCost === true &&
    moves.some((move) => move.valuedReceipt === true)
  // Which cells a row takes follows its move: a lot-tracked receipt names its lot, other lines pick one.
  // A product picked from several lines is read here and edited in the picking detail.
  const flags = (move: Row) => {
    const receipt = move.receiptLotInput === true
    const line = rowLine(move)
    const lineLocked =
      !lines || line === undefined || allowed[receipt ? 'prepareReceiptLot' : 'saveMoveLine'] !== true
    return {
      lineLocked,
      lotLocked: lineLocked || receipt,
      receiptLocked: lineLocked || !receipt,
      costLocked: !priced || move.valuedReceipt !== true || !line || line === undefined,
    }
  }
  // Saved moves keep their product even when it is no longer offered for new lines.
  const productOptions = new Map<string, string>(
    moves.map((move) => [String(move.productId), String(move.name)]),
  )
  for (const product of products) productOptions.set(String(product.id), String(product.name))
  const lotsOf = (productId: string) =>
    lots.filter((lot) => String(lot.productId) === productId).map((lot) => String(lot.id))
  return {
    label: t(c, 'modal.products'),
    ...ketGridLocale(lang()),
    columns: [
      {
        key: 'productId',
        label: t(c, 'field.product'),
        type: 'select',
        editable: true,
        required: true,
        // A saved product line stays as it is; a new one takes the product's own unit.
        lockedBy: 'saved',
        options: [...productOptions].map(([value, label]) => ({ value, label })),
        sets: Object.fromEntries(
          products.map((product) => [String(product.id), { productUomId: product.uomId ?? null }]),
        ),
        resets: ['lotId'],
        width: 240,
        grow: 1,
      },
      {
        key: 'productUomId',
        label: t(c, 'field.uom'),
        type: 'select',
        editable: true,
        required: true,
        lockedBy: 'saved',
        options: units.map((unit) => ({ value: String(unit.id), label: String(unit.name) })),
        // A product takes the units its own unit converts into.
        optionsBy: {
          field: 'productId',
          values: Object.fromEntries(
            products.map((product) => {
              const root = rootOf(unitById.get(String(product.uomId)))
              return [
                String(product.id),
                units.filter((unit) => root && rootOf(unit) === root).map((unit) => String(unit.id)),
              ]
            }),
          ),
        },
        width: 120,
      },
      {
        key: 'productUomQty',
        label: t(c, 'modal.demand'),
        type: 'number',
        editable: true,
        required: true,
        lockedBy: 'saved',
        min: 0,
        width: 104,
      },
      // What was picked of the product, against its demand: a delivery may ship more than ordered.
      {
        key: 'quantity',
        label: t(c, doneLabelKey(c.data.kind ?? c.data.record.pickingTypeCode)),
        type: 'number',
        editable: true,
        lockedBy: 'lineLocked',
        min: 0,
        width: 104,
      },
      ...(plain
        ? [
            {
              key: 'lotId',
              label: t(c, 'field.lot'),
              type: 'select' as const,
              editable: true,
              lockedBy: 'lotLocked',
              options: lots.map((lot) => ({ value: String(lot.id), label: String(lot.name) })),
              optionsBy: {
                field: 'productId',
                values: Object.fromEntries([...productOptions.keys()].map((id) => [id, lotsOf(id)])),
              },
              width: 160,
            },
          ]
        : []),
      ...(receipts
        ? [
            {
              key: 'name',
              label: t(c, 'modal.receiptLotName'),
              type: 'text' as const,
              editable: true,
              lockedBy: 'receiptLocked',
              placeholder: t(c, 'modal.receiptAutomatic'),
              width: 160,
            },
            {
              key: 'expirationDate',
              label: t(c, 'modal.receiptExpiry'),
              type: 'date' as const,
              editable: true,
              lockedBy: 'receiptLocked',
              placeholder: t(c, 'modal.receiptDefaultExpiry'),
              width: 140,
            },
          ]
        : []),
      // A product picked from several lots names them here; the picking detail edits each.
      ...(pickedInDetail(c)
        ? [
            {
              key: 'lots',
              label: t(c, 'modal.pickedLots'),
              type: 'text' as const,
              editable: false,
              width: 200,
            },
          ]
        : []),
      {
        key: 'picked',
        label: t(c, 'modal.pickedColumn'),
        type: 'checkbox',
        editable: true,
        lockedBy: 'lineLocked',
        width: 88,
      },
      ...(priced
        ? [
            {
              key: 'unitCost',
              label: t(c, 'modal.unitCost'),
              type: 'number' as const,
              editable: true,
              lockedBy: 'costLocked',
              min: 0,
              placeholder: t(c, 'modal.averageCost'),
              hint: t(c, 'modal.unitCostHint'),
              width: 140,
            },
          ]
        : []),
      { key: 'state', label: t(c, 'transfer.list.col.state'), type: 'text', editable: false, width: 128 },
    ],
    rows: moves.map((move) => {
      const line = rowLine(move)
      const held = line ? heldLineValues(line) : null
      const draft = line ? c.data.valuation?.drafts.find((row) => row.moveLineId === line.id) : undefined
      return {
        id: String(move.id),
        productId: String(move.productId),
        productUomId: move.productUomId == null ? null : String(move.productUomId),
        productUomQty:
          move.productUomQty == null || move.productUomQty === '' ? null : Number(move.productUomQty),
        quantity: line === null ? null : line ? held!.quantity : pickedQuantity(move),
        lotId: held?.lotId ?? null,
        name: held?.name ?? '',
        expirationDate: held?.expirationDate ?? null,
        lots: line === undefined ? pickedLots(c, move) : '',
        // Picked when every line it holds is.
        picked: moveLines(move).length > 0 && moveLines(move).every((row) => row.picked === true),
        ...(priced ? { unitCost: draft?.unitCost == null ? null : Number(draft.unitCost) } : {}),
        state: t(c, `state.${String(move.state)}`),
        saved: true,
        ...flags(move),
      }
    }),
    newRows: addsProducts(c)
      ? [
          {
            label: t(c, 'modal.addProduct'),
            // What a new product picked is entered once the product is saved.
            row: {
              productId: null,
              productUomId: null,
              productUomQty: 1,
              quantity: null,
              lotId: null,
              name: '',
              expirationDate: null,
              lots: '',
              picked: false,
              state: '',
              saved: false,
              lineLocked: true,
              lotLocked: true,
              receiptLocked: true,
              costLocked: true,
            },
          },
        ]
      : [],
    removable: false,
    readOnly: c.busy || !productsInGrid(c),
    visibleRows: 8,
    name: 'products',
    form: PRODUCTS_GRID_FORM,
    carry: c.draft('products', FAIFO_GRID_NO_CHANGES),
  }
}

/** The transfer's products: one grid for what it moves and what was picked of each. */
export const TransferProductsGrid = ({ context: c }: { context: Context }) => {
  const grid = recordIsland('backend.ket-grid', {
    id: `stock-transfer-products-${c.id}`,
    config: productsGridConfig(c),
  })
  if (!productsInGrid(c)) return grid
  const error = c.fieldError('products')
  return (
    <RecordFieldForm
      kind={c.kind}
      id={PRODUCTS_GRID_FORM}
      command={productsCommand(c)}
      fields={[]}
      body={
        <Stack
          items={[
            error ? <Notice tone="danger" title={c.t('recordModal.errorTitle')} message={error} /> : null,
            // K30: a receipt line only names its lot; lots and stock are written when the receipt completes.
            c.data.record.moves.some((move) => move.receiptLotInput === true) ? (
              <Notice title={t(c, 'modal.receiptPending')} message={t(c, 'modal.receiptHint')} />
            ) : null,
            grid,
          ]}
        />
      }
      actions={[
        // A product picked from several lots, or a second lot, is entered line by line.
        ...(linesInGrid(c)
          ? [
              <RecordDialogTrigger dialog="picking">
                <Button label={t(c, 'modal.pickingDetail')} variant="secondary" disabled={c.busy} />
              </RecordDialogTrigger>,
            ]
          : []),
        <Button type="submit" label={t(c, 'modal.saveProducts')} variant="primary" disabled={c.busy} />,
      ]}
    />
  )
}
