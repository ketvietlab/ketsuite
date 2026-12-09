import type { Page } from '@playwright/test'
import {
  addAttribute,
  addAttributeButton,
  chooseValue,
  DESKTOP,
  evidence,
  expect,
  fitsWidth,
  MOBILE,
  recordReady,
  settled,
  signIn,
  test,
  variantCard,
} from './support.js'

// P27 (owner 02-12-2026): "Thêm thuộc tính" is a menu of the attributes the product does not use yet,
// and an attribute is made or changed in its own modal over the product's page.

const T = '/admin/product/templates'
const productName = (page: Page) => page.getByRole('textbox', { name: 'Tên sản phẩm' })
const gear = (page: Page, attribute: string) =>
  variantCard(page).getByRole('link', { name: `Quản lý thuộc tính: ${attribute}` })

test.describe('desktop', () => {
  test.use({ viewport: DESKTOP, locale: 'vi-VN' })

  test('the menu adds an attribute from the keyboard, and Escape gives focus back to its button', async ({
    page,
  }, info) => {
    await signIn(page, 'admin', `${T}/scarf-menu`)
    await recordReady(page, 'Khăn choàng thêm thuộc tính')
    await settled(page)
    const button = addAttributeButton(page)
    await button.focus()
    await page.keyboard.press('Enter')
    const menu = variantCard(page).getByRole('menu', { name: 'Thêm thuộc tính' })
    await expect(menu).toBeVisible()
    // Only attributes that make variants, each with its first values; "Tạo thuộc tính mới…" ends it.
    await expect(menu.getByRole('menuitem', { name: /^Kích cỡ áo S, M, L$/ })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: /^Mùi hương/ })).toHaveCount(0)
    await expect(menu.getByRole('menuitem').last()).toHaveText('Tạo thuộc tính mới…')
    await evidence(page, info, 'menu-1440')
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(button).toBeFocused()

    await page.keyboard.press('Enter')
    await expect(menu).toBeVisible()
    // Arrow to the item, Enter adds its line at once; focus stays on the menu's button.
    const item = menu.getByRole('menuitem', { name: /^Kích cỡ áo/ })
    for (let step = 0; step < 12 && !(await item.evaluate((node) => node === document.activeElement)); step++)
      await page.keyboard.press('ArrowDown')
    await expect(item).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(menu).toBeHidden()
    await expect(variantCard(page).getByRole('combobox', { name: 'Kích cỡ áo', exact: true })).toBeVisible()
    await expect(button).toBeFocused()
    // The attribute is in use, so the menu no longer offers it.
    await button.click()
    await expect(menu.getByRole('menuitem', { name: /^Kích cỡ áo/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
  })

  test('an attribute made from the menu and changed through its gear keeps what the page was editing', async ({
    page,
  }) => {
    await signIn(page, 'admin', `${T}/scarf-menu`)
    await recordReady(page, 'Khăn choàng thêm thuộc tính')
    await settled(page)
    // Something typed on the page and not saved yet.
    await productName(page).fill('Khăn choàng thêm thuộc tính (đang sửa)')

    await addAttributeButton(page).click()
    await variantCard(page).getByRole('menuitem', { name: 'Tạo thuộc tính mới…' }).click()
    const create = page.getByRole('dialog', { name: 'Thuộc tính mới' })
    await create.getByRole('textbox', { name: 'Tên', exact: true }).fill('Họa tiết khăn')
    await create.getByRole('button', { name: 'Thêm giá trị' }).click()
    await create
      .getByRole('list', { name: 'Giá trị' })
      .getByRole('textbox', { name: 'Tên giá trị' })
      .fill('Trơn')
    await create.getByRole('button', { name: 'Lưu', exact: true }).click()
    await expect(create).toBeHidden()
    await expect(productName(page)).toHaveValue('Khăn choàng thêm thuộc tính (đang sửa)')

    // The new attribute is there to add, at once.
    await addAttribute(page, 'Họa tiết khăn')
    await chooseValue(page, 'Họa tiết khăn', 'Trơn')

    // Its gear opens the attribute over the page; a value added there can be picked on return.
    await gear(page, 'Họa tiết khăn').click()
    const manage = page.getByRole('dialog', { name: 'Họa tiết khăn' })
    await manage.getByRole('button', { name: 'Thêm giá trị' }).click()
    await manage
      .getByRole('list', { name: 'Giá trị' })
      .getByRole('textbox', { name: 'Tên giá trị' })
      .last()
      .fill('Kẻ sọc')
    await manage.getByRole('button', { name: 'Lưu', exact: true }).click()
    await expect(manage).toBeHidden()
    await expect(gear(page, 'Họa tiết khăn')).toBeFocused()
    await expect(productName(page)).toHaveValue('Khăn choàng thêm thuộc tính (đang sửa)')
    // The value chosen before the attribute changed is still chosen.
    await expect(variantCard(page).getByLabel('Đã chọn').getByText('Trơn', { exact: true })).toBeVisible()
    await chooseValue(page, 'Họa tiết khăn', 'Kẻ sọc')

    // Closing the attribute's modal unchanged also gives focus back to its gear.
    await gear(page, 'Họa tiết khăn').click()
    await expect(manage).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(manage).toBeHidden()
    await expect(gear(page, 'Họa tiết khăn')).toBeFocused()
  })

  test('who may only read the product sees neither the menu nor a gear', async ({ page }) => {
    await signIn(page, 'viewer', `${T}/towel-face`)
    await recordReady(page, 'Khăn mặt hai chất liệu')
    await settled(page)
    await expect(addAttributeButton(page)).toHaveCount(0)
    await expect(variantCard(page).getByRole('link', { name: /^Quản lý thuộc tính/ })).toHaveCount(0)
  })
})

test.describe('phone', () => {
  test.use({ viewport: MOBILE, locale: 'vi-VN' })

  test('the menu and the gear fit a phone', async ({ page }, info) => {
    await signIn(page, 'admin', `${T}/scarf-mobile`)
    await recordReady(page, 'Khăn choàng trên điện thoại')
    await settled(page)
    await addAttribute(page, 'Kích cỡ áo')
    await addAttributeButton(page).click()
    await expect(variantCard(page).getByRole('menu', { name: 'Thêm thuộc tính' })).toBeVisible()
    await fitsWidth(page)
    await evidence(page, info, 'menu-390')
    await page.keyboard.press('Escape')
    await gear(page, 'Kích cỡ áo').click()
    const manage = page.getByRole('dialog', { name: 'Kích cỡ áo' })
    await expect(manage).toBeVisible()
    await fitsWidth(page)
    await evidence(page, info, 'attribute-modal-390')
    await page.keyboard.press('Escape')
    await expect(manage).toBeHidden()
    await expect(gear(page, 'Kích cỡ áo')).toBeFocused()
  })
})
