import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Translator } from '@ketvietlab/ketjs'
import { renderToString } from '@ketvietlab/ketjs-view'
import {
  orderColumns,
  orderRow,
} from '../packages/ketsuite/src/modules/sale_backend/screens/orders/columns.ts'
import { orderListProps } from '../packages/ketsuite/src/modules/sale_backend/screens/orders/props.ts'
import { ordersScreen } from '../packages/ketsuite/src/modules/sale_backend/screens/orders/shell.tsx'

const messages: Record<string, string> = {
  'sale_backend.field.amountTotal': 'Tổng tiền',
  'sale_backend.field.customer': 'Khách hàng',
  'sale_backend.field.dateOrder': 'Ngày đặt hàng',
  'sale_backend.field.invoiceStatus': 'Trạng thái hoá đơn',
  'sale_backend.field.locked': 'Khoá',
  'sale_backend.field.name': 'Đơn bán',
  'sale_backend.invoiceStatus.invoiced': 'Đã lập hoá đơn',
  'sale_backend.invoiceStatus.no': 'Chưa cần lập',
  'sale_backend.invoiceStatus.to invoice': 'Chờ lập hoá đơn',
  'sale_backend.order.locked': 'Đã khoá',
  'sale_backend.order.unlocked': 'Chưa khoá',
  'sale_backend.orderList.empty': 'Chưa có đơn bán hàng',
  'sale_backend.orderList.emptyHint': 'Xác nhận báo giá để tạo đơn bán đầu tiên.',
  'sale_backend.orderList.subtitle': 'Theo dõi giao hàng, hoá đơn và trạng thái khoá.',
  'sale_backend.orderList.summary.invoiced': 'Đã lập hoá đơn',
  'sale_backend.orderList.summary.locked': 'Đã khoá',
  'sale_backend.orderList.summary.toInvoice': 'Chờ lập hoá đơn',
  'sale_backend.orderList.summary.total': 'Tổng đơn',
  'sale_backend.orderList.title': 'Đơn bán hàng',
  'sale_backend.orders.title': 'Đơn bán hàng',
  'backend.chrome.more': 'Thêm thao tác',
  'backend.chrome.next': 'Trang sau',
  'backend.chrome.previous': 'Trang trước',
  'backend.print.label': 'In',
  'backend.table.columns': 'Cột',
  'backend.table.selectAll': 'Chọn tất cả dòng',
  'backend.table.selectRow': 'Chọn dòng',
}

const translate = ((key: string, params?: Record<string, unknown>) => {
  let value = messages[key] ?? key
  for (const [name, replacement] of Object.entries(params ?? {}))
    value = value.replaceAll(`{${name}}`, String(replacement))
  return value
}) as Translator
translate.locale = 'vi'
translate.has = (key) => key in messages
translate.resolves = translate.has

const rows = [
  {
    id: 'so-001',
    name: 'S00001',
    partnerName: 'Khách hàng Minh Anh',
    dateOrder: '2026-08-27T08:00:00.000Z',
    state: 'sale',
    invoiceStatus: 'to invoice',
    locked: true,
    amountTotal: 1250000,
    currency: 'VND',
  },
  {
    id: 'so-002',
    name: 'S00002',
    partnerId: 'customer-2',
    dateOrder: '2026-08-26T08:00:00.000Z',
    state: 'sale',
    invoiceStatus: 'invoiced',
    locked: false,
    amountTotal: 900000,
    currency: 'VND',
  },
]
const report = { id: 'sale.salesOrder', title: 'Đơn bán hàng' }

test('sales orders list: a row carries its invoice status, lock, formatted total and print link', () => {
  const [first, second] = rows.map((row) => orderRow(translate, row, '?lang=vi', report))
  assert.equal(first.customer, 'Khách hàng Minh Anh')
  assert.equal(first.date, '2026-08-27')
  assert.equal(first.invoice, 'to invoice')
  assert.equal(first.locked, 'locked')
  assert.match(String(first.total), /^1\.250\.000/u)
  assert.equal(first.printHref, '/reports/sale.salesOrder/so-001?lang=vi')
  assert.equal(second.customer, 'customer-2')
  assert.equal(second.locked, 'unlocked')
})

test('sales orders list: the columns tone each status and sort by the fields the spec sorts by', () => {
  const columns = orderColumns(translate, report)
  assert.deepEqual(
    columns.map((column) => column.key),
    ['name', 'customer', 'date', 'invoice', 'locked', 'total', 'print'],
  )
  const invoice = columns.find((column) => column.key === 'invoice')!.format
  assert.equal(invoice.kind, 'status')
  if (invoice.kind === 'status') {
    assert.deepEqual(Object.keys(invoice.tones), ['no', 'to invoice', 'upselling', 'invoiced'])
    assert.equal(invoice.tones['to invoice']?.label, 'Chờ lập hoá đơn')
    assert.equal(invoice.tones.invoiced?.tone, 'positive')
  }
  const sorts = Object.fromEntries(
    columns.filter((column) => column.sortKey).map((column) => [column.key, column.sortKey]),
  )
  assert.deepEqual(sorts, { name: 'name', date: 'dateOrder', total: 'amountTotal' })
})

test('sales orders list: a row opens its page and a product link stays pinned to the list', () => {
  const props = orderListProps(translate, {
    href: '/admin/sales/orders?lang=vi&productId=chair',
    read: '/admin/sales/orders/read?lang=vi',
    bar: { facets: [] } as never,
    detailSuffix: '?lang=vi',
    printReport: undefined,
  })
  assert.deepEqual(props.open, { kind: 'page', path: '/admin/sales/orders/{id}?lang=vi' })
  assert.deepEqual(props.pin, ['productId'])
})

test('sales orders list: the document is the frame and the islands, with the variant notice when narrowed', () => {
  const islands = { controls: 'CONTROLS-SLOT', body: 'BODY-SLOT', footer: 'FOOTER-SLOT' }
  const html = renderToString(ordersScreen(translate, { chrome: null }, { islands, lang: 'vi' }))
  assert.match(html, /data-ui="list-page"/)
  assert.equal(html.match(/data-ui="list-page-title"/g)?.length, 1)
  assert.match(html, /CONTROLS-SLOT[\s\S]*?BODY-SLOT[\s\S]*?FOOTER-SLOT/)
  assert.doesNotMatch(html, /data-ui="notice"|byVariant/)
  const narrowed = renderToString(
    ordersScreen(
      translate,
      { chrome: null },
      { islands, lang: 'vi', narrowedTo: { label: 'Ghế GHE', clearHref: '/admin/sales/orders?lang=vi' } },
    ),
  )
  assert.match(narrowed, /sale_backend\.orderList\.byVariant\.title/)
  assert.match(narrowed, /href="\/admin\/sales\/orders\?lang=vi"/)
  assert.match(narrowed, /BODY-SLOT/)
})
