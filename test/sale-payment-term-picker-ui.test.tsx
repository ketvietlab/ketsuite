import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import {
  saleOrderModalDefinition as definition,
  type SaleOrderModalData,
} from '../packages/ketsuite/src/modules/sale_backend/screens/order/page.tsx'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

const context = (paymentTerms?: { list: boolean; create: boolean }) =>
  ({
    id: 'new',
    kind: 'sale.order',
    creating: true,
    tab: 'info',
    presentation: 'page',
    data: {
      record: { id: '', state: 'draft', lines: [], pickings: [], invoices: [] },
      permissions: {},
      ...(paymentTerms ? { paymentTerms } : {}),
      choices: {
        terms: [
          { id: 'now', name: 'Thanh toán ngay' },
          { id: 'net-30', name: '30 ngày' },
        ],
      },
      lang: 'vi',
      draftId: 'new',
    },
    t: (key: string) => key,
    outcome: () => null,
    fieldError: () => null,
    draft: (_name: string, fallback = '') => fallback,
    draftChecked: (_name: string, _value: unknown, fallback = false) => fallback,
    busy: false,
    dialog: null,
    href: () => '',
    state: (_key: string, fallback = '') => fallback,
  }) as unknown as RecordContext<SaleOrderModalData>

const render = (c: RecordContext<SaleOrderModalData>) => renderToString(definition.body!(c) as TemplateResult)

/** The payment term picker's config, as the island receives it. */
type PickerConfig = {
  name: string
  options: Array<{ label: string }>
  required: boolean
  describedBy: string
  triggerId: string
  labels: Record<string, string>
  manager?: {
    listFunction: string
    saveFunction?: string
    editable?: boolean
    saveDefaults?: Record<string, unknown>
    fields?: Array<Record<string, unknown>>
  }
}
const termPicker = (html: string): PickerConfig => {
  const config = [...html.matchAll(/data-island="backend.relation-select" data-props="([^"]+)"/g)]
    .map((match) => JSON.parse(match[1]!.replaceAll('&quot;', '"').replaceAll('&amp;', '&')).config)
    .find((entry) => entry.name === 'paymentTermId')
  assert.ok(config, 'payment term picker')
  return config
}

test('new quotation: the payment term picker searches the terms it was given, and creates none without access', () => {
  const config = termPicker(render(context()))
  assert.deepEqual(
    config.options.map((option) => option.label),
    ['Thanh toán ngay', '30 ngày'],
  )
  assert.equal(config.manager, undefined, 'no reads or creates of its own')
  assert.equal(config.required, false)
})

test('new quotation: a reader of every term searches them, but only who may create is offered “Create”', () => {
  const reader = termPicker(render(context({ list: true, create: false })))
  assert.equal(reader.manager?.listFunction, 'account.listPaymentTerms')
  assert.equal(reader.manager?.saveFunction, undefined)
  assert.equal(reader.manager?.fields, undefined)
  assert.doesNotMatch(render(context({ list: true, create: false })), /paymentTermPicker\.help/)

  const html = render(context({ list: true, create: true }))
  const creator = termPicker(html)
  assert.equal(creator.manager?.saveFunction, 'account.createPaymentTerm')
  assert.equal(creator.manager?.editable, false, 'a term that exists changes on its screen: no Edit')
  assert.deepEqual(creator.manager?.saveDefaults, { lang: 'vi' })
  assert.deepEqual(creator.manager?.fields, [
    { name: 'name', label: 'sale_backend.paymentTermPicker.name', required: true },
    { name: 'nbDays', label: 'sale_backend.paymentTermPicker.days', required: true },
  ])
  assert.equal(creator.labels.createNamed, 'sale_backend.paymentTermPicker.createNamed')
  assert.equal(creator.labels.createTitle, 'sale_backend.paymentTermPicker.createTitle')
  // The picker's own labels stay beside the create ones.
  assert.equal(creator.labels.search, 'backend.relation.search')
  assert.equal(creator.labels.dialogTitle, 'sale_backend.field.paymentTerm')
  // The field says a new name may be typed, and the picker points at that help.
  assert.match(html, /paymentTermPicker\.help/)
  assert.match(creator.describedBy, new RegExp(`(^| )${creator.triggerId}-help( |$)`))
})
