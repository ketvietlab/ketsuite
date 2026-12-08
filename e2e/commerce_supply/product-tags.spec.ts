import type { Page } from '@playwright/test'
import {
  DESKTOP,
  evidence,
  expect,
  fitsWidth,
  MOBILE,
  recordReady,
  settled,
  signIn,
  test,
} from '../product_backend/support.js'

// T-10 (owner 02-12-2026), on the Commerce deployment: a company with no product tag yet tags its
// first product from the product page. A missing name typed into "Thẻ sản phẩm" is created there, in a small dialog that
// keeps the tag rules, and attaches to the product without losing what the page holds.

const T = '/admin/product/templates'
const tagField = (page: Page) => page.getByRole('combobox', { name: 'Thẻ sản phẩm', exact: true })
const tagDialog = (page: Page) => page.getByRole('dialog', { name: 'Thẻ sản phẩm mới' })
const chip = (page: Page, name: string) => page.locator('[data-ui="relation-chip"]').filter({ hasText: name })

test.describe('desktop', () => {
  test.use({ viewport: DESKTOP, locale: 'vi-VN' })

  test('a company with no tag creates one from the keyboard, keeps the page draft and saves it on the product', async ({
    page,
    ui,
  }, info) => {
    ui.allow(
      /^400 POST \/_ket\/fn\/product\.createTag/,
      'the duplicate and too-long names are refused on purpose',
    )
    await signIn(page, 'admin', `${T}/tag-cream`)
    await recordReady(page, 'Kem dưỡng chưa gắn thẻ')
    await settled(page)
    // Something typed elsewhere on the page stays through the creation.
    const name = page.getByRole('textbox', { name: 'Tên sản phẩm' })
    await name.fill('Kem dưỡng đã gắn thẻ')

    const field = tagField(page)
    await field.focus()
    await page.keyboard.press('ArrowDown')
    const list = page.getByRole('listbox', { name: 'Thẻ sản phẩm' })
    await expect(list).toContainText('Chưa có bản ghi nào.')
    await field.fill('Hàng mới')
    const create = page.getByRole('button', { name: 'Tạo “Hàng mới”' })
    await expect(create).toBeVisible()
    await evidence(page, info, 'create-1440')

    // Enter creates what is typed; the dialog opens with the name filled in.
    await page.keyboard.press('Enter')
    const dialog = tagDialog(page)
    await expect(dialog).toBeVisible()
    const tagName = dialog.getByRole('textbox', { name: 'Tên thẻ' })
    await expect(tagName).toHaveValue('Hàng mới')
    await expect(tagName).toBeFocused()

    // The tag rules hold, and the reason shows in the dialog.
    await tagName.fill('x'.repeat(31))
    await page.keyboard.press('Enter')
    await expect(dialog).toContainText('Tên thẻ tối đa 30 ký tự.')
    await evidence(page, info, 'refused-1440')
    await tagName.fill('Hàng mới')
    await page.keyboard.press('Enter')
    await expect(dialog).toBeHidden()
    await expect(chip(page, 'Hàng mới')).toBeVisible()
    await expect(field).toBeFocused()
    await expect(name).toHaveValue('Kem dưỡng đã gắn thẻ')

    // The same name again, in other letters, is refused: tags never repeat a name.
    await field.fill('HÀNG MỚI')
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('textbox', { name: 'Tên thẻ' }).press('Enter')
    await expect(dialog).toContainText('Đã có thẻ cùng tên, kể cả thẻ đã lưu trữ.')
    await dialog.getByRole('button', { name: 'Hủy' }).click()
    await expect(dialog).toBeHidden()

    await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await recordReady(page, 'Kem dưỡng đã gắn thẻ')
    await settled(page)
    await page.reload()
    await recordReady(page, 'Kem dưỡng đã gắn thẻ')
    await expect(chip(page, 'Hàng mới')).toBeVisible()
    await evidence(page, info, 'saved-1440')
  })

  test('whoever may not create a tag is offered none', async ({ page }) => {
    await signIn(page, 'thukho', `${T}/tag-cream`)
    await settled(page)
    await expect(page.getByRole('button', { name: /^Tạo “/ })).toHaveCount(0)
    // A warehouse operator does not edit the general fields, so the field is not open to them either.
    const field = tagField(page)
    if ((await field.count()) && (await field.isEditable())) {
      await field.fill('Thẻ lạ')
      await expect(page.getByRole('button', { name: 'Tạo “Thẻ lạ”' })).toHaveCount(0)
    }
  })
})

test.describe('phone', () => {
  test.use({ viewport: MOBILE, locale: 'vi-VN' })

  test('a tag is created and saved at 390 without the page scrolling sideways', async ({ page }, info) => {
    await signIn(page, 'admin', `${T}/tag-wash`)
    await recordReady(page, 'Sữa rửa mặt chưa gắn thẻ')
    await settled(page)
    const field = tagField(page)
    await field.scrollIntoViewIfNeeded()
    await field.click()
    await field.fill('Da dầu')
    await page.getByRole('button', { name: 'Tạo “Da dầu”' }).click()
    const dialog = tagDialog(page)
    await expect(dialog).toBeVisible()
    await fitsWidth(page)
    await evidence(page, info, 'dialog-390')
    await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(chip(page, 'Da dầu')).toBeVisible()
    await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await settled(page)
    await page.reload()
    await recordReady(page, 'Sữa rửa mặt chưa gắn thẻ')
    await expect(chip(page, 'Da dầu')).toBeVisible()
    await fitsWidth(page)
    await evidence(page, info, 'saved-390')
  })
})
