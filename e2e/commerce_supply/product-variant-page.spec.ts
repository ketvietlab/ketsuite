import { DESKTOP, MOBILE, expect, recordReady, settled, signIn, test } from '../product_backend/support.js'

test.use({ viewport: DESKTOP, locale: 'vi-VN' })
const path = '/admin/product/templates/p27'

test('P27 tags preview variants and own prices persist only with the page save', async ({ page }) => {
  await signIn(page, 'admin', path)
  await recordReady(page, 'Sản phẩm biến thể P27')
  await settled(page)
  const card = page.locator('#product-record-variants')
  await expect(card.getByRole('button', { name: 'Cấu hình thuộc tính' })).toHaveCount(0)
  const picker = card.getByRole('combobox', { name: 'Dung tích P27' })
  await picker.fill('100')
  await page.getByRole('option', { name: '100 ml', exact: true }).click()
  await expect(card.locator('input[name="variantPrice.p27-100"]')).toHaveCount(1)
  await card.locator('summary').filter({ hasText: '100 ml' }).click()
  await card.locator('input[name="variantPrice.p27-100"]').fill('175.000')
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
  await settled(page)
  await page.reload()
  await recordReady(page, 'Sản phẩm biến thể P27')
  await settled(page)
  await card.locator('summary').filter({ hasText: '100 ml' }).click()
  await expect(card.locator('input[name="variantPrice.p27-100"]')).toHaveValue('175.000')
  await expect(card.locator('[data-ui="disclosure-leading"]')).toHaveCount(3)
  await page
    .getByRole('button', { name: /Hướng dẫn/ })
    .last()
    .click()
  await expect(
    page
      .getByRole('dialog', { name: 'Trang sản phẩm' })
      .getByText('Giá bán riêng để trống thì theo giá sản phẩm;', { exact: false }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
})

test('P27 warehouse operator reads variants without own-price or attribute writes on mobile', async ({
  page,
}) => {
  await page.setViewportSize(MOBILE)
  await signIn(page, 'thukho', path)
  await recordReady(page, 'Sản phẩm biến thể P27')
  await settled(page)
  const card = page.locator('#product-record-variants')
  await expect(card.getByRole('combobox')).toHaveCount(0)
  await expect(card.locator('input[name^="variantPrice."]')).toHaveCount(0)
  await expect(card).toContainText('30 ml')
  await expect(card).toContainText('50 ml')
})
