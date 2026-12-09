import { DESKTOP, expect, recordReady, settled, signIn, test } from './support.js'
import { createCustomer, createQuotation, searchList, unique } from './sale-lists-support.js'

// The quotations list: a quotation made here shows in it, the search finds it by its customer,
// a row opens the quotation's page and Back to list returns to the narrowed list.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const QUOTATIONS = '/admin/sales/quotations'

test('a new quotation is found by its customer, and its row opens the page and back', async ({ page }) => {
  const customer = unique('Khách báo giá')
  await signIn(page, 'admin', '/admin/partner/partners/new')
  await createCustomer(page, customer)
  await createQuotation(page, customer)
  const number = (await page.getByRole('heading', { level: 1 }).innerText()).trim()
  expect(number).toMatch(/^S\d+/)

  await page.goto(QUOTATIONS)
  await settled(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Báo giá' })).toBeVisible()
  await searchList(page, 'Tìm và lọc', customer)
  const rows = page.getByRole('row').filter({ hasText: customer })
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText(number)
  await expect(rows).toContainText('Báo giá')
  await expect(rows).toContainText('0 ₫')
  // Only that row besides the header: nobody else's quotation answers this name.
  await expect(page.getByRole('row')).toHaveCount(2)
  await expect(rows.getByRole('link', { name: 'In' })).toHaveAttribute(
    'href',
    /^\/reports\/sale\.quotation\//,
  )

  await rows.getByRole('link', { name: number }).click()
  await expect(page).toHaveURL(/\/admin\/sales\/quotations\/(?!new)[^/?]+/)
  await recordReady(page, number)
  await settled(page)
  await page.locator('[data-ui="record-page"]').getByRole('button', { name: 'Về danh sách' }).click()
  await expect(page).toHaveURL(/\/admin\/sales\/quotations(\?|$)/)
  await expect(page.getByRole('row').filter({ hasText: customer })).toHaveCount(1)
})

test('a search nobody matches empties the quotations list and clearing it brings the rows back', async ({
  page,
}) => {
  await signIn(page, 'admin', QUOTATIONS)
  await settled(page)
  await expect(page.getByRole('row').nth(1)).toBeVisible()
  await searchList(page, 'Tìm và lọc', unique('Không báo giá nào'))
  await expect(page.getByRole('row')).toHaveCount(0)
  await expect(page.getByRole('main')).toContainText(/Không có|Chưa có/)

  await page.getByRole('searchbox', { name: 'Tìm và lọc' }).fill('')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/[?&]q=(&|$)/)
  await expect(page.getByRole('row').nth(1)).toBeVisible()
})

test('sorting by number flips the order of the rows', async ({ page }) => {
  await signIn(page, 'admin', QUOTATIONS)
  await settled(page)
  const numbers = () =>
    page
      .getByRole('row')
      .locator('td:first-child a')
      .evaluateAll((links) => links.map((link) => (link.textContent ?? '').trim()))
  const before = await numbers()
  expect(before.length).toBeGreaterThan(1)
  await page.getByRole('link', { name: /^Số đơn, sắp xếp/ }).click()
  await expect(page).toHaveURL(/sort=name/)
  await expect.poll(numbers).not.toEqual(before)
  const sorted = await numbers()
  expect(sorted).toEqual([...sorted].sort())
})
