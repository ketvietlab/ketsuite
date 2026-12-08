import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString } from '@ketvietlab/ketjs-view'
import { messageTranslator } from '../packages/ketsuite/src/ui/client/message-translator.ts'
import { overviewBody } from '../packages/ketsuite/src/modules/sale_backend/screens/overview/body.tsx'
import { overviewShell } from '../packages/ketsuite/src/modules/sale_backend/screens/overview/shell.tsx'
import type {
  OverviewAnswer,
  OverviewOrder,
} from '../packages/ketsuite/src/modules/sale_backend/screens/overview/types.ts'

const messages: Record<string, string> = {
  'sale_backend.action.create': 'Tạo báo giá',
  'sale_backend.dashboard.awaiting': 'Báo giá đang chờ phản hồi',
  'sale_backend.dashboard.queueEmpty': 'Không có báo giá đang chờ phản hồi.',
  'sale_backend.dashboard.draft': 'Báo giá',
  'sale_backend.dashboard.draftToday': '{count} mới hôm nay',
  'sale_backend.dashboard.flow.hint': 'Tiến độ từ báo giá đến lập hoá đơn',
  'sale_backend.dashboard.flow.title': 'Dòng bán hàng',
  'sale_backend.dashboard.recent.all': 'Xem tất cả',
  'sale_backend.dashboard.recent.hint': 'Các đơn bán được cập nhật mới nhất',
  'sale_backend.dashboard.recent.title': 'Đơn gần đây',
  'sale_backend.dashboard.saleValue': '{amount} tổng giá trị',
  'sale_backend.dashboard.sent': 'Báo giá đã gửi',
  'sale_backend.dashboard.sentValue': '{amount} chờ phản hồi',
  'sale_backend.dashboard.subtitle': 'Theo dõi báo giá, đơn bán và công việc cần xử lý.',
  'sale_backend.dashboard.title': 'Tổng quan bán hàng',
  'sale_backend.dashboard.toInvoice': 'Chờ lập hoá đơn',
  'sale_backend.dashboard.toInvoiceValue': '{amount} cần xử lý',
  'sale_backend.field.amountTotal': 'Tổng tiền',
  'sale_backend.field.customer': 'Khách hàng',
  'sale_backend.field.dateOrder': 'Ngày đặt hàng',
  'sale_backend.field.invoiceStatus': 'Trạng thái hoá đơn',
  'sale_backend.field.locked': 'Khoá',
  'sale_backend.field.name': 'Đơn bán',
  'sale_backend.invoiceStatus.to invoice': 'Chờ lập hoá đơn',
  'sale_backend.menu.orders': 'Đơn bán hàng',
  'sale_backend.order.locked': 'Đã khoá',
  'sale_backend.order.unlocked': 'Chưa khoá',
  'sale_backend.orderList.empty': 'Chưa có đơn bán hàng',
  'sale_backend.orderList.emptyHint': 'Xác nhận báo giá để tạo đơn bán đầu tiên.',
  'backend.table.columns': 'Cột',
  'backend.table.selectAll': 'Chọn tất cả dòng',
  'backend.table.selectRow': 'Chọn dòng',
}

const translate = messageTranslator(messages, 'vi')

const counts = {
  draft: 7,
  sent: 4,
  sale: 12,
  toInvoice: 3,
  draftToday: 2,
  sentTotal: 15000000,
  saleTotal: 82000000,
  toInvoiceTotal: 12500000,
  currency: 'VND',
}
const order = (id: string, name: string, partnerName: string, amountTotal: number): OverviewOrder => ({
  id,
  name,
  partnerName,
  dateOrder: '2026-08-28T02:00:00.000Z',
  invoiceStatus: 'to invoice',
  locked: false,
  amountTotal,
  currency: 'VND',
  detailHref: `/admin/sales/orders/${id}?lang=vi`,
  href: `/admin/sales/quotations/${id}?lang=vi`,
})
const answer = (over: Partial<OverviewAnswer> = {}): OverviewAnswer => ({
  lang: 'vi',
  counts,
  hrefs: { quotations: '/admin/sales/quotations?lang=vi', orders: '/admin/sales/orders?lang=vi' },
  awaiting: [order('so-awaiting', 'S00031', 'Công ty Hoà Bình', 4800000)],
  recent: [order('so-recent', 'S00027', 'Khách hàng Minh Anh', 12500000)],
  month: null,
  messages,
  ...over,
})

