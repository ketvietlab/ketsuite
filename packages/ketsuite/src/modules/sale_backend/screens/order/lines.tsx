// The lines card: the FaifoGrid that saves at once while the order is open, and a read-only
// table otherwise, with the card's commands (discount, templates, catalogue, variants, buyer,
// prices, optional sections).

import { ActionGroup, Button, DataTable, LinkButton, Menu, Surface } from 'faifo-design'
import { RecordActionForm, RecordDialogTrigger } from '../../../../ui/client/record-form.tsx'
import { discountAction } from './discount-dialog.tsx'
import { SaleLineGrid, canUseSaleLineGrid, postedLineGrid } from './line-grid.tsx'
import { templateActions } from './template-dialogs.tsx'
import { canEdit, canPlan, t } from './shared.tsx'
import type { Context } from './shared.tsx'
import { catalogueHref } from './urls.ts'
import type { Row } from './types.ts'

/** What the catalogue and the variant matrix save before they leave: the grid and the delivery plan. */
export const catalogueDraftInput = (c: Context) => {
  const draft = c.recordDraft ?? c.draft
  const grid = new FormData()
  grid.set('lines', draft('lines', JSON.stringify({ added: [], updated: [], removed: [], order: null })))
  const shippingPolicy = draft('shippingPolicy', String(c.data.record.shippingPolicy ?? 'direct'))
  const day = String(c.data.record.commitmentDay ?? c.data.record.commitmentDate ?? '').slice(0, 10)
  const commitmentDate = draft('commitmentDate', day)
  return {
    id: c.id,
    expectedRevision: Number(c.data.record.revision),
    ...(canUseSaleLineGrid(c) ? { changes: postedLineGrid(grid) } : {}),
    ...(shippingPolicy !== (c.data.record.shippingPolicy ?? 'direct') ? { shippingPolicy } : {}),
    ...(commitmentDate !== day ? { commitmentDate: commitmentDate || null } : {}),
  }
}

const catalogueAction = (c: Context) =>
  !c.data.permissions.getCatalogue || c.creating ? null : c.data.permissions.saveCatalogueDraft &&
    canPlan(c) ? (
    <RecordActionForm kind={c.kind} command="catalogue">
      <Button type="submit" label={t(c, 'catalogue.title')} disabled={c.busy} />
    </RecordActionForm>
  ) : (
    <LinkButton label={t(c, 'catalogue.title')} href={catalogueHref(c.id)} />
  )

const matrixMenu = (c: Context) =>
  !c.creating &&
  c.data.permissions.saveCatalogueDraft &&
  c.data.permissions.setVariantMatrix &&
  c.data.permissions.getVariantMatrix &&
  canPlan(c) &&
  c.data.matrices?.length ? (
    <RecordActionForm kind={c.kind} command="openVariantMatrix">
      <Menu
        id={'sale-matrices-' + c.id}
        label={t(c, 'matrix.title')}
        items={c.data.matrices.map((row) => ({
          id: String(row.id),
          label: String(row.name),
          name: 'templateId',
          value: String(row.id),
          disabled: c.busy,
        }))}
      />
    </RecordActionForm>
  ) : null

const dialogButton = (c: Context, dialog: string, label: string) => (
  <RecordDialogTrigger dialog={dialog}>
    <Button label={label} disabled={c.busy || c.recordChanged} />
  </RecordDialogTrigger>
)

/** The lines card's commands: discount, templates, catalogue, variant quantities, optional sections. */
const lineActions = (c: Context) => (
  <ActionGroup
    actions={[
      discountAction(c),
      ...templateActions(c),
      catalogueAction(c),
      matrixMenu(c),
      // Change who buys or how the invoice is issued; the products' taxes follow (TT99 C22/C23).
      canEdit(c) && !c.creating && c.data.permissions.setOrderBuyer && c.data.record.state !== 'sale'
        ? dialogButton(c, 'buyer', t(c, 'buyer.action'))
        : null,
      // Price the quotation again by its pricelist, or by another one (D14).
      canEdit(c) && !c.creating && c.data.permissions.updatePrices
        ? dialogButton(c, 'prices', t(c, 'prices.action'))
        : null,
      canEdit(c) &&
      c.data.permissions.setOptionalSections &&
      c.data.record.lines.some((line) => line.displayType === 'section')
        ? dialogButton(c, 'optionalSections', t(c, 'grid.optionalSections'))
        : null,
    ]}
  />
)

const taxNames = (row: Row) =>
  ((row.taxEvidence as { taxes?: Row[] } | null | undefined)?.taxes ?? [])
    .map((tax) => String(tax.name))
    .join(', ')

/** Without the grid the lines are read: a document's lines are edited only in its FaifoGrid. */
const readOnlyLines = (c: Context) => (
  <DataTable
    rows={c.data.record.lines}
    id={(row) => String(row.id)}
    label={t(c, 'modal.lines')}
    emptyTitle={t(c, 'lines.empty')}
    emptyMessage=""
    responsive="scroll"
    gutter="compact"
    columns={[
      {
        key: 'productCode',
        label: t(c, 'field.product'),
        kind: 'identifier',
        width: 'narrow',
        cell: (row) => String(row.productCode || (row.productId ? '—' : '')),
      },
      {
        key: 'name',
        label: t(c, 'grid.description'),
        cell: (row) =>
          `${String(row.name)}${row.displayType === 'section' && row.optionalSection ? ` · ${t(c, 'grid.optional')}` : ''}`,
      },
      {
        key: 'productUomName',
        label: t(c, 'field.uom'),
        cell: (row) => String(row.productUomName ?? row.productUomId ?? ''),
      },
      {
        key: 'productUomQty',
        label: t(c, 'field.quantity'),
        align: 'end',
        kind: 'number',
        cell: (row) => (row.displayType ? '' : String(row.productUomQty)),
      },
      {
        key: 'qtyDelivered',
        label: t(c, 'field.delivered'),
        align: 'end',
        kind: 'number',
        cell: (row) => (row.displayType ? '' : String(row.qtyDelivered)),
      },
      {
        key: 'qtyInvoiced',
        label: t(c, 'field.invoiced'),
        align: 'end',
        kind: 'number',
        cell: (row) => (row.displayType ? '' : String(row.qtyInvoiced ?? '0')),
      },
      {
        key: 'priceUnit',
        label: t(c, 'field.priceUnit'),
        align: 'end',
        kind: 'currency',
        cell: (row) => (row.displayType ? '' : String(row.priceUnitLabel ?? row.priceUnit)),
      },
      {
        key: 'discount',
        label: t(c, 'field.discount'),
        align: 'end',
        kind: 'number',
        cell: (row) => (row.displayType ? '' : `${String(row.discount ?? '0')} %`),
      },
      {
        key: 'tax',
        label: t(c, 'field.tax'),
        cell: (row) => (row.displayType ? '' : taxNames(row) || '—'),
      },
      {
        key: 'subtotal',
        label: t(c, 'field.subtotal'),
        align: 'end',
        kind: 'currency',
        cell: (row) => (row.displayType ? '' : String(row.priceSubtotalLabel ?? row.priceSubtotal ?? '0')),
      },
    ]}
  />
)

export const linesCard = (c: Context) => (
  <Surface
    title={t(c, 'modal.lines')}
    actions={lineActions(c)}
    body={canUseSaleLineGrid(c) ? <SaleLineGrid context={c} /> : readOnlyLines(c)}
  />
)
