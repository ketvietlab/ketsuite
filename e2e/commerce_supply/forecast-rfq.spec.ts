import { test, expect } from '../product_backend/support.js'
import { forecastFixture } from './fixtures/forecast-rfq.mjs'

// Isolated Commerce data; fixture authentication never types credentials in the browser.
test('1866 replenishment RFQ → forecast, Help and purchase-reader access', async ({ page }) => {
  test.setTimeout(120_000)
  const fixture = await forecastFixture(4318)
  const forecast = '/admin/stock/forecast/wh/goods%3Adefault'
  const open = async (path: string) => {
    await page.goto(fixture.url + path)
    await page.waitForFunction(
      () => (globalThis as { __ketNavigation?: unknown }).__ketNavigation !== undefined,
    )
  }
  const total = (label: string) =>
    page
      .getByRole('term')
      .filter({ hasText: new RegExp(`^${label}$`) })
      .locator('xpath=following-sibling::dd[1]')
  try {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await open('/_fixture/role/owner')
    await expect(total('Đang đặt')).toHaveText('0 Each')
    await page.getByRole('link', { name: 'Mở quy tắc', exact: true }).click()
    await page.getByRole('button', { name: 'Chạy bổ sung', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Chạy bổ sung', exact: true }).click()
    await expect(total('Đã đặt, chưa nhận')).toHaveText('200')
    await open(`${forecast}?lang=vi`)
    await expect(total('Đang đặt')).toHaveText('200 Each')
    await expect(total('Dự báo')).toHaveText('0 Each')
    const rfq = page.locator('main a[href*="/purchase/rfqs/"]')
    await expect(rfq).toHaveText('PO00001')
    const rfqHref = await rfq.getAttribute('href')
    await page.getByRole('button', { name: 'Hướng dẫn Dự báo tồn kho', exact: true }).click()
    await expect(page.locator('#stock-forecast-help')).toContainText('yêu cầu báo giá chưa xác nhận')
    await page.getByRole('button', { name: 'Đóng', exact: true }).click()
    await open('/_fixture/role/reader')
    await expect(total('Đang đặt')).toHaveText('200 Each')
    await expect(page.getByRole('cell', { name: 'PO00001', exact: true })).toBeVisible()
    await expect(page.locator('main a[href*="/purchase/rfqs/"]')).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
    await open(`${forecast}?lang=en`)
    await expect(total('On order')).toHaveText('200 Each')
    await expect(total('Forecast')).toHaveText('0 Each')
    await page.getByRole('button', { name: 'Open application menu', exact: true }).click()
    await page.getByRole('button', { name: 'Stock forecast help', exact: true }).click()
    await expect(page.locator('#stock-forecast-help')).toContainText('unconfirmed requests for quotation')
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await open('/_fixture/role/owner')
    await page.setViewportSize({ width: 1440, height: 1000 })
    await open(rfqHref!)
    await page.getByRole('button', { name: 'Xác nhận đơn', exact: true }).click()
    await expect(page).toHaveURL(/\/purchase\/orders\//)
    await open(`${forecast}?lang=vi`)
    await expect(page.locator('main a[href*="/purchase/rfqs/"]')).toHaveCount(0)
    const onOrder = Number((await total('Đang đặt').innerText()).replace(' Each', ''))
    const incoming = Number((await total('Sắp nhập').innerText()).replace(' Each', ''))
    expect(onOrder + incoming).toBe(200)
  } finally {
    await fixture.close()
  }
})
