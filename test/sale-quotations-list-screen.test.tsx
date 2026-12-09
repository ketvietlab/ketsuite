import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Translator } from '@ketvietlab/ketjs'
import { renderToString } from '@ketvietlab/ketjs-view'
import {
  quotationColumns,
  quotationRow,
} from '../packages/ketsuite/src/modules/sale_backend/screens/quotations/columns.ts'
import { quotationListProps } from '../packages/ketsuite/src/modules/sale_backend/screens/quotations/props.ts'
import { quotationsScreen } from '../packages/ketsuite/src/modules/sale_backend/screens/quotations/shell.tsx'
import { quotationSummary } from '../packages/ketsuite/src/modules/sale_backend/screens/quotations/summary.ts'

const messages: Record<string, string> = {
  'sale_backend.action.create': 'Tạo mới',
  'sale_backend.field.amountTotal': 'Tổng tiền',
  'sale_backend.field.customer': 'Khách hàng',
  'sale_backend.field.dateOrder': 'Ngày báo giá',
  'sale_backend.field.name': 'Báo giá',
  'sale_backend.field.state': 'Trạng thái',
  'sale_backend.field.validityDate': 'Hiệu lực đến',
  'sale_backend.quotation.empty': 'Chưa có báo giá',
  'sale_backend.quotation.emptyHint': 'Tạo báo giá đầu tiên để bắt đầu quy trình bán hàng.',
  'sale_backend.quotation.subtitle': 'Soạn, gửi và theo dõi báo giá trước khi xác nhận.',
  'sale_backend.quotation.summary.cancelled': 'Đã huỷ',
  'sale_backend.quotation.summary.draft': 'Bản nháp',
  'sale_backend.quotation.summary.sent': 'Đã gửi',
  'sale_backend.quotation.summary.total': 'Tổng báo giá',
  'sale_backend.quotation.title': 'Báo giá',
  'sale_backend.quotations.title': 'Báo giá',
  'sale_backend.state.cancel': 'Đã huỷ',
  'sale_backend.state.draft': 'Bản nháp',
  'sale_backend.state.sent': 'Đã gửi',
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
    partnerId: 'customer',
    dateOrder: '2026-08-27T08:00:00.000Z',
    validityDate: '2026-09-30T00:00:00.000Z',
    state: 'draft',
    amountTotal: 1250000,
    currency: 'VND',
  },
  {
    id: 'so-002',
    name: 'S00002',
    partnerName: 'Công ty An Nhiên',
    dateOrder: '2026-08-26T08:00:00.000Z',
    validityDate: null,
    state: 'sent',
    amountTotal: 900000,
    currency: 'VND',
  },
  {
    id: 'so-003',
    name: 'S00003',
    partnerId: 'customer-3',
    dateOrder: '2026-08-25T08:00:00.000Z',
    validityDate: null,
    state: 'cancel',
    amountTotal: 0,
    currency: 'VND',
  },
]
const report = { id: 'sale.quotation', title: 'Báo giá' }

test('sales quotations list: a row carries its text, state, formatted total and print link', () => {
  const [first, second, third] = rows.map((row) => quotationRow(translate, row, '?lang=vi', report))
  assert.equal(first.name, 'S00001')
  assert.equal(first.customer, 'Khách hàng Minh Anh')
  assert.equal(first.date, '2026-08-27')
  assert.equal(first.validity, '2026-09-30')
  assert.equal(first.state, 'draft')
  assert.match(String(first.total), /^1\.250\.000/u)
  assert.equal(first.printHref, '/reports/sale.quotation/so-001?lang=vi')
  assert.equal(second.validity, '—')
  assert.equal(third.customer, 'customer-3')
  assert.equal(quotationRow(translate, rows[0]!, '?lang=vi', undefined).printHref, undefined)
})

test('sales quotations list: the columns sort by the fields the spec sorts by and tone each state', () => {
  const columns = quotationColumns(translate, report)
  assert.deepEqual(
    columns.map((column) => column.key),
    ['name', 'customer', 'date', 'validity', 'state', 'total', 'print'],
  )
  const sorts = Object.fromEntries(
    columns.filter((column) => column.sortKey).map((column) => [column.key, column.sortKey]),
  )
  assert.deepEqual(sorts, { name: 'name', date: 'dateOrder', validity: 'validityDate', total: 'amountTotal' })
  const state = columns.find((column) => column.key === 'state')!.format
  assert.equal(state.kind, 'status')
  if (state.kind === 'status') {
    assert.deepEqual(Object.keys(state.tones), ['draft', 'sent', 'cancel'])
    assert.equal(state.tones.sent?.tone, 'info')
    assert.equal(state.tones.cancel?.tone, 'danger')
  }
  assert.ok(!quotationColumns(translate, undefined).some((column) => column.key === 'print'))
})

test('sales quotations list: a row opens its page with the list as its way back', () => {
  const props = quotationListProps(translate, {
    href: '/admin/sales/quotations?lang=vi',
    read: '/admin/sales/quotations/read?lang=vi',
    bar: { facets: [] } as never,
    detailSuffix: '?lang=vi',
    printReport: undefined,
  })
  assert.deepEqual(props.open, { kind: 'page', path: '/admin/sales/quotations/{id}?lang=vi' })
  assert.equal(props.read, '/admin/sales/quotations/read?lang=vi')
  assert.equal(props.marker, 'sale-quotation-list')
})

test('sales quotations list: the summary counts the shown quotations by state', () => {
  assert.equal(quotationSummary(translate, rows), 'Tổng báo giá: 3 · Bản nháp: 1 · Đã gửi: 1 · Đã huỷ: 1')
  assert.equal(quotationSummary(translate, []), 'Tổng báo giá: 0 · Bản nháp: 0 · Đã gửi: 0 · Đã huỷ: 0')
})

test('sales quotations list: the document is the frame, the create action and the islands', () => {
  const html = renderToString(
    quotationsScreen(
      translate,
      { chrome: null },
      {
        createHref: '/admin/sales/quotations/new?lang=vi',
        lang: 'vi',
        islands: { controls: 'CONTROLS-SLOT', body: 'BODY-SLOT', footer: 'FOOTER-SLOT' },
      },
    ),
  )
  assert.match(html, /data-ui="list-page"/)
  assert.equal(html.match(/data-ui="list-page-title"/g)?.length, 1)
  assert.doesNotMatch(html, /data-ui="topbar"/)
  assert.match(html, /data-ui="list-page-controls"[\s\S]*?CONTROLS-SLOT[\s\S]*?BODY-SLOT[\s\S]*?FOOTER-SLOT/)
  assert.match(html, /href="\/admin\/sales\/quotations\/new\?lang=vi"/)
  assert.doesNotMatch(html, /data-ui="faifo-table"/)
  const without = renderToString(
    quotationsScreen(
      translate,
      { chrome: null },
      {
        createHref: null,
        lang: 'vi',
        islands: { controls: '', body: '', footer: '' },
      },
    ),
  )
  assert.doesNotMatch(without, /quotations\/new/)
})
