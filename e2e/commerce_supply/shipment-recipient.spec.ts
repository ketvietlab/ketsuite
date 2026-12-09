import { DESKTOP, expect, settled, signIn, test } from '../product_backend/support.js'

test.use({ viewport: DESKTOP, locale: 'vi-VN' })
test('recipient validation retains drafts and booking makes the parcel recipient read-only', async ({
  page,
  ui,
}) => {
  ui.allow(/recipientPhone|9–15/, 'Intentional invalid recipient phone')
  await signIn(page, 'admin', '/admin/stock/shipments/parcel-recipient')
  await settled(page)
  await page.locator('#shipment-recipientName').fill('Người nhận riêng')
  await page.locator('#shipment-recipientPhone').fill('12')
  await page.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(page.getByText('Số điện thoại phải có 9–15 chữ số.', { exact: true })).toBeVisible()
  await expect(page.locator('#shipment-recipientName')).toHaveValue('Người nhận riêng')
  await page.locator('#shipment-recipientPhone').fill('0987654321')
  await page.getByRole('button', { name: 'Lưu', exact: true }).click()
  await settled(page)
  await page.getByRole('combobox', { name: 'Tỉnh/Thành phố', exact: true }).click()
  await page.getByRole('searchbox').fill('Hà Nội')
  await page.getByRole('option', { name: 'Hà Nội', exact: true }).click()
  await page.getByRole('combobox', { name: 'Phường/Xã', exact: true }).click()
  await page.getByRole('option', { name: 'Phường Ba Đình', exact: true }).click()
  await page.getByRole('button', { name: 'Lưu', exact: true }).click()
  await settled(page)
  await page.getByRole('button', { name: 'Đặt vận chuyển', exact: true }).click()
  // Booking asks once more, since the carrier, weight and COD freeze with it.
  const book = page.getByRole('dialog')
  await expect(book).toContainText('không đổi được')
  await book.getByRole('button', { name: 'Đặt vận chuyển', exact: true }).click()
  await expect(book).toHaveCount(0)
  await settled(page)
  await expect(page.locator('#shipment-recipientName')).toHaveCount(0)
  await expect(page.getByText('Người nhận riêng', { exact: true })).toBeVisible()
  await page.reload()
  await settled(page)
  await expect(page.getByText('Người nhận riêng', { exact: true })).toBeVisible()
})
