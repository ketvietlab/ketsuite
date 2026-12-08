import { test, expect, signIn, settled, DESKTOP, MOBILE, fitsWidth } from '../product_backend/support.js'
const header = 'vendor,product,minQty,price,lead,validFrom,validTo,vendorCode,id'
// MN-01, not TM-001: the specs share one fixture server, and suppliers.spec.ts (run after this
// file) reads TM-001's supplier order. Valid until 2099 so the row never turns expired or upcoming
// under vendor-price-validity.spec.ts's filters.
const sheet = (price: string, vendor = 'NCC-IMPORT') =>
  `${header}\n${vendor},MN-01,1,${price},3,2026-01-01,2099-12-31,IMPORTED,`
test.use({ viewport: DESKTOP, locale: 'vi-VN' })
async function open(page: Parameters<typeof signIn>[0]) {
  await signIn(page, 'admin', '/admin/purchase/vendor-pricelists')
  await settled(page)
  await page.getByRole('link', { name: 'Nhập bảng giá', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Nhập bảng giá', exact: true })).toBeVisible()
}
test('paste previews errors then saves once and refreshes the vendor list', async ({ page, ui }) => {
  await open(page)
  const dialog = page.getByRole('dialog', { name: 'Nhập bảng giá', exact: true })
  await expect(dialog.getByRole('button', { name: 'Lưu bảng giá', exact: true })).toBeDisabled()
  await dialog.getByLabel('Dán CSV hoặc bảng tính').fill(sheet('17501', 'MISSING'))
  ui.allow(/alert: Sửa các dòng lỗi/, 'the preview intentionally contains an unknown supplier code')
  await dialog.getByRole('button', { name: 'Xem trước', exact: true }).click()
  await expect(dialog).toContainText('mã không tồn tại hoặc trùng')
  await expect(dialog.getByRole('button', { name: 'Lưu bảng giá', exact: true })).toBeDisabled()
  await dialog.getByLabel('Dán CSV hoặc bảng tính').fill(sheet('17501'))
  await dialog.getByRole('button', { name: 'Xem trước', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'Lưu bảng giá', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('table')).toContainText('17501')
  await dialog.getByRole('button', { name: 'Lưu bảng giá', exact: true }).click()
  await expect(dialog).toBeHidden()
  await settled(page)
  await expect(page.locator('[data-purchase-vendor-pricelist-list]')).toContainText('17.501')
})
test('CSV file uses native picker and needs preview before save', async ({ page }) => {
  await open(page)
  const dialog = page.getByRole('dialog', { name: 'Nhập bảng giá', exact: true })
  const saveButton = dialog.getByRole('button', { name: 'Lưu bảng giá', exact: true })
  const choose = (name: string, price: string) =>
    dialog
      .locator('input[type=file]')
      .setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(sheet(price)) })
  await choose('draft.csv', '17599')
  await expect(dialog).toContainText('draft.csv')
  await dialog.getByRole('button', { name: 'Xem trước', exact: true }).click()
  await expect(dialog.getByRole('table')).toContainText('17599')
  await expect(saveButton).toBeEnabled()
  // Another file after the preview locks saving until that file is previewed.
  await choose('supplier.csv', '17502')
  await expect(dialog).toContainText('supplier.csv')
  await expect(saveButton).toBeDisabled()
  await dialog.getByRole('button', { name: 'Xem trước', exact: true }).click()
  await expect(dialog.getByRole('table')).toContainText('17502')
  await saveButton.click()
  await expect(dialog).toBeHidden()
  await settled(page)
  const list = page.locator('[data-purchase-vendor-pricelist-list]')
  await expect(list).toContainText('17.502')
  await expect(list).not.toContainText('17.599')
})
test('mobile import help opens and closes without losing the pasted draft', async ({ page }) => {
  await page.setViewportSize(MOBILE)
  await open(page)
  const dialog = page.getByRole('dialog', { name: 'Nhập bảng giá', exact: true })
  await dialog.getByLabel('Dán CSV hoặc bảng tính').fill(sheet('17503'))
  await dialog.getByRole('button', { name: 'Hướng dẫn', exact: true }).click()
  // The importer's own Help; the list's screen Help stays in the page, closed.
  await expect(
    page.locator('#supplier-import-help').getByText('Nhập bảng giá từ CSV/XLSX', { exact: true }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog.getByLabel('Dán CSV hoặc bảng tính')).toHaveValue(sheet('17503'))
  await fitsWidth(page)
})
test('warehouse operator cannot open the supplier importer', async ({ page, ui }) => {
  ui.allow(/^last screen alert: Hết hàng/u, 'the pads have no stock on hand')
  ui.allow(
    /^403 GET \/admin\/purchase\/supplier-import\/new\/context$/u,
    'the refusal is what this test checks',
  )
  // From the page itself: the session cookie is Secure, so page.request would go out signed out.
  const context = () =>
    page.evaluate(
      async () =>
        (await fetch('/admin/purchase/supplier-import/new/context', { credentials: 'same-origin' })).status,
    )
  await signIn(page, 'thukho', '/admin/product/templates/pads')
  await settled(page)
  expect(await context()).toBe(403)
  // The refusal is about the role: the same read, which writes nothing, opens for the administrator.
  await page.context().clearCookies()
  await signIn(page, 'admin', '/admin/purchase/vendor-pricelists')
  await settled(page)
  expect(await context()).toBe(200)
})
test('XLSX file previews its worksheet and saves the imported price', async ({ page }) => {
  await open(page)
  const dialog = page.getByRole('dialog', { name: 'Nhập bảng giá', exact: true })
  await dialog
    .locator('input[type=file]')
    .setInputFiles(new URL('./fixtures/supplier-prices.xlsx', import.meta.url).pathname)
  await expect(dialog).toContainText('supplier-prices.xlsx')
  await dialog.getByRole('button', { name: 'Xem trước', exact: true }).click()
  await expect(dialog.getByRole('table')).toContainText('17504')
  await dialog.getByRole('button', { name: 'Lưu bảng giá', exact: true }).click()
  await expect(dialog).toBeHidden()
  await settled(page)
  await expect(page.locator('[data-purchase-vendor-pricelist-list]')).toContainText('17.504')
})
