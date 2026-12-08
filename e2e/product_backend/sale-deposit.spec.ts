import { DESKTOP, addGridLine, expect, recordReady, saveGridLines, settled, signIn, test } from './support.js'
import { confirmQuotation, createCustomer, createQuotation, unique } from './sale-lists-support.js'

// The deposit dialog answers a press of "Thu đặt cọc" at once: every wrong control is named on its
// field together with the form notice, including a required choice nobody made. Before, the browser's
// own `required` bubble swallowed the submit until the receivable account was picked.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

test('collecting a deposit with 1000% and no receivable account names every error on the press', async ({
  page,
  ui,
}) => {
  // The refusal is the point of the test, so its notice is allowed on the last screen.
  ui.allow(/^last screen alert: /u, 'the refusal is the message')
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

  await page.goto(`${new URL(page.url()).pathname}?dialog=deposit`)
  const dialog = page.getByRole('dialog', { name: 'Thu đặt cọc' })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel('Giá trị').fill('1000')
  await dialog.getByRole('button', { name: 'Thu đặt cọc' }).click()

  // The press is answered: the notice, the value's own error and the missing choice.
  await expect(dialog.getByText('Chưa lưu được')).toBeVisible()
  await expect(dialog.getByText('Giá trị phải từ 100 trở xuống.')).toBeVisible()
  await expect(dialog.getByText('Trường này là bắt buộc.').first()).toBeVisible()
  await expect(dialog.getByLabel('Giá trị')).toHaveAttribute('aria-invalid', 'true')
})
