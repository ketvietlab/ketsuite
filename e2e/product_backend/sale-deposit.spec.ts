import { DESKTOP, addGridLine, expect, recordReady, saveGridLines, settled, signIn, test } from './support.js'
import type { Page } from '@playwright/test'
import { confirmQuotation, createCustomer, createQuotation, unique } from './sale-lists-support.js'

// The deposit dialog answers a press of "Thu đặt cọc" at once: every wrong control is named on its
// field together with the form notice. A seller only names the payment method (T-43): the journal and
// the receivable account are accounting's setup, so the dialog has no such control, and a method
// accounting has not set up says so and cannot be collected.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

/** A confirmed order of two boxes, as the administrator; returns the order page's path. */
async function confirmedOrder(page: Page) {
  const customer = unique('Khách đặt cọc')
  await signIn(page, 'admin', '/admin/partner/partners/new')
  await createCustomer(page, customer)
  await createQuotation(page, customer)
  const number = (await page.getByRole('heading', { level: 1 }).innerText()).trim()
  await addGridLine(page, { search: 'nuoc suoi loc', option: /^NSL Nước suối lốc/, quantity: '2' })
  await saveGridLines(page)
  await settled(page)
  await confirmQuotation(page)
  await expect(page).toHaveURL(/\/admin\/sales\/orders\/(?!new)[^/?]+/)
  await recordReady(page, number)
  return new URL(page.url()).pathname
}

test('collecting a deposit with 1000% names the value on the press, and the dialog has no account to pick', async ({
  page,
  ui,
}) => {
  // The refusal is the point of the test, so its notice is allowed on the last screen.
  ui.allow(/^last screen alert: /u, 'the refusal is the message')
  const path = await confirmedOrder(page)

  await page.goto(`${path}?dialog=deposit`)
  const dialog = page.getByRole('dialog', { name: 'Thu đặt cọc' })
  await expect(dialog).toBeVisible()
  // The method is the only choice about the money's destination; accounting fixed the rest.
  await expect(dialog.getByLabel('Phương thức')).toBeVisible()
  await expect(dialog.getByLabel('Tài khoản phải thu')).toHaveCount(0)
  await expect(dialog.getByLabel('Sổ thu tiền')).toHaveCount(0)
  await dialog.getByLabel('Giá trị').fill('1000')
  await dialog.getByRole('button', { name: 'Thu đặt cọc' }).click()

  await expect(dialog.getByText('Chưa lưu được')).toBeVisible()
  await expect(dialog.getByText('Giá trị phải từ 100 trở xuống.')).toBeVisible()
  await expect(dialog.getByLabel('Giá trị')).toHaveAttribute('aria-invalid', 'true')
})

test('a seller collects a deposit by transfer, and the card, not set up by accounting, cannot be used', async ({
  page,
  ui,
}) => {
  ui.allow(/^last screen alert: /u, 'the unconfigured notice is the message')
  const path = await confirmedOrder(page)

  // Another person signs in on the same browser.
  await page.context().clearCookies()
  // A seller holds no accounting right, yet the dialog opens and a ready method collects.
  await signIn(page, 'role-sales-representative', `${path}?dialog=deposit`)
  const dialog = page.getByRole('dialog', { name: 'Thu đặt cọc' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Phương thức').selectOption('card')
  await expect(dialog.getByText('Chưa thu được bằng Thẻ')).toBeVisible()
  await expect(dialog.getByText(/Kế toán chưa cấu hình phương thức này/u)).toBeVisible()
  await expect(dialog.getByLabel('Phương thức')).toHaveAttribute('aria-invalid', 'true')
  // The seller is not offered accounting's setup.
  await expect(dialog.getByRole('link', { name: 'Xem cấu hình' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Thu đặt cọc' })).toBeDisabled()

  await dialog.getByLabel('Phương thức').selectOption('transfer')
  await expect(dialog.getByText('Chưa thu được bằng Thẻ')).toHaveCount(0)
  await expect(dialog.getByLabel('Phương thức')).not.toHaveAttribute('aria-invalid', 'true')
  await dialog.getByLabel('Giá trị').fill('30')
  await dialog.getByRole('button', { name: 'Thu đặt cọc' }).click()
  await expect(page.getByRole('dialog', { name: 'Thu đặt cọc' })).toHaveCount(0)
  await expect(page.getByRole('table', { name: 'Tiền đặt cọc' }).getByRole('row')).toHaveCount(2)
})

test('accounting sees the unconfigured method with a way to the setup', async ({ page, ui }) => {
  ui.allow(/^last screen alert: /u, 'the unconfigured notice is the message')
  const path = await confirmedOrder(page)
  await page.context().clearCookies()
  await signIn(page, 'role-accountant', `${path}?dialog=deposit`)
  const dialog = page.getByRole('dialog', { name: 'Thu đặt cọc' })
  await dialog.getByLabel('Phương thức').selectOption('card')
  await expect(dialog.getByText(/chưa có sổ nhật ký và tài khoản/u)).toBeVisible()
  await expect(dialog.getByRole('link', { name: 'Xem cấu hình' })).toHaveAttribute(
    'href',
    /\/admin\/sales\/payment-methods/u,
  )
})
