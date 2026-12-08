import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import {
  saleOrderModalDefinition as definition,
  type SaleOrderModalData,
} from '../packages/ketsuite/src/modules/sale_backend/screens/order/page.tsx'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

// T-29: a new quotation comes with the company's default price list chosen (D14), and the create
// command leaves that choice to the server so a customer's own price list still wins (D11).

const context = (
  pricelistId: string | undefined,
  draft: Record<string, string> = {},
  state: Record<string, string> = {},
) =>
  ({
    id: 'new',
    kind: 'sale.order',
    creating: true,
    tab: 'info',
    presentation: 'page',
    data: {
      record: {
        id: '',
        state: 'draft',
        lines: [],
        pickings: [],
        invoices: [],
        ...(pricelistId ? { pricelistId } : {}),
      },
      permissions: {},
      choices: {
        pricelists: [
          { id: 'pricing-default-acme', name: 'Bảng giá chung' },
          { id: 'wholesale', name: 'Giá sỉ' },
        ],
      },
      lang: 'vi',
      draftId: 'new',
    },
    t: (key: string) => key,
    outcome: () => null,
    fieldError: () => null,
    draft: (name: string, fallback = '') => draft[name] ?? fallback,
    draftChecked: (_name: string, _value: unknown, fallback = false) => fallback,
    busy: false,
    dialog: null,
    href: () => '',
    state: (key: string, fallback = '') => state[key] ?? fallback,
  }) as unknown as RecordContext<SaleOrderModalData>

/** The price list picker's chosen value, as the island receives it. */
const chosen = (c: RecordContext<SaleOrderModalData>) => {
  const html = renderToString(definition.body!(c) as TemplateResult).replaceAll('&quot;', '"')
  const props = /"name":"pricelistId"[\s\S]*?"value":(null|"[^"]*")/.exec(html)
  assert.ok(props, 'price list picker')
  return JSON.parse(props[1]!) as string | null
}

const created = (c: RecordContext<SaleOrderModalData>, pricelistId: string) => {
  const form = new FormData()
  form.set('partnerId', 'buyer')
  form.set('pricelistId', pricelistId)
  const command = definition.commands!.create!
  return (command.input as (form: FormData, c: RecordContext<SaleOrderModalData>) => Record<string, unknown>)(
    form,
    c,
  )
}

test('T-29 the new quotation form comes with the default price list chosen', () => {
  assert.equal(chosen(context('pricing-default-acme')), 'pricing-default-acme')
  assert.equal(chosen(context(undefined)), null)
  assert.equal(chosen(context('pricing-default-acme', { pricelistId: 'wholesale' })), 'wholesale')
})

test('T-29 creating sends the price list only once the seller picked one', () => {
  const c = context('pricing-default-acme')
  // Left alone, the server applies the customer's own price list or the same default (D11, D14).
  assert.equal('pricelistId' in created(c, 'pricing-default-acme'), false)
  // A pick is sent, the default picked again included, so the seller can hold a customer to it.
  const picked = (id: string) => context('pricing-default-acme', { pricelistId: id }, { pricelistId: id })
  assert.equal(created(picked('wholesale'), 'wholesale').pricelistId, 'wholesale')
  assert.equal(
    created(picked('pricing-default-acme'), 'pricing-default-acme').pricelistId,
    'pricing-default-acme',
  )
  // With nothing chosen for them, what the seller picks is sent as before.
  assert.equal(created(context(undefined), 'wholesale').pricelistId, 'wholesale')
})

test('T-29 the preselected price list says a customer price list comes first', () => {
  const html = (c: RecordContext<SaleOrderModalData>) => renderToString(definition.body!(c) as TemplateResult)
  assert.match(html(context('pricing-default-acme')), /sale_backend\.pricelist\.createHelp/)
  assert.doesNotMatch(html(context(undefined)), /sale_backend\.pricelist\.createHelp/)
})
