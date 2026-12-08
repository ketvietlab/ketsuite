import {
  AppSwitcherHelp,
  Button,
  DataTable,
  FAIFO_GRID_NO_CHANGES,
  Notice,
  RecordActions,
  Stack,
  Text,
  type FaifoGridIslandConfig,
} from 'faifo-design'
import {
  createRecordModal,
  recordIsland,
  type RecordDefinition,
  type RecordContext,
} from '../../../ui/client/record-runtime.tsx'
import { RecordCloseTrigger, RecordFieldForm } from '../../../ui/client/record-form.tsx'
import { ketGridLocale } from '../../../ui/ket-grid-locale.ts'
import { VendorBillHelp } from '../../account_backend/screens/vendor-bill-help.tsx'
import { USER_RECORD_LABELS } from '../../user/modal-labels.ts'
import type { BillMatch } from '../../purchase/bill-matching.ts'
type Row = Record<string, unknown>
type Data = { record: Row & { lines: Row[] }; match: BillMatch; lang: 'vi' | 'en' }
type Context = RecordContext<Data>
const words = {
  vi: {
    title: 'Sửa dòng hoá đơn NCC',
    hint: 'Nhập đơn giá trước chiết khấu và tỷ lệ chiết khấu trên hoá đơn. Xem trước để kiểm tra thuế, tổng tiền và đối chiếu; chưa ghi sổ.',
    name: 'Dòng hàng',
    quantity: 'Số lượng',
    priceUnit: 'Đơn giá',
    discount: 'Chiết khấu',
    preview: 'Xem trước đối chiếu',
    save: 'Lưu dòng',
    close: 'Đóng',
    result: 'Đối chiếu',
    over: 'Vượt số lượng',
    off: 'Lệch giá',
    ok: 'Khớp',
    total: 'Tổng',
    tax: 'Thuế',
    draft: 'Kết quả dưới đây theo bản nháp đã lưu. Bấm Xem trước để kiểm tra số vừa sửa.',
  },
  en: {
    title: 'Edit vendor bill lines',
    hint: 'Enter the unit price before discount and the discount rate on the supplier invoice. Preview taxes, totals and matching before saving; this does not post the bill.',
    name: 'Line',
    quantity: 'Quantity',
    priceUnit: 'Unit price',
    discount: 'Discount',
    preview: 'Preview matching',
    save: 'Save lines',
    close: 'Close',
    result: 'Matching',
    over: 'Over quantity',
    off: 'Price mismatch',
    ok: 'Matches',
    total: 'Total',
    tax: 'Tax',
    draft: 'Results below describe the saved draft. Preview to check your edited figures.',
  },
}
/** FaifoGrid changes are updates only: never allow adding, deleting or changing source/account fields. */
export function billGridChanges(raw: string): Row[] | null {
  try {
    const value = JSON.parse(raw || FAIFO_GRID_NO_CHANGES)
    if (
      !value ||
      typeof value !== 'object' ||
      !Array.isArray(value.updated) ||
      (value.added?.length ?? 0) ||
      (value.removed?.length ?? 0)
    )
      return null
    return value.updated.map((entry: { id: unknown; values: Row }) => ({
      id: entry.id,
      ...Object.fromEntries(
        Object.entries(entry.values).map(([key, v]) => [key, v == null ? '' : String(v)]),
      ),
    }))
  } catch {
    return null
  }
}
const formId = 'purchase-bill-grid-form'
export const billGridConfig = (c: Context): FaifoGridIslandConfig => {
  const w = words[c.data.lang]
  return {
    label: w.title,
    ...ketGridLocale(c.data.lang),
    currency: String(c.data.record.currency),
    columns: [
      { key: 'name', label: w.name, type: 'text', editable: false, width: 220, grow: 1 },
      {
        key: 'quantity',
        label: w.quantity,
        type: 'number',
        editable: true,
        required: true,
        min: 0,
        width: 110,
      },
      {
        key: 'priceUnit',
        label: w.priceUnit,
        type: 'money',
        editable: true,
        required: true,
        min: 0,
        width: 150,
      },
      {
        key: 'discount',
        label: w.discount,
        type: 'percent',
        editable: true,
        required: true,
        min: 0,
        max: 100,
        width: 110,
      },
    ],
    rows: c.data.record.lines
      .filter((line) => line.productId && line.purchaseLineId)
      .map((line) => ({
        id: String(line.id),
        name: String(line.name),
        quantity: String(line.quantity),
        priceUnit: String(line.priceUnit),
        discount: String(line.discount),
      })),
    newRows: [],
    removable: false,
    readOnly: c.busy,
    visibleRows: 6,
    name: 'changes',
    form: formId,
    carry: c.draft('changes', FAIFO_GRID_NO_CHANGES),
  }
}
const submitted = (form: FormData, c: Context) => ({
  id: c.id,
  expectedRevision: Number(c.data.record.revision ?? 0),
  changes: billGridChanges(String(form.get('changes') ?? '')),
})
export const billGridDefinition: RecordDefinition<Data> = {
  kind: 'purchase.billLines',
  size: 'large',
  cache: false,
  observeDrafts: ['changes'],
  context: {
    route: (id) => `/admin/purchase/bill-lines/${encodeURIComponent(id)}/context`,
    query: ['company', 'branch', 'lang'],
  },
  labels: () =>
    USER_RECORD_LABELS[
      typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi'
    ],
  title: (c) => words[c.data.lang].title,
  body: (c) => {
    const w = words[c.data.lang],
      outcome = c.outcome<{ changes: Row[]; match: BillMatch; amountTotal: string; amountTax: string }>(
        'preview',
      ),
      preview =
        JSON.stringify(outcome?.changes) ===
        JSON.stringify(billGridChanges(c.draft('changes', FAIFO_GRID_NO_CHANGES)))
          ? outcome
          : null,
      match = preview?.match ?? c.data.match
    return (
      <>
        <VendorBillHelp lang={c.data.lang} id="purchase-bill-grid-help" />
        <RecordFieldForm
          kind={c.kind}
          id={formId}
          command="save"
          fields={[]}
          body={
            <Stack
              items={[
                <Text>{w.hint}</Text>,
                c.fieldError('changes') ? (
                  <Notice tone="danger" title={c.fieldError('changes')!} message="" />
                ) : null,
                recordIsland('backend.ket-grid', { id: `bill-lines-${c.id}`, config: billGridConfig(c) }),
                preview ? null : <Text>{w.draft}</Text>,
                preview ? (
                  <Text>{`${w.total}: ${preview.amountTotal} ${c.data.record.currency} · ${w.tax}: ${preview.amountTax}`}</Text>
                ) : null,
                <DataTable
                  rows={match.lines}
                  id={(row) => row.id}
                  columns={[
                    { key: 'name', label: w.name, cell: (row) => row.name },
                    { key: 'quantity', label: w.quantity, cell: (row) => `${row.quantity} / ${row.allowed}` },
                    {
                      key: 'result',
                      label: w.result,
                      cell: (row) =>
                        [row.quantityIssue ? w.over : '', row.priceIssue ? w.off : '']
                          .filter(Boolean)
                          .join(' · ') || w.ok,
                    },
                  ]}
                />,
              ]}
            />
          }
        />
      </>
    )
  },
  actions: (c) => {
    const w = words[c.data.lang]
    return (
      <RecordActions
        actions={[
          <AppSwitcherHelp label={c.data.lang === 'en' ? 'Help' : 'Hướng dẫn'} />,
          <RecordCloseTrigger>
            <Button label={w.close} />
          </RecordCloseTrigger>,
          <Button
            form={formId}
            type="submit"
            name="__command"
            value="preview"
            label={w.preview}
            disabled={c.busy}
          />,
          <Button
            form={formId}
            type="submit"
            name="__command"
            value="save"
            label={w.save}
            variant="primary"
            disabled={c.busy}
          />,
        ]}
      />
    )
  },
  commands: {
    preview: { fn: 'purchase.previewBillLineGrid', preview: true, input: submitted },
    save: { fn: 'purchase.applyBillLineGrid', input: submitted, after: 'close' },
  },
}
export const billGridModal = createRecordModal(billGridDefinition)
