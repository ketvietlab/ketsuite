import {
  chooseValue,
  DESKTOP,
  expect,
  fitsWidth,
  MOBILE,
  openVariant,
  recordReady,
  settled,
  signIn,
  test,
  variantCard,
  variantRow,
  addAttributeButton,
} from './support.js'

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

test('choosing values of an attribute turns them into variants when the page is saved', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/mist-variants')
  await recordReady(page, 'Xịt khoáng nhiều dung tích')
  await settled(page)
  // A product without variants says so.
  await expect(page.getByText('Sản phẩm chưa có biến thể')).toBeVisible()
  // Only attributes that make variants are offered on the product page's variant card (#2144).
  await addAttributeButton(page).click()
  await expect(variantCard(page).getByRole('menuitem', { name: /^Mùi hương/ })).toHaveCount(0)
  await variantCard(page)
    .getByRole('menuitem', { name: /^Dung tích/ })
    .click()
  await chooseValue(page, 'Dung tích', '15ml')
  await chooseValue(page, 'Dung tích', '50ml')
  await expect(variantRow(page, '15ml')).toContainText('Biến thể mới')
  await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
  await settled(page)

  await expect(variantRow(page, '15ml')).toBeVisible()
  await expect(variantRow(page, '50ml')).toBeVisible()
  await expect(variantRow(page, '30ml')).toHaveCount(0)
  await page.reload()
  await recordReady(page, 'Xịt khoáng nhiều dung tích')
  await settled(page)
  await expect(variantCard(page).locator('details[data-ui="disclosure"]')).toHaveCount(2)
  await expect(variantCard(page).getByText('Biến thể mới')).toHaveCount(0)
})

test('values chosen and not saved leave the product as it was', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/gel-variants')
  await recordReady(page, 'Gel rửa mặt hai dung tích')
  await settled(page)
  // Choosing only previews: the new combination is marked new and nothing is written.
  await chooseValue(page, 'Dung tích', '50ml')
  await expect(variantRow(page, '50ml')).toContainText('Biến thể mới')
  await page.reload()
  await recordReady(page, 'Gel rửa mặt hai dung tích')
  await settled(page)
  await expect(variantRow(page, '50ml')).toHaveCount(0)
  await expect(variantRow(page, '15ml')).toBeVisible()
})

// T-35 (owner 03/12/2026): no variant dialog; a variant's own fields are typed on its line and
// saved with the page, at the desktop width and on a phone.
for (const [width, viewport] of [
  ['1440', DESKTOP],
  ['390', MOBILE],
] as const)
  test.describe(`at ${width}px`, () => {
    test.use({ viewport })

    test('edits a variant on its line: code, own price, weight and selling, saved with the page', async ({
      page,
    }, testInfo) => {
      await signIn(page, 'admin', '/admin/product/templates/gel-variants')
      await recordReady(page, 'Gel rửa mặt hai dung tích')
      await settled(page)
      const row = await openVariant(page, '15ml')
      await expect(row.getByRole('link', { name: 'Sửa biến thể' })).toHaveCount(0)
      for (const group of ['Nhận diện', 'Giá', 'Đóng gói & vận chuyển'])
        await expect(row.getByRole('heading', { name: group, exact: true })).toBeVisible()
      await testInfo.attach(`variant line ${width}`, {
        body: await row.screenshot(),
        contentType: 'image/png',
      })
      await fitsWidth(page)

      await row.getByRole('textbox', { name: 'Mã nội bộ' }).fill(`GEL-15-${width}`)
      await row.getByRole('textbox', { name: 'Giá bán riêng' }).fill('265000')
      await row.getByRole('textbox', { name: 'Cân nặng' }).fill('0,15')
      await row.getByRole('textbox', { name: 'Barcode' }).fill('8938501230027')
      await row.getByRole('textbox', { name: 'Giá vốn' }).fill('80000')
      await row.getByRole('checkbox', { name: 'Đang bán biến thể này' }).uncheck()
      await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
      await settled(page)

      await page.reload()
      await recordReady(page, 'Gel rửa mặt hai dung tích')
      await settled(page)
      const saved = await openVariant(page, '15ml')
      await expect(saved.getByRole('textbox', { name: 'Mã nội bộ' })).toHaveValue(`GEL-15-${width}`)
      await expect(saved.getByRole('textbox', { name: 'Cân nặng' })).toHaveValue('0,15')
      await expect(saved.getByRole('textbox', { name: 'Barcode' })).toHaveValue('8938501230027')
      await expect(saved.getByRole('textbox', { name: 'Giá vốn' })).toHaveValue('80.000')
      await expect(saved.getByRole('checkbox', { name: 'Đang bán biến thể này' })).not.toBeChecked()
      await expect(saved).toContainText('Không bán')
      // A stopped variant sells at no price of its own, so its price is shown, not typed.
      await expect(saved.getByRole('textbox', { name: 'Giá bán riêng' })).toHaveCount(0)
      await expect(saved).toContainText('265.000')
      await fitsWidth(page)
      // Selling again, so each width starts from the same product.
      await saved.getByRole('checkbox', { name: 'Đang bán biến thể này' }).check()
      await page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
      await settled(page)
      await expect(variantRow(page, '15ml')).not.toContainText('Không bán')
    })
  })

test('a variant has its own page, with its general and pictures tabs', async ({ page }) => {
  // The product page has no images tab and no link out of it: a variant's page is opened by its address.
  await signIn(page, 'admin', '/admin/product/templates/cream/variants/cream:default')
  // The original SKU became the first combination and kept its id.
  await recordReady(page, '30ml')
  const tabs = page.getByRole('navigation', { name: '30ml' })
  await expect(tabs.getByRole('link', { name: 'Thông tin chung' })).toBeVisible()
  await tabs.getByRole('link', { name: /^Hình ảnh/ }).click()
  await expect(page).toHaveURL(/\/templates\/cream\/variants\/cream%3Adefault\?tab=media\b/)
  await recordReady(page, '30ml')
  await expect(tabs.getByRole('link', { name: /^Hình ảnh/ })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { level: 2, name: 'Hình ảnh' })).toBeVisible()
})
