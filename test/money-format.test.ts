import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { compose, translator } from '@ketvietlab/ketjs'
import { renderToString } from '@ketvietlab/ketjs-view'
import backend, { formatDateTime, formatMoney } from '@ketvietlab/ketsuite/backend'
import { customerInvoicesListScreen } from '../packages/ketsuite/src/modules/account_backend/screens/customer-invoices-list.tsx'
import { roomTypesScreen } from '../packages/ketsuite/src/modules/hospitality_core/screens/index.ts'
import { ordersScreen as posOrdersScreen } from '../packages/ketsuite/src/modules/pos_backend/screens.tsx'
import { purchaseOrdersListScreen } from '../packages/ketsuite/src/modules/purchase_backend/screens/purchase-orders-list.tsx'
import {
  orderColumns,
  orderRow,
} from '../packages/ketsuite/src/modules/sale_backend/screens/orders/columns.ts'
import { formatDateTime as clientDateTime } from '../packages/ketsuite/src/ui/date-format.ts'
import { formatNumber } from '../packages/ketsuite/src/ui/number-format.ts'

const manifest = compose([backend], { headless: true, companies: true })
const vi = translator(manifest, 'vi')
const en = translator(manifest, 'en')

test('money format: follows locale and ISO currency precision', () => {
  assert.equal(formatMoney(en, '1234.5', 'usd'), '$1,234.50')
  assert.match(formatMoney(vi, '1234567.89', 'VND'), /^1\.234\.568\s₫$/u)
  assert.equal(formatMoney(en, '9007199254740993', 'VND'), '₫9,007,199,254,740,993')
  assert.equal(formatMoney(en, '9007199254740993.125', 'USD'), '$9,007,199,254,740,993.13')
  assert.equal(formatMoney(en, -0, 'USD'), '$0.00')
})

test('money format: keeps missing and invalid business data visible', () => {
  assert.equal(formatMoney(vi, null, 'VND'), '—')
  assert.equal(formatMoney(vi, 'pending', 'VND'), 'pending')
  assert.match(formatMoney(vi, 1500, 'not-a-currency'), /^1\.500\s₫$/u)
})

test('money format: an amount finer than its currency reads as stored when asked to', () => {
  // A unit cost keeps its decimals; a total never asks, so it rounds to the currency.
  assert.match(formatMoney(vi, '12345.678', 'VND', { maximumFractionDigits: 6 }), /^12\.345,678\s₫$/u)
  assert.match(formatMoney(vi, '12345.678', 'VND'), /^12\.346\s₫$/u)
  assert.equal(formatMoney(en, 1234.5, 'VND', { maximumFractionDigits: 2 }), '₫1,234.5')
  // The ceiling only rises: a currency with decimals of its own keeps them.
  assert.equal(formatMoney(en, 1.5, 'USD', { maximumFractionDigits: 0 }), '$1.50')
  assert.equal(formatMoney(en, 1.5, 'USD', { maximumFractionDigits: 6 }), '$1.50')
  assert.equal(formatMoney(en, '1.23456', 'USD', { maximumFractionDigits: 4 }), '$1.2346')
  // One symbol per currency whatever the language: a Vietnamese reader sees "$", not "US$".
  assert.match(formatMoney(vi, 1234.5, 'USD'), /^1\.234,50\s\$$/u)
  // Compact keeps its own rounding.
  assert.equal(
    formatMoney(en, 286_400_000, 'VND', { compact: true, maximumFractionDigits: 6 }),
    formatMoney(en, 286_400_000, 'VND', { compact: true }),
  )
})

test("number format: one formatter writes a quantity in the reader's marks", () => {
  assert.equal(formatNumber('vi', 1234567.4567, 3), '1.234.567,457')
  assert.equal(formatNumber('en', 1234567.4567, 3), '1,234,567.457')
  assert.equal(formatNumber('vi', 12.5), '13')
  assert.equal(formatNumber('en', 0.25, 6), '0.25', 'never padded')
  // A decimal string is the exact value it writes.
  assert.equal(formatNumber('en', '9007199254740993.5', 1), '9,007,199,254,740,993.5')
  // The pseudo-locale reads as English and a missing language as Vietnamese.
  assert.equal(formatNumber('qps', 1234.5, 1), '1,234.5')
  assert.equal(formatNumber('', 1234.5, 1), '1.234,5')
  assert.equal(formatNumber(null, 1234.5, 1), '1.234,5')
})

// A module that formats a number by hand drifts from every other screen: another locale
// tag, another symbol, another rounding. Amounts go through `formatMoney`, other numbers
// through `formatNumber`. A formatter neither covers is listed here with its reason.
const OWN_NUMBER_FORMAT: Record<string, string> = {
  'ui/money-format.ts': 'the money formatter itself',
  'ui/number-format.ts': 'the number formatter itself',
  'modules/sale_backend/screens/period/format.ts': 'a signed percentage (style: percent, signDisplay)',
}

