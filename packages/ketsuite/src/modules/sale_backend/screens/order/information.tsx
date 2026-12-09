// The "Thông tin đơn hàng" card: the order's terms as a three-column description list, and the
// quotation's create form that fills the same card while the order is new.

import { ActionGroup, Button, DescriptionList, Stack, Surface } from 'faifo-design'
import { RecordDialogTrigger, RecordFieldForm } from '../../../../ui/client/record-form.tsx'
import { templateField } from './template-dialogs.tsx'
import {
  customerField,
  deliveryFields,
  paymentTermField,
  relationField,
  salesFields,
  warehouseField,
} from './fields.tsx'
import { field, options, t } from './shared.tsx'
import type { Context } from './shared.tsx'
import { warningNotices } from './notices.tsx'
import type { Row } from './types.ts'

const LABELS: Record<string, string> = {
  partnerName: 'customer',
  buyerTax: 'buyerTaxKind',
  invoiceTo: 'invoiceTo',
  warehouseName: 'warehouse',
  pricelistName: 'pricelist',
  paymentTermName: 'paymentTerm',
  tagNames: 'tags',
  userName: 'salesperson',
  teamName: 'team',
}

const informationKeys = (c: Context): string[] => [
  'partnerName',
  ...(c.creating ? [] : ['invoiceTo']),
  ...((c.data.record.display as Row | undefined)?.buyerTax ? ['buyerTax'] : []),
  'clientOrderRef',
  'dateOrder',
  'validityDate',
  // The page names the delivery plan in its rail; the modal, which has none, here.
  ...(c.presentation === 'page' ? [] : ['commitmentDate', 'expectedDate', 'shippingPolicy']),
  'warehouseName',
  'pricelistName',
  'paymentTermName',
  ...(c.creating ? [] : ['userName', 'teamName', 'tagNames']),
  'amountUntaxed',
  'amountTax',
  'amountTotal',
  'invoiceStatus',
  'notes',
]

const facts = (c: Context) => (
  <DescriptionList
    columns={3}
    items={informationKeys(c)
      .map((key) => ({
        id: key,
        label: t(c, `field.${LABELS[key] ?? key}`),
        value: String((c.data.record.display as Row | undefined)?.[key] ?? c.data.record[key] ?? '—') || '—',
      }))
      .concat(
        c.data.permissions.getLineCosts && c.data.costSummary
          ? [{ id: 'orderMargin', label: t(c, 'grid.orderMargin'), value: c.data.costSummary.label }]
          : [],
      )}
  />
)

/** The header actions of a saved order's card: who sells it, and its tags. */
const informationActions = (c: Context) =>
  c.creating || !(c.data.permissions.setOrderSalesperson || c.data.permissions.setOrderTags) ? undefined : (
    <ActionGroup
      actions={[
        ...(c.data.permissions.setOrderSalesperson
          ? [
              <RecordDialogTrigger dialog="sales">
                <Button label={t(c, 'sales.action')} disabled={c.busy || c.recordChanged} />
              </RecordDialogTrigger>,
            ]
          : []),
        ...(c.data.permissions.setOrderTags
          ? [
              <RecordDialogTrigger dialog="tags">
                <Button label={t(c, 'tags.action')} disabled={c.busy || c.recordChanged} />
              </RecordDialogTrigger>,
            ]
          : []),
      ]}
    />
  )

export const informationCard = (c: Context) => (
  <Surface title={t(c, 'order.information.title')} actions={informationActions(c)} body={facts(c)} />
)

const withTemplate = (c: Context) => c.data.permissions.templateCreate && c.data.permissions.templateChoices

const createForm = (c: Context) => (
  <RecordFieldForm
    kind={c.kind}
    command={withTemplate(c) ? 'createWithTemplate' : 'create'}
    fields={[
      ...(withTemplate(c) ? [templateField(c, 'quotation', false)] : []),
      customerField(c),
      warehouseField(c),
      field(c, 'clientOrderRef', 'clientOrderRef'),
      {
        ...relationField(c, 'pricelistId', 'pricelist', {
          required: false,
          options: options(c, 'pricelists'),
          // The company's default pricelist comes chosen (D14); what the seller picks stays picked.
          value: c.draft('pricelistId', String(c.data.record.pricelistId ?? '')) || null,
        }),
        ...(c.data.record.pricelistId ? { help: t(c, 'pricelist.createHelp') } : {}),
      },
      paymentTermField(c),
      ...salesFields(c, true),
      field(c, 'dateOrder', 'dateOrder', { type: 'date' }),
      field(c, 'validityDate', 'validityDate', { type: 'date' }),
      ...deliveryFields(c),
      field(c, 'notes', 'notes', { type: 'textarea', span: 'full' }),
    ]}
    actions={[<Button type="submit" label={t(c, 'action.create')} variant="primary" disabled={c.busy} />]}
  />
)

/** A form never sits on the page's canvas: the quotation's terms are one titled card. */
export const createCard = (c: Context) => (
  <Stack
    items={[warningNotices(c), <Surface title={t(c, 'order.information.title')} body={createForm(c)} />]}
  />
)
