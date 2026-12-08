import { DESKTOP, expect, post, settled, signIn, test } from './support.js'
import type { Page } from '@playwright/test'

// T-39: the sales overview (/admin/sales) and the analysis (/admin/sales/analysis). The month
// figures are read for months of years no other spec sells in, so they hold exactly what a test
// made; the counters cover the whole company, so they are read before and after.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

type Answer = { status: number; body: { value?: Record<string, unknown> } | null }

const call = async (page: Page, name: string, input: Record<string, unknown>) => {
  const answer = (await post(page, `/_ket/fn/${name}`, input)) as Answer
  expect(answer.status, `${name} ${JSON.stringify(answer.body)}`).toBe(200)
  const value = (answer.body?.value ?? answer.body ?? {}) as { ok?: boolean }
  expect(value.ok, `${name} ${JSON.stringify(answer.body)}`).not.toBe(false)
  return value as Record<string, unknown>
}

/** A confirmed order dated `date` (or today): one line of `quantity` at `priceUnit`, no tax. */
const sold = async (page: Page, quantity: string, priceUnit: string, date?: string) => {
  const id = `overview-${unique()}`
  await call(page, 'sale.createOrder', {
    id,
    partnerId: 'spa-customer',
    warehouseId: 'wh-main',
    ...(date ? { dateOrder: `${date}T05:00:00.000Z` } : {}),
  })
  await call(page, 'sale.addLine', {
    id: `${id}:line`,
    orderId: id,
    productId: 'foam-clean:default',
    productUomId: 'unit',
    productUomQty: quantity,
    priceUnit,
  })
  await call(page, 'sale.confirmOrder', { id })
  return id
}

/** The figure of a counter card: the number under its label, whatever its caption says. */
const counter = async (page: Page, label: string) => {
  const name = (
    await page
      .getByRole('link', { name: new RegExp(`^${label}\\s*\\d`) })
      .first()
      .innerText()
  )
    .replace(/\s+/gu, ' ')
    .trim()
  return Number(new RegExp(`^${label} (\\d[\\d.]*)`).exec(name)?.[1]?.replace(/\./gu, ''))
}

test('the month report adds up the orders of its month, formats money and compares with the month before', async ({
  page,
}) => {
  await signIn(page, 'admin', '/admin/sales')
  // February 2016: one order of 1.000.000. March: two, 1.200.000 and 300.000.
  await sold(page, '1', '1000000', '2016-02-10')
  await sold(page, '2', '600000', '2016-03-10')
  await sold(page, '1', '300000', '2016-03-20')
  await page.goto('/admin/sales?period=2016-03')
  await settled(page)
  const sales = page
    .getByText('Doanh số', { exact: true })
    .first()
    .locator('xpath=ancestor::*[self::a or self::div][1]')
  await expect(page.getByRole('heading', { name: 'Tháng 3 năm 2016' })).toBeVisible()
  await expect(sales).toContainText('1.500.000')
  await expect(sales).toContainText('2 đơn')
  // 1.500.000 against 1.000.000 the month before.
  await expect(sales).toContainText('+50,0%')
  // The month before is a period of its own, with its own figure and no month before it.
  await page.goto('/admin/sales?period=2016-02')
  await settled(page)
  await expect(page.getByRole('heading', { name: 'Tháng 2 năm 2016' })).toBeVisible()
  const february = page
    .getByText('Doanh số', { exact: true })
    .first()
    .locator('xpath=ancestor::*[self::a or self::div][1]')
  await expect(february).toContainText('1.000.000')
  await expect(february).toContainText('1 đơn')
  await expect(february).not.toContainText('1.500.000')
})

test('the counters follow the orders of the company, each opening the list it counts', async ({ page }) => {
  await signIn(page, 'admin', '/admin/sales')
  await settled(page)
  const orders = await counter(page, 'Đơn bán hàng')
  const toInvoice = await counter(page, 'Chờ lập hoá đơn')
  await sold(page, '1', '70000')
  await page.reload()
  await settled(page)
  expect(await counter(page, 'Đơn bán hàng')).toBe(orders + 1)
  expect(await counter(page, 'Chờ lập hoá đơn')).toBe(toInvoice + 1)
  await page.getByRole('link', { name: /^Chờ lập hoá đơn/ }).click()
  await expect(page).toHaveURL(/\/admin\/sales\/orders\?.*preset=to(\+|%20)invoice/)
})

test('the analysis groups a year by month and by customer, and its period choice reads another year', async ({
  page,
}) => {
  await signIn(page, 'admin', '/admin/sales/analysis')
  // Years the period menu offers (the last three) that no other spec sells in.
  const year = new Date().getFullYear() - 1
  const other = year - 1
  await sold(page, '1', '400000', `${year}-01-15`)
  await sold(page, '3', '200000', `${year}-04-15`)
  await sold(page, '1', '900000', `${other}-06-15`)
  await page.goto(`/admin/sales/analysis?period=${year}&groupBy=month`)
  await settled(page)
  const groups = page.getByRole('table')
  await expect(groups.getByRole('row').filter({ hasText: `Tháng 1 năm ${year}` })).toContainText('400.000')
  await expect(groups.getByRole('row').filter({ hasText: `Tháng 4 năm ${year}` })).toContainText('600.000')
  // The year is 1.000.000 over two orders, and the earlier year's single order is not in it.
  const revenue = page.locator('[data-ui="metric"]').filter({ hasText: 'Doanh số' })
  await expect(revenue).toContainText('1.000.000')
  await expect(page.getByText(`Tháng 6 năm ${other}`)).toHaveCount(0)
  // By customer there is one group, with the whole year.
  await page.getByRole('combobox', { name: 'Nhóm theo' }).selectOption('partner')
  await expect(page).toHaveURL(/groupBy=partner/)
  await settled(page)
  await expect(
    page.getByRole('table').getByRole('row').filter({ hasText: '1.000.000' }).first(),
  ).toContainText('100,0%')
  // Another year, chosen from the period menu, shows only its own.
  await page.getByRole('combobox', { name: 'Kỳ' }).selectOption(String(other))
  await expect(page).toHaveURL(new RegExp(`period=${other}`))
  await settled(page)
  await expect(page.getByRole('table').getByRole('row').filter({ hasText: '900.000' }).first()).toBeVisible()
})
