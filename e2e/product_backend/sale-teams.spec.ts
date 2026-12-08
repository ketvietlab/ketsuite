import type { Locator, Page } from '@playwright/test'
import { DESKTOP, expect, refusedAsEmpty, settled, signIn, test } from './support.js'

// D16 (Đội bán hàng), behind the sales gear: the list with its status facets and search, and the record
// modal that creates, edits, archives and restores a team. Every spec names its own teams, so they run
// in any order against the one server.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const TEAMS = '/admin/sales/teams'
const main = (page: Page) => page.locator('main')
const row = (page: Page, text: string | RegExp) => main(page).getByRole('row').filter({ hasText: text })
const status = (page: Page) => main(page).getByRole('navigation', { name: 'Trạng thái' })
const unique = (label: string) =>
  `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
/** Picks a record from a design-system relation picker by its field's name. */
const pick = async (scope: Locator, field: string, option: string, multiple = false) => {
  await scope.getByRole(multiple ? 'button' : 'combobox', { name: field, exact: true }).click()
  await scope.page().getByRole('option', { name: option, exact: true }).click()
}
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
  await signIn(page, 'admin', TEAMS)
  await settled(page)
  await expect(main(page).getByRole('heading', { level: 1, name: 'Đội bán hàng' })).toBeVisible()
}
const openCreate = async (page: Page) => {
  await main(page).getByRole('link', { name: 'Tạo đội', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Đội bán hàng mới' })
  await expect(dialog).toBeVisible()
  return dialog
}
const create = async (page: Page, name: string, target = '') => {
  const dialog = await openCreate(page)
  await dialog.getByLabel('Tên đội').fill(name)
  await pick(dialog, 'Trưởng đội', 'Quản trị sản phẩm')
  if (target) await dialog.getByLabel('Chỉ tiêu tháng').fill(target)
  await dialog.getByRole('button', { name: 'Tạo đội', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row(page, name)).toHaveCount(1)
}

test('the list names its columns and the status facets, and search narrows it', async ({ page }) => {
  await openList(page)
  const name = unique('Đội tìm')
  await create(page, name, '2000000')
  await expect(main(page).getByRole('columnheader')).toContainText(['Tên đội', 'Trưởng đội', 'Thành viên'])
  await expect(row(page, name)).toContainText('Quản trị sản phẩm')
  await expect(status(page).getByRole('link', { name: /^Đang dùng/ })).toBeVisible()
  await expect(status(page).getByRole('link', { name: /^Đã lưu trữ/ })).toBeVisible()
  await expect(status(page).getByRole('link', { name: /^Tất cả/ })).toBeVisible()
  // A search by name finds the team and hides the others.
  const search = main(page).getByRole('searchbox', { name: 'Tìm tên đội hoặc trưởng đội…' })
  await search.fill(name)
  await search.press('Enter')
  await expect(row(page, name)).toHaveCount(1)
  // A name nobody has shows the empty answer, in words.
  await search.fill(unique('Không có'))
  await search.press('Enter')
  await expect(main(page).getByText('Không có đội phù hợp', { exact: true })).toBeVisible()
  await expect(main(page).getByText('Thử tên khác hoặc đổi bộ lọc trạng thái.')).toBeVisible()
})

test('a team is created through the modal with its target, then edited', async ({ page }) => {
  await openList(page)
  const name = unique('Đội mới')
  await create(page, name, '5000000')
  await expect(row(page, name)).toContainText(/5\.000\.000/)
  // The name opens the modal on the record, in edit mode.
  await row(page, name).getByRole('link', { name, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Sửa đội bán hàng' })
  await expect(dialog.getByLabel('Tên đội')).toHaveValue(name)
  const renamed = `${name} B`
  await dialog.getByLabel('Tên đội').fill(renamed)
  await dialog.getByLabel('Chỉ tiêu tháng').fill('7000000')
  await dialog.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(row(page, renamed)).toContainText(/7\.000\.000/)
  await expect(main(page).getByRole('link', { name, exact: true })).toHaveCount(0)
})

test('a name the company already has, or one that is too long, is refused on its field', async ({ page }) => {
  await openList(page)
  const name = unique('Đội trùng')
  await create(page, name)
  const dialog = await openCreate(page)
  // The same name, whatever its case, is another team's.
  await dialog.getByLabel('Tên đội').fill(name.toUpperCase())
  await pick(dialog, 'Trưởng đội', 'Quản trị sản phẩm')
  await dialog.getByRole('button', { name: 'Tạo đội', exact: true }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Tên đội' })).toHaveAttribute('aria-invalid', 'true')
  await expect(dialog).toContainText('Đã có đội cùng tên trong công ty.')
  // The field stops at sixty characters: a sixty-first is not typed.
  const field = dialog.getByRole('textbox', { name: 'Tên đội' })
  await expect(field).toHaveAttribute('maxlength', '60')
  await field.fill('Đ'.repeat(61))
  await expect(field).toHaveValue('Đ'.repeat(60))
  await discard(page, dialog)
})

test('a blank name or a missing leader is refused before anything is saved', async ({ page }) => {
  await openList(page)
  const dialog = await openCreate(page)
  await dialog.getByRole('button', { name: 'Tạo đội', exact: true }).click()
  await expect(dialog).toBeVisible()
  await refusedAsEmpty(dialog.getByRole('textbox', { name: 'Tên đội' }))
  // A name without a leader is still refused, and nothing is made.
  const name = unique('Đội thiếu trưởng')
  await dialog.getByRole('textbox', { name: 'Tên đội' }).fill(name)
  await dialog.getByRole('button', { name: 'Tạo đội', exact: true }).click()
  await expect(dialog).toBeVisible()
  // The leader is what is refused: its required field, behind the picker, still has no value. Like the
  // name, it is the browser that refuses, so the check is the field's own validity.
  await refusedAsEmpty(dialog.locator('select[name="leaderId"]'))
  await discard(page, dialog)
  await expect(row(page, name)).toHaveCount(0)
})

test('an archived team leaves Đang dùng, shows under Đã lưu trữ and comes back when restored', async ({
  page,
}) => {
  await openList(page)
  const name = unique('Đội lưu trữ')
  await create(page, name)
  await row(page, name).getByRole('link', { name, exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Sửa đội bán hàng' })
  await dialog.getByRole('button', { name: 'Lưu trữ', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Lưu trữ' })
  await expect(confirm).toContainText('Lưu trữ đội này?')
  await confirm.getByRole('button', { name: 'Lưu trữ', exact: true }).click()
  // The modal stays on the team, now read-only, with Đã lưu trữ as its status.
  const archived = page.getByRole('dialog', { name: 'Thông tin đội' })
  await expect(archived).toContainText('Đã lưu trữ')
  await archived.getByRole('contentinfo').getByRole('button', { name: 'Đóng', exact: true }).click()
  await expect(archived).toHaveCount(0)
  await expect(row(page, name)).toHaveCount(0)
  await status(page)
    .getByRole('link', { name: /^Đã lưu trữ/ })
    .click()
  await expect(page).toHaveURL(/status=archived/)
  await expect(row(page, name)).toHaveCount(1)
  // Restoring is an archived team's way back; its row says it is archived.
  await row(page, name)
    .getByRole('link', { name: `${name} Đã lưu trữ`, exact: true })
    .click()
  await page
    .getByRole('dialog', { name: 'Thông tin đội' })
    .getByRole('button', { name: 'Khôi phục', exact: true })
    .click()
  const restore = page.getByRole('dialog', { name: 'Khôi phục' })
  await expect(restore).toContainText('Khôi phục đội này?')
  await restore.getByRole('button', { name: 'Khôi phục', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Sửa đội bán hàng' })
  await expect(edit.getByRole('button', { name: 'Lưu trữ', exact: true })).toBeVisible()
  await edit.getByRole('button', { name: 'Hủy', exact: true }).click()
  await expect(edit).toHaveCount(0)
  await status(page)
    .getByRole('link', { name: /^Đang dùng/ })
    .click()
  await expect(row(page, name)).toHaveCount(1)
})
