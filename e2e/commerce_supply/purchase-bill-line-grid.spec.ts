import type { Page } from '@playwright/test'
import { DESKTOP, MOBILE, expect, fitsWidth, settled, signIn, test } from '../product_backend/support.js'
test.use({ viewport: DESKTOP, locale: 'vi-VN' })
const title = 'Sửa dòng hoá đơn NCC'
async function open(page: Page, id: string) {
  await signIn(page, 'admin', `/admin/accounting/vendor-bills/${id}`)
  await settled(page)
  await page.getByRole('link', { name: title, exact: true }).click()
  await expect(page.getByRole('grid', { name: title, exact: true })).toBeVisible()
}
async function edit(page: Page, column: number, value: string) {
  await page
    .getByRole('grid', { name: title, exact: true })
    .getByRole('row')
    .filter({ hasText: 'Kệ trưng bày' })
    .getByRole('gridcell')
    .nth(column)
    .click()
  await page.keyboard.type(value)
  await page.keyboard.press('Enter')
}
test('draft bill edits preview matching, save totals and block posting over received quantity', async ({
  page,
  ui,
}) => {
  await open(page, 'bill-grid')
  await edit(page, 1, '41')
  await edit(page, 2, '27000')
  await edit(page, 3, '1')
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  await dialog.getByRole('button', { name: 'Xem trước đối chiếu' }).click()
  await expect(dialog).toContainText('Vượt số lượng')
  await expect(dialog).toContainText('Lệch giá')
  await dialog.getByRole('button', { name: 'Lưu dòng', exact: true }).click()
  await expect(dialog).toBeHidden()
  await settled(page)
  await expect(page.locator('main')).toContainText(/1\.095\.930/)
  ui.allow(
    /alert: Không thực hiện được.*vượt số được phép/u,
    'posting intentionally refuses an over-received bill',
  )
  await page.getByRole('button', { name: 'Ghi sổ', exact: true }).click()
  await settled(page)
  await expect(page.locator('main')).toContainText(/vượt|Vượt/)
  await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible()
})
test('two readers cannot overwrite a draft revision', async ({ page, context, ui }) => {
  await open(page, 'bill-grid-stale')
  const other = await context.newPage()
  await other.goto(page.url())
  await settled(other)
  await expect(other.getByRole('grid', { name: title, exact: true })).toBeVisible()
  await edit(page, 2, '26000')
  await page
    .getByRole('dialog', { name: title, exact: true })
    .getByRole('button', { name: 'Lưu dòng', exact: true })
    .click()
  await edit(other, 2, '28000')
  ui.allow(/Hoá đơn đã thay đổi|Chưa lưu/u, 'stale grid is refused')
  await other
    .getByRole('dialog', { name: title, exact: true })
    .getByRole('button', { name: 'Lưu dòng', exact: true })
    .click()
  await expect(other.getByRole('dialog', { name: title, exact: true })).toContainText('Hoá đơn đã thay đổi')
  await other.close()
})
test('mobile Help returns to the grid and preserves edited quantities', async ({ page }) => {
  await page.setViewportSize(MOBILE)
  await open(page, 'bill-grid-mobile')
  await edit(page, 1, '39')
  const dialog = page.getByRole('dialog', { name: title, exact: true })
  const help = dialog.getByRole('button', { name: 'Hướng dẫn', exact: true })
  await help.click()
  await expect(page.locator('#purchase-bill-grid-help')).toContainText('Sửa dòng hoá đơn nháp từ đơn mua')
  await page.keyboard.press('Escape')
  await expect(help).toBeFocused()
  await expect(dialog.getByRole('grid')).toContainText('39')
  await fitsWidth(page)
})
