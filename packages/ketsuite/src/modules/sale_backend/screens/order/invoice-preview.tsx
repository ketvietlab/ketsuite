import { Button, EmptyState, FAIFO_GRID_NO_CHANGES, Notice, Stack } from 'faifo-design'
import { recordIsland, type RecordDefinition } from '../../../../ui/client/record-runtime.tsx'
import { RecordCloseTrigger, RecordFieldForm } from '../../../../ui/client/record-form.tsx'
import { ketGridLocale } from '../../../../ui/ket-grid-locale.ts'
import { canInvoice } from './records.tsx'
import { field, t } from './shared.tsx'
import type { SaleOrderModalData } from './types.ts'

const formId = 'sale-create-invoice-form'

export const invoiceDialog: NonNullable<RecordDefinition<SaleOrderModalData>['dialogs']>[string] = {
  title: (c) => t(c, 'action.createInvoice'),
  size: 'large',
  view: (c) => {
    if (!canInvoice(c)) return null
    const label = (key: string) => t(c, `invoicePreview.${key}`)
    const lines = c.data.record.lines.filter((line) => Number(line.qtyToInvoice) > 0)
    if (!lines.some((line) => line.lineKind !== 'discount' && line.lineKind !== 'reward'))
      return <EmptyState title={label('empty')} message={label('emptyHint')} />
    const hasExtra = (line: (typeof lines)[number]) =>
      line.invoicePolicy === 'delivery' && Number(line.qtyOverToInvoice) > 0
    const error = c.fieldError('quantities') ?? c.fieldError('accounting')
    return (
      <Stack
        items={[
          error ? <Notice tone="danger" title={c.t('recordModal.errorTitle')} message={error} /> : null,
          <Notice
            tone="info"
            title={label('accountingTitle')}
            message={label('accountingHint')}
            announcement="off"
          />,
          lines.some(hasExtra) ? (
            <Notice tone="warning" title={label('extraTitle')} message={label('extraHint')} />
          ) : null,
          recordIsland('backend.ket-grid', {
            id: 'sale-invoice-quantities',
            config: {
              label: label('title'),
              ...ketGridLocale(c.data.lang),
              name: 'quantities',
              form: formId,
              carry: c.draft('quantities', FAIFO_GRID_NO_CHANGES),
              readOnly: c.busy,
              visibleRows: 4,
              newRows: [],
              removable: false,
              columns: [
                { key: 'product', label: t(c, 'field.product'), width: 260, grow: 1 },
                { key: 'ordered', label: label('ordered'), type: 'number', width: 90 },
                { key: 'billed', label: label('billed'), type: 'number', width: 90 },
                {
                  key: 'quantity',
                  label: label('quantity'),
                  type: 'number',
                  width: 120,
                  editable: true,
                  required: true,
                  min: 0,
                  maxField: 'open',
                },
                { key: 'open', label: label('open'), type: 'number', width: 90 },
              ],
              rows: lines.map((line) => ({
                id: String(line.id),
                product: hasExtra(line)
                  ? `${line.name} · ${t(c, 'invoicePreview.extra', { quantity: line.qtyOverToInvoice, ordered: line.productUomQty })}`
                  : String(line.name),
                ordered: String(line.productUomQty ?? '0'),
                billed: String(line.qtyInvoiced ?? '0'),
                quantity: String(line.qtyToInvoice),
                open: String(line.qtyToInvoice),
              })),
            },
          }),
          <RecordFieldForm
            id={formId}
            kind={c.kind}
            command="bill"
            hidden={{ action: 'invoice' }}
            fields={[field(c, 'invoiceDate', 'invoiceDate', { type: 'date' })]}
            actions={[
              <RecordCloseTrigger>
                <Button type="button" label={t(c, 'action.cancel')} />
              </RecordCloseTrigger>,
              <Button
                type="submit"
                variant="primary"
                label={t(c, 'action.createInvoice')}
                disabled={c.busy}
              />,
            ]}
          />,
        ]}
      />
    )
  },
}
