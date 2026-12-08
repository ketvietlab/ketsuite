import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import {
  saleOrderModalDefinition as definition,
  type SaleOrderModalData,
} from '../packages/ketsuite/src/modules/sale_backend/screens/order/page.tsx'
import type { RecordContext } from '../packages/ketsuite/src/ui/client/record-runtime.tsx'

/**
 * D-7 = C: the sale's "Made for this order" card shows who on the floor last reported use on each
 * order, when and what, beside the order's state, and opens the order at its full log of reports.
 * It is shown only; nothing on the card asks sales to confirm the figures.
 */

type Production = NonNullable<SaleOrderModalData['productions']>[number]

const production = (overrides: Partial<Production>): Production => ({
  id: 'sale:l-1',
  name: 'HCM/SX/0001',
  state: 'in_progress',
  stateLabel: 'Đang sản xuất',
  productName: 'Giỏ quà GQ-01',
  quantity: '1 Each',
  short: false,
  reported: true,
  latest: null,
  href: '/admin/manufacturing/orders/sale%3Al-1?lang=vi',
  ...overrides,
})

const rail = (productions: Production[]) =>
  renderToString(
    definition.pageAside!({
      id: 'order',
      kind: 'sale.order',
      creating: false,
      tab: 'info',
      presentation: 'page',
      data: {
        record: { id: 'order', name: 'S00024', state: 'sale', lines: [], pickings: [], invoices: [] },
        permissions: {},
        choices: {},
        lang: 'vi',
        draftId: 'order',
        productions,
      },
      t: (key: string, params?: Record<string, unknown>) =>
        params ? `${key}(${Object.values(params).join('|')})` : key,
      outcome: () => null,
      fieldError: () => null,
      draft: (_name: string, fallback = '') => fallback,
      draftChecked: (_name: string, _value: unknown, fallback = false) => fallback,
      busy: false,
      dialog: null,
      href: () => '',
      state: (_key: string, fallback = '') => fallback,
    } as unknown as RecordContext<SaleOrderModalData>) as TemplateResult,
  )

test('D-7 each order shows its latest report: who, when, each line with its pieces, and the way to its log', () => {
  const html = rail([
    production({
      latest: {
        by: 'Lê Đóng Gói',
        at: '22 thg 11, 2026 09:15',
        lines: ['Dâu: 4,67 kg (36 quả)', 'Đường: 0,5 kg'],
      },
    }),
  ])
  assert.ok(html.includes('sale_backend.production.reportedBy(Lê Đóng Gói|22 thg 11, 2026 09:15)'))
  assert.ok(html.indexOf('Dâu: 4,67 kg (36 quả)') < html.indexOf('Đường: 0,5 kg'))
  assert.match(
    html,
    /href="\/admin\/manufacturing\/orders\/sale%3Al-1\?lang=vi#manufacturing-order-reports"[^>]*>[\s\S]*?sale_backend\.production\.reportLog/,
  )
  assert.ok(html.includes('Đang sản xuất'), 'the order state stays beside the report')
  assert.equal(html.includes('sale_backend.production.notReported'), false)
  assert.equal(/confirm|xác nhận/i.test(html), false, 'nothing asks sales to confirm the figures')
})

test('D-7 an order nobody reported shows no report, and a reader who may not open orders gets no log link', () => {
  const unreported = rail([production({ reported: false, state: 'confirmed', stateLabel: 'Đã xác nhận' })])
  assert.ok(unreported.includes('sale_backend.production.notReported'))
  assert.equal(unreported.includes('sale_backend.production.reportedBy'), false)

  const noLink = rail([
    production({ href: null, latest: { by: 'Owner', at: '22 thg 11, 2026 09:00', lines: ['Táo: 2 Each'] } }),
  ])
  assert.ok(noLink.includes('sale_backend.production.reportedBy(Owner|22 thg 11, 2026 09:00)'))
  assert.equal(noLink.includes('sale_backend.production.reportLog'), false)
  assert.equal(noLink.includes('/admin/manufacturing/orders/'), false)
})
