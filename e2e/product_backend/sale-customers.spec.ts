import type { Page } from '@playwright/test'
import { createCustomer, unique } from './sale-lists-support.js'
import { DESKTOP, expect, refusedAsEmpty, settled, signIn, test } from './support.js'

// Customers are partners holding the customer role: a list, a create page and the record's own page.
// Every spec makes its own, named after the run, so the specs run in any order against one server.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const PARTNERS = '/admin/partner/partners'
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })

test('the list finds a new customer by name and opens its record', async ({ page }) => {
  const name = unique('Khách danh sách')
  await signIn(page, 'admin', `${PARTNERS}/new`)
  await createCustomer(page, name, { 'Điện thoại': '0901234567' })

  await page.goto(PARTNERS)
  await settled(page)
  await page.getByRole('searchbox', { name: 'Tìm và lọc đối tác' }).fill(name)
  await page.keyboard.press('Enter')
  const rows = page.getByRole('row').filter({ hasText: name })
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('Tổ chức')
  await expect(rows.first()).toContainText('+84901234567')
  // Nothing else matches this name, so the list holds just that row besides its header.
  await expect(page.getByRole('row')).toHaveCount(2)

  await rows.first().getByRole('link', { name }).click()
  await expect(page).toHaveURL(/\/admin\/partner\/partners\/(?!new)[^/?]+/)
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  await expect(field(page, 'Điện thoại')).toHaveValue('+84901234567')
})

test('a search that matches nobody leaves the list without rows', async ({ page }) => {
  await signIn(page, 'admin', PARTNERS)
  await settled(page)
  await page.getByRole('searchbox', { name: 'Tìm và lọc đối tác' }).fill(unique('Không ai tên này'))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row')).toHaveCount(0)
  await expect(page.getByRole('main')).toContainText('Chưa có đối tác nào')
  await expect(page.getByRole('main')).toContainText('0 đối tác')
})

test('the create page refuses an empty name and a malformed email before saving', async ({ page }) => {
  await signIn(page, 'admin', `${PARTNERS}/new`)
  await settled(page)
  await page.getByRole('button', { name: 'Tạo đối tác' }).click()
  await refusedAsEmpty(field(page, 'Tên'))
  await expect(page).toHaveURL(/\/partners\/new/)

  await field(page, 'Tên').fill(unique('Khách email sai'))
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill('khong-phai-email')
  await page.getByRole('button', { name: 'Tạo đối tác' }).click()
  await expect
    .poll(() =>
      page
        .getByRole('textbox', { name: 'Email', exact: true })
        .evaluate((element) => (element as HTMLInputElement).validity.typeMismatch),
    )
    .toBe(true)
  await expect(page).toHaveURL(/\/partners\/new/)
})

test('a customer is edited on its record and the list shows the change', async ({ page }) => {
  const name = unique('Khách sửa')
  const renamed = `${name} đổi tên`
  await signIn(page, 'admin', `${PARTNERS}/new`)
  // Created with an email: a partner saved with no contact data holds no consent to keep one added later.
  await createCustomer(page, name, { Email: 'cu@khach.example' })

  await field(page, 'Tên').fill(renamed)
  await field(page, 'Email').fill('sua@khach.example')
  // The form posts and the page comes back on the record: wait for that answer before reading it again.
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' &&
      new URL(response.url()).pathname === new URL(page.url()).pathname,
  )
  await page.getByRole('button', { name: 'Lưu thông tin' }).click()
  await saved
  await expect(page.getByRole('heading', { level: 1, name: renamed })).toBeVisible()

  await page.reload()
  await settled(page)
  await expect(field(page, 'Tên')).toHaveValue(renamed)
  await expect(field(page, 'Email')).toHaveValue('sua@khach.example')

  await page.goto(PARTNERS)
  await settled(page)
  await page.getByRole('searchbox', { name: 'Tìm và lọc đối tác' }).fill(renamed)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('row').filter({ hasText: renamed })).toHaveCount(1)
  await expect(page.getByRole('row').filter({ hasText: renamed })).toContainText('sua@khach.example')
})

test('a name of only spaces passes the browser and the server answers in Vietnamese', async ({
  page,
  ui,
}) => {
  ui.allow(/alert: Tên: /u, 'the blank name is refused on purpose')
  await signIn(page, 'admin', `${PARTNERS}/new`)
  await settled(page)
  await field(page, 'Tên').fill('   ')
  await page.getByRole('button', { name: 'Tạo đối tác' }).click()
  await expect(page.getByRole('alert')).toContainText('Tên: Trường này là bắt buộc.')
  await expect(page.getByRole('alert')).not.toContainText('name:')
  await expect(page).toHaveURL(/\/partners\/new/)
  // Nothing was saved: the list holds no partner with that name.
  await page.goto(PARTNERS)
  await settled(page)
  await expect(page.getByRole('link', { name: 'Tạo đối tác' })).toBeVisible()
})
