import type { Page } from '@playwright/test'
import { DESKTOP, expect, settled, signIn, test } from '../product_backend/support.js'

// K48, on the Commerce deployment. Fixture: ship-i delivers 2 GH-15 (300.000 ₫ paid on delivery) to Khách giao I,
// held whole and without a parcel; the company ships with GHN (the default: 20.000 ₫ the first kilogram,
// 5.000 ₫ each one after, 1,5% of COD) and Viettel Post (22.000 ₫, 4.000 ₫, 1%).

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const record = (page: Page) => page.locator('[data-ui="record-page"]')
const status = (page: Page) => record(page).locator('[data-ui="record-page-status"]')
const button = (page: Page, name: string) => record(page).getByRole('button', { name, exact: true })

test('K48 a delivery makes, books and hands over its parcel from its own page', async ({ page }) => {
  await signIn(page, 'admin', '/admin/stock/transfers/ship-i%3Adelivery')
  await settled(page)
  // One products grid, its done quantity named for a delivery.
  const products = record(page).getByRole('grid', { name: 'Sản phẩm', exact: true })
  await expect(products.getByRole('columnheader', { name: 'Thực xuất' })).toBeVisible()
  await expect(record(page).getByRole('grid', { name: 'Đã lấy hàng' })).toHaveCount(0)
  // No parcel yet: the rail previews the default carrier's, and the delivery may still go without one.
  await expect(record(page)).toContainText('Chưa có vận đơn.')
  await expect(record(page)).toContainText(/Giao Hàng Nhanh · Chuẩn · 24\.500\s₫/)
  await expect(button(page, 'Hoàn tất không qua hãng vận chuyển')).toBeVisible()
  await expect(button(page, 'Hoàn tất')).toHaveCount(0)

  await button(page, 'Tạo vận đơn').click()
  const create = page.getByRole('dialog', { name: 'Tạo vận đơn cho phiếu xuất' })
  await expect(create.getByLabel('Tên người nhận')).toHaveValue('Khách giao I')
  // Viettel Post at 1 kg: 22.000 ₫, and 1% of 300.000 ₫.
  await create.locator('[data-ui="choice-chip"]').filter({ hasText: 'Viettel Post' }).click()
  const service = create.locator('[data-ui="choice-card"]:visible')
  await expect(service).toHaveCount(1)
  // The kit draws the card: its radio stays in the form, unseen.
  await expect(service).toHaveCSS('display', 'grid')
  await expect(service).toContainText(/25\.000\s₫/)
  await service.click()
  // 2,5 kg: 22.000 ₫ + 2 × 4.000 ₫ + 3.000 ₫.
  await create.getByLabel('Khối lượng (kg)').fill('2.5')
  await create.getByLabel('Khối lượng (kg)').blur()
  await expect(create.locator('dt:text-is("Shop trả hãng (tạm tính)") + dd')).toHaveText(/33\.000\s₫/)
  await create.getByRole('button', { name: 'Đặt vận chuyển', exact: true }).click()
  await expect(create).toHaveCount(0)
  await settled(page)

  // Booked: the next step hands the parcel to the carrier's driver, which completes the delivery.
  await expect(record(page)).toContainText('Chờ bàn giao')
  await expect(record(page)).toContainText('Viettel Post')
  await expect(record(page)).toContainText(/33\.000\s₫/)
  await expect(button(page, 'Hoàn tất không qua hãng vận chuyển')).toHaveCount(0)
  await button(page, 'Bàn giao cho shipper').click()
  const confirm = page.getByRole('dialog')
  await expect(confirm).toContainText('hàng rời kho')
  await confirm.getByRole('button', { name: 'Bàn giao cho shipper', exact: true }).click()
  await expect(confirm).toHaveCount(0)
  await settled(page)
  await expect(status(page)).toContainText('Hoàn tất')
  await expect(record(page)).toContainText('Đang giao')
  await expect(button(page, 'Bàn giao cho shipper')).toHaveCount(0)
})
