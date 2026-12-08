import { DESKTOP, addGridLine, expect, recordReady, saveGridLines, settled, signIn, test } from './support.js'
import {
  confirmQuotation,
  createCustomer,
  createQuotation,
  searchList,
  unique,
} from './sale-lists-support.js'

// The orders list: a confirmed quotation becomes an order that the list finds by its customer,
// the status facets narrow it, and its row opens the order's own page.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const ORDERS = '/admin/sales/orders'

test('a confirmed quotation shows in the orders list, found by customer and facets, and opens', async ({
  page,
}) => {
  const customer = unique('Khách đơn hàng')
  await signIn(page, 'admin', '/admin/partner/partners/new')
  await createCustomer(page, customer)
  await createQuotation(page, customer)
  const number = (await page.getByRole('heading', { level: 1 }).innerText()).trim()
  // An order needs a line: a quotation without one is not confirmed.
  await addGridLine(page, { search: 'nuoc suoi loc', option: /^NSL Nước suối lốc/, quantity: '2' })
  await saveGridLines(page)
  await settled(page)
  await confirmQuotation(page)
  await expect(page).toHaveURL(/\/admin\/sales\/orders\/(?!new)[^/?]+/)
  await recordReady(page, number)

  await page.goto(ORDERS)
  await settled(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Đơn bán hàng' })).toBeVisible()
  await searchList(page, 'Tìm và lọc', customer)
  const rows = page.getByRole('row').filter({ hasText: customer })
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText(number)
  await expect(rows).toContainText('Đang mở')
  await expect(page.getByRole('row')).toHaveCount(2)
  await expect(page.getByRole('main')).toContainText('1–1 / 1 đơn')

  // An open order is outside the "Đã khoá" facet and inside "Đang mở".
  const search = page.getByRole('search', { name: 'Tìm và lọc' })
  await search.getByRole('button', { name: 'Lọc', exact: true }).click()
  await search.getByRole('button', { name: 'Đã khoá', exact: true }).click()
  await expect(page).toHaveURL(/preset=/)
  await expect(page.getByRole('row').filter({ hasText: customer })).toHaveCount(0)
  // The menu closes on a pick; "Đang mở" replaces "Đã khoá" in the same facet.
  await search.getByRole('button', { name: 'Lọc', exact: true }).click()
  await search.getByRole('button', { name: 'Đang mở', exact: true }).click()
  await expect(page.getByRole('row').filter({ hasText: customer })).toHaveCount(1)

  await rows.getByRole('link', { name: number }).click()
  await expect(page).toHaveURL(/\/admin\/sales\/orders\/(?!new)[^/?]+/)
  await recordReady(page, number)
  await expect(
    page.locator('[data-ui="record-page"]').getByText('Đơn bán hàng', { exact: true }).first(),
  ).toBeVisible()
})

test('a draft quotation is not an order, so the orders list leaves it out', async ({ page }) => {
  const customer = unique('Khách chưa xác nhận')
  await signIn(page, 'admin', '/admin/partner/partners/new')
  await createCustomer(page, customer)
  await createQuotation(page, customer)

  await page.goto(ORDERS)
  await settled(page)
  await searchList(page, 'Tìm và lọc', customer)
  await expect(page.getByRole('row')).toHaveCount(0)
  await expect(page.getByRole('main')).toContainText('Không có kết quả phù hợp')
})

test('confirming a quotation without a product line is refused in Vietnamese and keeps it a quotation', async ({
  page,
  ui,
}) => {
  ui.allow(/Báo giá cần ít nhất một dòng sản phẩm/u, 'the refusal names the missing line')
  const customer = unique('Khách báo giá rỗng')
  await signIn(page, 'admin', '/admin/partner/partners/new')
  await createCustomer(page, customer)
  await createQuotation(page, customer)
  const record = page.locator('[data-ui="record-page"]')
  await record.getByRole('button', { name: 'Xác nhận' }).click()
  await expect(page.getByText('Báo giá cần ít nhất một dòng sản phẩm trước khi gửi.').first()).toBeVisible()
  await expect(page.getByText('needs at least one product line')).toHaveCount(0)
  await expect(page).toHaveURL(/\/admin\/sales\/quotations\/(?!new)[^/?]+/)
})
