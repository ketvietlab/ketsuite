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

// T-30 (owner 03-12-2026), on the Commerce deployment: a quotation's "Điều khoản thanh toán" offers
// only the terms the company has. A missing one is typed into the field and created there, in a
// small dialog asking its name and its days, and is chosen at once without losing what the
// quotation holds; the quotation then saves with it.

const recordPage = (page: Page) => page.locator('[data-ui="record-page"]')
// A single-value RelationSelect is a select-only combobox named by its label; its text is the chosen value.
const field = (page: Page, label: string) =>
  recordPage(page).getByRole('combobox', { name: label, exact: true })
const termMenu = (page: Page) => page.locator('[id$="paymentTermId-relation-menu"]')
// A saved quotation reads its term beside its label.
const savedTerm = (page: Page) =>
  recordPage(page)
    .locator('dt', { hasText: 'Điều khoản thanh toán' })
    .locator('xpath=following-sibling::dd[1]')
const termDialog = (page: Page) => page.getByRole('dialog', { name: 'Tạo điều khoản thanh toán' })

const chooseCustomer = async (page: Page) => {
  await field(page, 'Khách hàng').click()
  await page.keyboard.type('spa')
  await page
    .getByRole('option', { name: /Spa Hoa Mai/ })
    .first()
    .click()
  await expect(field(page, 'Khách hàng')).toHaveText(/Spa Hoa Mai/)
  await field(page, 'Kho hàng').click()
  await page
    .locator('[id$="warehouseId-relation-menu"]')
    .getByRole('option', { name: /Kho Hồ Chí Minh/ })
    .click()
}

const createTerm = async (page: Page, name: string, days: string, shot: () => Promise<void>) => {
  await field(page, 'Điều khoản thanh toán').click()
  await termMenu(page).getByRole('searchbox').fill(name)
  await page.getByRole('button', { name: `Tạo “${name}”` }).click()
  const dialog = termDialog(page)
  await expect(dialog).toBeVisible()
  // The dialog opens with the typed name, and asks for the days.
  await expect(dialog.getByRole('textbox', { name: 'Tên điều khoản' })).toHaveValue(name)
  await dialog.getByRole('textbox', { name: 'Trả hết sau (ngày)' }).fill(days)
  await shot()
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(dialog).toBeHidden()
}

// The same, by keyboard alone: the field opens on Enter with its search focused, Enter on a name
// nobody has opens the create dialog, Tab reaches the days, and Enter sends the dialog.
const createTermByKeyboard = async (page: Page, name: string, days: string, shot: () => Promise<void>) => {
  await field(page, 'Điều khoản thanh toán').focus()
  await page.keyboard.press('Enter')
  const search = termMenu(page).getByRole('searchbox')
  await expect(search).toBeFocused()
  // The field keeps the last search; select it so the name typed replaces it.
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.type(name)
  await expect(page.getByRole('button', { name: `Tạo “${name}”` })).toBeVisible()
  await page.keyboard.press('Enter')
  const dialog = termDialog(page)
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Tên điều khoản' })).toHaveValue(name)
  const daysBox = dialog.getByRole('textbox', { name: 'Trả hết sau (ngày)' })
  for (
    let step = 0;
    step < 4 && !(await daysBox.evaluate((node) => node === document.activeElement));
    step += 1
  )
    await page.keyboard.press('Tab')
  await expect(daysBox).toBeFocused()
  await page.keyboard.type(days)
  await shot()
  await page.keyboard.press('Enter')
  await expect(dialog).toBeHidden()
}

const savedWithTerm = async (page: Page, name: string) => {
  // The new term is chosen at once, and the customer picked before it stays.
  await expect(field(page, 'Điều khoản thanh toán')).toHaveText(new RegExp(name))
  await expect(field(page, 'Khách hàng')).toHaveText(/Spa Hoa Mai/)
  await recordPage(page).getByRole('button', { name: 'Tạo báo giá' }).click()
  await expect(page).toHaveURL(/\/admin\/sales\/quotations\/(?!new)[^/?]+/)
  await recordReady(page, /^S\d+/)
  await page.reload()
  await recordReady(page, /^S\d+/)
  await expect(savedTerm(page)).toHaveText(name)
}

test.describe('desktop', () => {
  test.use({ viewport: DESKTOP, locale: 'vi-VN' })

  test('a missing payment term is created in the quotation field and the quotation saves with it', async ({
    page,
  }, info) => {
    await signIn(page, 'admin', '/admin/sales/quotations/new')
    await recordReady(page, 'Tạo báo giá')
    await settled(page)
    await chooseCustomer(page)
    // An existing term is found by name, and a name nobody has is offered to create.
    await field(page, 'Điều khoản thanh toán').click()
    const search = termMenu(page).getByRole('searchbox')
    await search.fill('khi nhận')
    await expect(termMenu(page).getByRole('option', { name: /Thanh toán khi nhận hàng/ })).toBeVisible()
    await page.keyboard.press('Escape')
    await createTermByKeyboard(page, 'Trả sau 45 ngày', '45', () => evidence(page, info, 'dialog-1440'))
    await savedWithTerm(page, 'Trả sau 45 ngày')
  })
})

test.describe('phone', () => {
  test.use({ viewport: MOBILE, locale: 'vi-VN' })

  test('a payment term is created and the quotation saved at 390 without the page scrolling sideways', async ({
    page,
  }, info) => {
    await signIn(page, 'admin', '/admin/sales/quotations/new')
    await recordReady(page, 'Tạo báo giá')
    await settled(page)
    await chooseCustomer(page)
    await createTerm(page, 'Trả sau 20 ngày', '20', async () => {
      await fitsWidth(page)
      await evidence(page, info, 'dialog-390')
    })
    await savedWithTerm(page, 'Trả sau 20 ngày')
    await fitsWidth(page)
  })
})