test('number format: no module or shared view builds its own Intl.NumberFormat', () => {
  const root = 'packages/ketsuite/src'
  const found: string[] = []
  const visit = (directory: string) => {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) visit(path)
      else if (
        /\.tsx?$/u.test(entry.name) &&
        /\bIntl\s*\.\s*NumberFormat\b/u.test(readFileSync(join(root, path), 'utf8'))
      )
        found.push(path)
    }
  }
  visit('modules')
  visit('ui')
  assert.deepEqual(
    found.filter((path) => !(path in OWN_NUMBER_FORMAT)).sort(),
    [],
    'use formatMoney (ui/money-format.ts) or formatNumber (ui/number-format.ts)',
  )
  assert.deepEqual(
    Object.keys(OWN_NUMBER_FORMAT).filter((path) => !found.includes(path)),
    [],
    'drop the exception that no longer formats by hand',
  )
})

test('date/time format: follows the active locale and reuses the shared formatter path', () => {
  const at = new Date('2026-09-02T09:23:45Z')
  const options = { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' } as const
  const viDate = formatDateTime('vi', at, options)
  const enDate = formatDateTime('en', at, options)
  assert.equal(viDate, new Intl.DateTimeFormat('vi', options).format(at))
  assert.equal(enDate, new Intl.DateTimeFormat('en', options).format(at))
  assert.notEqual(viDate, enDate)
})

test('date/time format: one client-safe formatter for server screens and page bundles', () => {
  // A page bundle imports ui/date-format.ts itself, so it may import nothing: an import of the
  // KetJS root would pull the server into the bundle, which then fails to build.
  const source = readFileSync('packages/ketsuite/src/ui/date-format.ts', 'utf8')
  assert.doesNotMatch(source, /^\s*import\b/mu)
  const format = readFileSync('packages/ketsuite/src/ui/format.ts', 'utf8')
  assert.doesNotMatch(format, /@ketvietlab\/ketjs/u, 'ui/format.ts re-exports the client-safe formatters')
  const at = '2026-09-02T09:23:45Z'
  const options = { timeStyle: 'short', dateStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' } as const
  // The backend export is that formatter: it reads the same locales and values the same way.
  for (const locale of ['vi', 'en', 'qps', null])
    assert.equal(formatDateTime(locale, at, options), clientDateTime(locale, at, options), String(locale))
  // A saved string reads as its instant; the pseudo-locale and no locale read as English and Vietnamese.
  assert.equal(clientDateTime('vi', at, options), new Intl.DateTimeFormat('vi', options).format(new Date(at)))
  assert.equal(clientDateTime('qps', at, options), clientDateTime('en', new Date(at), options))
  assert.equal(clientDateTime(null, at, options), clientDateTime('vi', at, options))
})

test('money format: every money-bearing backend module renders formatted list values', () => {
  const amount = formatMoney(vi, 1234567, 'VND')
  const screens = [
    purchaseOrdersListScreen(vi, {
      frame: {},
      detailSuffix: '',
      originHref: '/admin/purchase/rfqs',
      rows: [
        {
          id: 'purchase-1',
          name: 'P0001',
          partnerName: 'Vendor',
          dateOrder: '2026-08-20',
          state: 'purchase',
          invoiceStatus: 'no',
          amountTotal: 1234567,
          currency: 'VND',
        },
      ],
    }),
    posOrdersScreen(vi, {}, [
      {
        id: 'pos-1',
        posReference: 'POS/0001',
        state: 'paid',
        amountTotal: 1234567,
        currency: 'VND',
      },
    ]),
    customerInvoicesListScreen(vi, {
      frame: {},
      createHref: '/moves/new',
      rowHref: (row) => `/moves/${String(row.id)}`,
      partnerLabel: () => 'Customer',
      summary: { total: 1, draft: 0, posted: 1, unpaid: 0 },
      rows: [
        {
          id: 'move-1',
          name: 'INV/0001',
          date: '2026-08-20',
          moveType: 'entry',
          state: 'posted',
          paymentState: 'paid',
          amountTotal: 1234567,
          currency: 'VND',
        },
      ],
    }),
    roomTypesScreen(
      vi,
      [
        {
          id: 'room-type-1',
          propertyId: 'property-1',
          code: 'DLX',
          name: 'Deluxe',
          defaultCapacity: 2,
          baseRate: 1234567,
          published: true,
          active: true,
        },
      ],
      [
        {
          id: 'property-1',
          code: 'PROP',
          name: 'Property',
          accommodationType: 'hotel',
          starRating: 0,
          active: true,
          rooms: 0,
          availableRooms: 0,
          attentionRooms: 0,
        },
      ],
      'property-1',
      'vi',
      {},
    ),
  ]

  for (const screen of screens) {
    const html = renderToString(screen)
    assert.ok(html.includes(amount))
    assert.match(html, /data-kind="currency"/)
  }
  // The sales orders list is read by its islands: its row carries the formatted amount.
  const order = {
    id: 'sale-1',
    name: 'S0001',
    dateOrder: '2026-08-20',
    amountTotal: 1234567,
    currency: 'VND',
  }
  assert.equal(orderRow(vi, order, '', undefined).total, amount)
  assert.equal(orderColumns(vi, undefined).find((column) => column.key === 'total')?.kind, 'currency')
})
