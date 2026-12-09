import { DESKTOP, expect, expectSameDocument, settled, signIn, test } from '../product_backend/support.js'

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

test('a new BOM version opens its own record in the same document', async ({ page }) => {
  await signIn(page, 'admin', '/admin/manufacturing/boms/mo-basket-bom')
  await settled(page)
  const unchanged = await expectSameDocument(page)
  await page.getByRole('button', { name: 'Tạo bản mới', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Tạo bản mới' })
  await dialog.getByRole('button', { name: 'Tạo bản mới', exact: true }).click()
  await expect(page).toHaveURL(/\/admin\/manufacturing\/boms\/(?!mo-basket-bom\b)[^/?]+/)
  await expect(page.locator('[data-ui="record-page-status"]')).toContainText('Nháp')
  await unchanged()
})

test('saving a user profile dialog refreshes the record in the same document', async ({ page }) => {
  await signIn(page, 'admin', '/admin/users/thukho')
  await settled(page)
  const unchanged = await expectSameDocument(page)
  await page.getByRole('button', { name: 'Sửa hồ sơ' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sửa hồ sơ' })
  const email = 'stock-navigation@example.test'
  await dialog.getByRole('textbox', { name: 'Email', exact: true }).fill(email)
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(email, { exact: true })).toBeVisible()
  await expect(page).toHaveURL(/\/admin\/users\/thukho(?:\?|$)/)
  await unchanged()
})
