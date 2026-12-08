import type { Locator, Page } from '@playwright/test'
import { DESKTOP, expect, refusedAsEmpty, settled, signIn, test } from './support.js'

// D15 (Thẻ bán hàng), behind the sales gear: the list with its status facets and search, and the record
// modal that creates, renames, archives and restores a tag. Every spec names its own tags, so they run
// in any order against the one server.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const TAGS = '/admin/sales/tags'
const main = (page: Page) => page.locator('main')
const row = (page: Page, text: string | RegExp) => main(page).getByRole('row').filter({ hasText: text })
const status = (page: Page) => main(page).getByRole('navigation', { name: 'Trạng thái' })
// A tag name has at most 30 characters.
const unique = (label: string) => `${label} ${Math.random().toString(36).slice(2, 10)}`
/** Leaves a modal whose form was typed in: the modal asks before it drops the typing. */
const discard = async (page: Page, dialog: Locator) => {
  await dialog.getByRole('button', { name: 'Hủy', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Bỏ các thay đổi chưa lưu?' })
    .getByRole('button', { name: 'Bỏ nội dung', exact: true })
    .click()
  await expect(dialog).toHaveCount(0)
}
const openList = async (page: Page) => {
  await signIn(page, 'admin', TAGS)
  await settled(page)
  await expect(main(page).getByRole('heading', { level: 1, name: 'Thẻ bán hàng' })).toBeVisible()
}
const openCreate = async (page: Page) => {
  await main(page).getByRole('link', { name: 'Tạo thẻ', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Thẻ bán hàng mới' })
  await expect(dialog).toBeVisible()
  return dialog
}
const create = async (page: Page, name: string) => {
  const dialog = await openCreate(page)
  await dialog.getByRole('textbox', { name: 'Tên thẻ' }).fill(name)
  await dialog.getByRole('button', { name: 'Tạo thẻ', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row(page, name)).toHaveCount(1)
}

test('the list names its columns and the status facets, and search narrows it', async ({ page }) => {
  await openList(page)
  const name = unique('Thẻ tìm')
  await create(page, name)
  await expect(main(page).getByRole('columnheader')).toContainText(['Tên thẻ', 'Báo giá và đơn'])
  // A new tag is on no quotation yet.
  await expect(row(page, name)).toContainText('0')
  await expect(status(page).getByRole('link', { name: /^Đang dùng/ })).toBeVisible()
  await expect(status(page).getByRole('link', { name: /^Đã lưu trữ/ })).toBeVisible()
  await expect(status(page).getByRole('link', { name: /^Tất cả/ })).toBeVisible()
  const search = main(page).getByRole('searchbox', { name: 'Tìm tên thẻ…' })
  await search.fill(name)
  await search.press('Enter')
  await expect(row(page, name)).toHaveCount(1)
  // A name nobody has shows the empty answer, in words.
  await search.fill(unique('Không có'))
  await search.press('Enter')
  await expect(main(page).getByText('Không có thẻ phù hợp', { exact: true })).toBeVisible()
  await expect(main(page).getByText('Thử tên khác hoặc đổi bộ lọc trạng thái.')).toBeVisible()
})

test('a tag is created through the modal, then renamed', async ({ page }) => {
  await openList(page)
  const name = unique('Thẻ mới')
  await create(page, name)
  await row(page, name).getByRole('link', { name, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Sửa thẻ bán hàng' })
  await expect(dialog.getByRole('textbox', { name: 'Tên thẻ' })).toHaveValue(name)
  const renamed = unique('Thẻ đổi')
  await dialog.getByRole('textbox', { name: 'Tên thẻ' }).fill(renamed)
  await dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row(page, renamed)).toHaveCount(1)
  await expect(main(page).getByRole('link', { name, exact: true })).toHaveCount(0)
})

test('a name the company already has, or one that is too long, is refused on its field', async ({ page }) => {
  await openList(page)
  const name = unique('Thẻ trùng')
  await create(page, name)
  const dialog = await openCreate(page)
  const field = dialog.getByRole('textbox', { name: 'Tên thẻ' })
  // The same name, whatever its case, is another tag's.
  await field.fill(name.toUpperCase())
  await dialog.getByRole('button', { name: 'Tạo thẻ', exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(dialog).toContainText('Đã có thẻ cùng tên trong công ty.')
  // The field stops at thirty characters: a thirty-first is not typed.
  await expect(field).toHaveAttribute('maxlength', '30')
  await field.fill('T'.repeat(31))
  await expect(field).toHaveValue('T'.repeat(30))
  await discard(page, dialog)
})

test('a blank name is refused before anything is saved', async ({ page }) => {
  await openList(page)
  const dialog = await openCreate(page)
  await dialog.getByRole('button', { name: 'Tạo thẻ', exact: true }).click()
  await expect(dialog).toBeVisible()
  await refusedAsEmpty(dialog.getByRole('textbox', { name: 'Tên thẻ' }))
  await dialog.getByRole('button', { name: 'Hủy', exact: true }).click()
  await expect(dialog).toHaveCount(0)
})

test('an archived tag leaves Đang dùng, shows under Đã lưu trữ and comes back when restored', async ({
  page,
}) => {
  await openList(page)
  const name = unique('Thẻ lưu trữ')
  await create(page, name)
  await row(page, name).getByRole('link', { name, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Sửa thẻ bán hàng' })
  await dialog.getByRole('button', { name: 'Lưu trữ', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Lưu trữ' })
  await expect(confirm).toContainText('Lưu trữ thẻ này?')
  await confirm.getByRole('button', { name: 'Lưu trữ', exact: true }).click()
  // The modal stays on the tag, now read-only, with Đã lưu trữ as its status.
  const archived = page.getByRole('dialog', { name: 'Thông tin thẻ' })
  await expect(archived).toContainText('Đã lưu trữ')
  await archived.getByRole('contentinfo').getByRole('button', { name: 'Đóng', exact: true }).click()
  await expect(archived).toHaveCount(0)
  await expect(row(page, name)).toHaveCount(0)
  await status(page)
    .getByRole('link', { name: /^Đã lưu trữ/ })
    .click()
  await expect(page).toHaveURL(/status=archived/)
  await expect(row(page, name)).toHaveCount(1)
  // Restoring is an archived tag's way back; its row says it is archived.
  await row(page, name)
    .getByRole('link', { name: `${name} Đã lưu trữ`, exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Thông tin thẻ' })
    .getByRole('button', { name: 'Khôi phục', exact: true })
    .click()
  const restore = page.getByRole('dialog', { name: 'Khôi phục' })
  await expect(restore).toContainText('Khôi phục thẻ này')
  await restore.getByRole('button', { name: 'Khôi phục', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Sửa thẻ bán hàng' })
  await expect(edit.getByRole('button', { name: 'Lưu trữ', exact: true })).toBeVisible()
  await edit.getByRole('button', { name: 'Hủy', exact: true }).click()
  await expect(edit).toHaveCount(0)
  await status(page)
    .getByRole('link', { name: /^Đang dùng/ })
    .click()
  await expect(row(page, name)).toHaveCount(1)
})
