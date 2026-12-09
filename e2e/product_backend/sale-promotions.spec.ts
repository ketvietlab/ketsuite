import type { Page } from '@playwright/test'
import { DESKTOP, expect, refusedAsEmpty, settled, signIn, test } from './support.js'

// Khuyến mãi (D31): creating, editing, archiving and restoring a program on its record page, and what the
// page refuses. commerce_supply/sale-promotion-list.spec.ts already covers the list's columns and CSV, a
// program page's gutter and two columns, and the reward sum-up on the Commerce deployment's seed; this spec
// covers what it leaves out, with programs it makes itself under names of its own.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const LIST = '/admin/sales/promotions'
const unique = (label: string) =>
  `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const main = (page: Page) => page.locator('main')
const record = (page: Page) => page.locator('[data-ui="record-page"]')
const row = (page: Page, text: string) => main(page).getByRole('row').filter({ hasText: text })
const openNew = async (page: Page) => {
  await signIn(page, 'admin', LIST)
  await settled(page)
  await main(page).getByRole('link', { name: 'Tạo chương trình', exact: true }).click()
  await expect(record(page).getByRole('heading', { level: 1, name: 'Tạo chương trình' })).toBeVisible()
  await expect(page.getByLabel('Tên chương trình')).toBeVisible()
}

test('an automatic program is created with its percentage and listed with its reward', async ({ page }) => {
  await openNew(page)
  const name = unique('Giảm tự động')
  await page.getByLabel('Tên chương trình').fill(name)
  await page.getByLabel('Giá trị tối thiểu').fill('500000')
  await page.locator('#promotion-discount').fill('12')
  await record(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(record(page).getByRole('heading', { level: 1, name })).toBeVisible()
  await page.goto(LIST)
  await settled(page)
  await expect(row(page, name)).toContainText(/Tự động\s*Giảm 12% trên đơn/)
  await expect(row(page, name)).toContainText('Đang sử dụng')
})

test('a program is edited on its page and the list shows the new name and reward', async ({ page }) => {
  await openNew(page)
  const name = unique('Giảm sửa')
  await page.getByLabel('Tên chương trình').fill(name)
  await page.locator('#promotion-discount').fill('5')
  await record(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(record(page).getByRole('heading', { level: 1, name })).toBeVisible()
  const renamed = `${name} B`
  await page.getByLabel('Tên chương trình').fill(renamed)
  await page.locator('#promotion-discount').fill('8')
  await record(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(record(page).getByRole('heading', { level: 1, name: renamed })).toBeVisible()
  await page.goto(LIST)
  await settled(page)
  await expect(row(page, renamed)).toContainText('Giảm 8% trên đơn')
  await expect(main(page).getByRole('link', { name, exact: true })).toHaveCount(0)
})

test('a program without a name is refused before anything is saved', async ({ page }) => {
  await openNew(page)
  await record(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await refusedAsEmpty(page.getByLabel('Tên chương trình'))
  await expect(record(page).getByRole('heading', { level: 1, name: 'Tạo chương trình' })).toBeVisible()
})

test('a code that is too short, and a name or code another program has, are refused in words', async ({
  page,
}) => {
  await openNew(page)
  const name = unique('Mã trùng')
  const code = `MA${Date.now().toString(36).toUpperCase()}`
  await page.getByLabel('Tên chương trình').fill(name)
  await page.locator('#promotion-programType').selectOption({ label: 'Mã giảm giá' })
  await page.locator('#promotion-code').fill('ab')
  await page.locator('#promotion-discount').fill('5')
  await record(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(record(page)).toContainText('Mã gồm 3–30 chữ cái, chữ số, dấu gạch ngang hoặc gạch dưới.')
  await page.locator('#promotion-code').fill(code)
  await record(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(record(page).getByRole('heading', { level: 1, name })).toBeVisible()
  // A second program with the same code, whatever its case, is refused and nothing is made.
  await page.goto(`${LIST}/new`)
  await page.getByLabel('Tên chương trình').fill(unique('Mã trùng khác'))
  await page.locator('#promotion-programType').selectOption({ label: 'Mã giảm giá' })
  await page.locator('#promotion-code').fill(code.toLowerCase())
  await page.locator('#promotion-discount').fill('5')
  await record(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(record(page)).toContainText('Tên hoặc mã đã được sử dụng, kể cả chương trình lưu trữ.')
})

test('an archived program shows as archived in the list and comes back when restored', async ({ page }) => {
  await openNew(page)
  const name = unique('Giảm lưu trữ')
  await page.getByLabel('Tên chương trình').fill(name)
  await page.locator('#promotion-discount').fill('3')
  await record(page).getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(record(page).getByRole('heading', { level: 1, name })).toBeVisible()
  await record(page).getByRole('button', { name: 'Lưu trữ', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Lưu trữ' })
  await expect(confirm).toContainText('Lưu trữ chương trình này? Lịch sử và thẻ vẫn được giữ lại.')
  await confirm.getByRole('button', { name: 'Lưu trữ', exact: true }).click()
  await expect(record(page).getByRole('button', { name: 'Khôi phục', exact: true })).toBeVisible()
  await page.goto(LIST)
  await settled(page)
  await expect(row(page, name)).toContainText('Đã lưu trữ')
  await row(page, name).getByRole('link', { name, exact: true }).click()
  await record(page).getByRole('button', { name: 'Khôi phục', exact: true }).click()
  await expect(record(page).getByRole('button', { name: 'Lưu trữ', exact: true })).toBeVisible()
  await page.goto(LIST)
  await settled(page)
  await expect(row(page, name)).toContainText('Đang sử dụng')
})
