import type { Page } from '@playwright/test'
import { DESKTOP, expect, settled, signIn, test } from './support.js'

// D21 (Chính sách xuất hoá đơn), behind the sales gear: the products on sale with the policy each one
// invoices by, the facets that count them, the search, and the record modal that sets a product's own
// policy. The products are the seeded ones, shared with the other specs, so a spec that sets a policy
// puts it back to the sales settings before it ends.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const POLICIES = '/admin/sales/invoicing-policies'
const GOODS = 'Gel rửa mặt hai dung tích'
const SERVICE = 'Dịch vụ soi da'
const main = (page: Page) => page.locator('main')
const row = (page: Page, text: string | RegExp) => main(page).getByRole('row').filter({ hasText: text })
const facets = (page: Page) => main(page).getByRole('navigation', { name: 'Thiết lập' })
const search = (page: Page) => main(page).getByRole('searchbox', { name: 'Tìm mã, tên hoặc nhóm sản phẩm…' })
const find = async (page: Page, text: string) => {
  await search(page).fill(text)
  await search(page).press('Enter')
  await expect(page).toHaveURL(/q=/)
}
const openList = async (page: Page) => {
  await signIn(page, 'admin', POLICIES)
  await settled(page)
  await expect(main(page).getByRole('heading', { level: 1, name: 'Chính sách xuất hoá đơn' })).toBeVisible()
}
const count = async (page: Page, facet: RegExp) => {
  const text = (await facets(page).getByRole('link', { name: facet }).innerText()).replace(/\s+/g, ' ')
  return Number(text.match(/(\d+)\s*$/)?.[1])
}
const openProduct = async (page: Page, name: string) => {
  await find(page, name)
  await row(page, name).getByRole('link').first().click()
  const dialog = page.getByRole('dialog', { name })
  await expect(dialog).toBeVisible()
  return dialog
}

test('the list names its columns, the facets count the products and the service is its own', async ({
  page,
}) => {
  await openList(page)
  await expect(main(page).getByRole('columnheader')).toHaveText([
    'Mã',
    'Sản phẩm',
    'Nhóm',
    'Loại',
    'Xuất hoá đơn theo',
    'Thiết lập',
  ])
  await expect(row(page, GOODS)).toContainText(/Hàng hoá\s*Số lượng đặt\s*Cấu hình chung/)
  await expect(row(page, SERVICE)).toContainText(/Dịch vụ\s*Số lượng đặt\s*Dịch vụ/)
  // Each facet is a filter that keeps the others' counts of what the search finds.
  const all = await count(page, /^Tất cả/)
  expect(all).toBeGreaterThan(1)
  await facets(page)
    .getByRole('link', { name: /^Dịch vụ/ })
    .click()
  await expect(page).toHaveURL(/setting=service/)
  await expect(row(page, SERVICE)).toHaveCount(1)
  await expect(row(page, GOODS)).toHaveCount(0)
  await facets(page)
    .getByRole('link', { name: /^Cấu hình chung/ })
    .click()
  await expect(page).toHaveURL(/setting=default/)
  await expect(row(page, GOODS)).toHaveCount(1)
  await expect(row(page, SERVICE)).toHaveCount(0)
})

test('search narrows the products, and a search nobody matches says so in words', async ({ page }) => {
  await openList(page)
  await find(page, GOODS)
  await expect(row(page, GOODS)).toHaveCount(1)
  await expect(row(page, SERVICE)).toHaveCount(0)
  await find(page, 'Không có sản phẩm tên này')
  await expect(main(page).getByText('Không có sản phẩm phù hợp', { exact: true })).toBeVisible()
  await expect(main(page).getByText('Thử mã hoặc tên khác, hoặc đổi bộ lọc thiết lập.')).toBeVisible()
})

test('a product’s own policy is set in its modal, counted as set, and put back to the sales settings', async ({
  page,
}) => {
  await openList(page)
  await find(page, GOODS)
  const before = await count(page, /^Đặt riêng/)
  const dialog = await openProduct(page, GOODS)
  const policy = dialog.getByRole('combobox', { name: 'Xuất hoá đơn theo' })
  await expect(policy.locator('option')).toHaveText([/^Theo cấu hình chung/, 'Số lượng đặt', 'Số lượng giao'])
  await expect(
    dialog.getByText('Áp cho báo giá xác nhận và dòng thêm vào đơn sau khi lưu', { exact: false }),
  ).toBeVisible()
  try {
    await policy.selectOption({ label: 'Số lượng giao' })
    await dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(row(page, GOODS)).toContainText(/Số lượng giao\s*Đặt riêng/)
    await expect.poll(() => count(page, /^Đặt riêng/)).toBe(before + 1)
  } finally {
    // The products are shared: the other specs read them on the sales settings.
    const again = await openProduct(page, GOODS)
    await again.getByRole('combobox', { name: 'Xuất hoá đơn theo' }).selectOption({ index: 0 })
    await again.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
    await expect(again).toHaveCount(0)
  }
  await expect(row(page, GOODS)).toContainText(/Số lượng đặt\s*Cấu hình chung/)
  await expect.poll(() => count(page, /^Đặt riêng/)).toBe(before)
})

test('closing the modal without saving keeps the product on the sales settings', async ({ page }) => {
  await openList(page)
  const dialog = await openProduct(page, GOODS)
  await dialog.getByRole('combobox', { name: 'Xuất hoá đơn theo' }).selectOption({ label: 'Số lượng giao' })
  await dialog.getByRole('button', { name: 'Hủy', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Bỏ các thay đổi chưa lưu?' })
    .getByRole('button', { name: 'Bỏ nội dung', exact: true })
    .click()
  await expect(dialog).toHaveCount(0)
  await expect(row(page, GOODS)).toContainText(/Số lượng đặt\s*Cấu hình chung/)
})

test('a service has nothing to set: its modal says it is always invoiced by ordered quantities', async ({
  page,
}) => {
  await openList(page)
  const dialog = await openProduct(page, SERVICE)
  await expect(
    dialog.getByText('Dịch vụ luôn xuất hoá đơn theo số lượng đặt, không có gì để đặt.'),
  ).toBeVisible()
  await expect(dialog.getByRole('combobox', { name: 'Xuất hoá đơn theo' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true })).toHaveCount(0)
})