test('sales overview shell: the frame, the title and the island only; the figures are read by the island', () => {
  const html = renderToString(
    overviewShell(
      translate,
      {},
      new URL('http://ket.local/admin/sales?lang=vi&period=2026-10'),
      '/admin/sales/quotations/new?lang=vi&returnTo=%2Fadmin%2Fsales%3Flang%3Dvi',
    ),
  )
  assert.match(html, /data-ui="dashboard-page"[^>]*data-variant="operational"/)
  assert.doesNotMatch(html, /data-ui="dashboard-page-context"|data-ui="breadcrumbs"/)
  assert.doesNotMatch(html, /data-ui="list-page"|data-ui="form-page"|data-ui="record-workspace"/)
  assert.match(html, /Tổng quan bán hàng/)
  // The primary action opens the quotation create page.
  assert.match(
    html,
    /href="\/admin\/sales\/quotations\/new\?lang=vi&amp;returnTo=%2Fadmin%2Fsales%3Flang%3Dvi"/,
  )
  // The island carries the address it reads for and the read route; no figure is rendered here.
  assert.match(html, /sale\.overview/)
  assert.match(html, /overview\/read\?/)
  assert.match(html, /period=2026-10/)
  assert.doesNotMatch(html, /data-ui="metric"|S00031|Công ty Hoà Bình|Đơn gần đây/)
  assert.doesNotMatch(html, /Tạo báo giá[\s\S]*Tạo báo giá/)
})

test('sales overview shell: without sale.createOrder there is no create action', () => {
  const html = renderToString(
    overviewShell(translate, {}, new URL('http://ket.local/admin/sales?lang=vi'), null),
  )
  assert.doesNotMatch(html, /quotations\/new|Tạo báo giá/)
})

test('sales overview: remains a specialized KPI, pipeline and recent-work dashboard', () => {
  const html = renderToString(overviewBody(translate, answer()))
  assert.equal(html.match(/data-ui="metric"/g)?.length, 4)
  assert.match(html, /href="\/admin\/sales\/quotations\?lang=vi&amp;preset=draft"/)
  assert.match(html, /href="\/admin\/sales\/quotations\?lang=vi&amp;preset=sent"/)
  assert.match(html, /href="\/admin\/sales\/orders\?lang=vi&amp;preset=to%20invoice"/)
  assert.match(html, /data-ui="metric-value"[^>]*>[\s\S]*?7/)
  assert.match(html, /data-ui="metric-value"[^>]*>[\s\S]*?4/)
  assert.match(html, /data-ui="metric-value"[^>]*>[\s\S]*?12/)
  assert.match(html, /data-ui="metric-value"[^>]*>[\s\S]*?3/)
  assert.match(html, /2 mới hôm nay/)
  // Sent quotations are the queue to work, ahead of the recent orders.
  assert.match(html, /Báo giá đang chờ phản hồi[\s\S]*?S00031[\s\S]*?Công ty Hoà Bình[\s\S]*?Đơn gần đây/)
  assert.match(html, /Đơn gần đây[\s\S]*?S00027[\s\S]*?Khách hàng Minh Anh/)
  // A row opens its order; the name opens the order's own page.
  assert.match(html, /href="\/admin\/sales\/quotations\/so-awaiting\?lang=vi"/)
  assert.match(html, /href="\/admin\/sales\/quotations\/so-recent\?lang=vi"/)
  assert.match(html, /href="\/admin\/sales\/orders\/so-recent\?lang=vi"/)
  assert.match(html, /href="\/admin\/sales\/orders\?lang=vi"/)
  assert.doesNotMatch(html, /data-island="mail\.chatter"|data-ui="form-page-aside"/)
})

test("sales overview: counts and amounts use the reader's own number marks", () => {
  const html = renderToString(
    overviewBody(translate, answer({ counts: { ...counts, sale: 1234, saleTotal: 82000000 } })),
  )
  assert.match(html, /1\.234/)
  const english = renderToString(
    overviewBody(
      messageTranslator(messages, 'en'),
      answer({ lang: 'en', counts: { ...counts, sale: 1234 } }),
    ),
  )
  assert.match(english, /1,234/)
})

test('sales overview: preserves KPI shortcuts and the empty recent-orders state', () => {
  const html = renderToString(
    overviewBody(
      translate,
      answer({
        counts: {
          draft: 0,
          sent: 0,
          sale: 0,
          toInvoice: 0,
          draftToday: 0,
          sentTotal: 0,
          saleTotal: 0,
          toInvoiceTotal: 0,
          currency: 'VND',
        },
        awaiting: [],
        recent: [],
      }),
    ),
  )
  assert.equal(html.match(/data-ui="metric"/g)?.length, 4)
  assert.match(html, /Không có báo giá đang chờ phản hồi\./)
  assert.match(html, /data-ui="empty"[\s\S]*?Chưa có đơn bán hàng/)
  assert.match(html, /Xác nhận báo giá để tạo đơn bán đầu tiên/)
  assert.match(html, /href="\/admin\/sales\/orders\?lang=vi"/)
  assert.doesNotMatch(html, /data-island="mail\.chatter"/)
})
