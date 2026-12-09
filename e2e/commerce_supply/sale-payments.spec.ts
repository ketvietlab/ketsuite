import type { Page } from '@playwright/test'
import { DESKTOP, expect, signIn, test } from '../product_backend/support.js'

const ORDER = '/admin/sales/orders/order-payments?tab=payments'
const QUEUE = '/admin/sales/payment-reconciliation'
const SALES = 'role-payments-sales'
const ACCOUNTING = 'role-payments-accounting'
const paymentTable = (page: Page) => page.getByRole('table', { name: 'Khoản thu của đơn' })
const paymentRow = (page: Page, reference: string) =>
  paymentTable(page).getByRole('row').filter({ hasText: reference })

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

async function ready(page: Page) {
  await page.waitForFunction(() => '__ketNavigation' in globalThis && Boolean(globalThis.__ketNavigation))
}

async function keepDocument(page: Page) {
  await page.evaluate(() => document.documentElement.setAttribute('data-payment-spec', 'same'))
}

async function sameDocument(page: Page) {
  await expect(page.locator('html')).toHaveAttribute('data-payment-spec', 'same')
}

function paymentDialog(page: Page, title: string) {
  return page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
}

async function collect(page: Page, amount: string, reference: string) {
  await page.getByRole('button', { name: 'Thu tiền', exact: true }).click()
  const dialog = paymentDialog(page, 'Thu tiền')
  await dialog.getByLabel('Tính theo').selectOption('amount')
  await dialog.getByRole('textbox', { name: 'Số tiền', exact: true }).fill(amount)
  await dialog.getByRole('combobox', { name: 'Phương thức', exact: true }).selectOption('transfer')
  await dialog.getByLabel('Chứng từ').fill(reference)
  await expect(dialog.getByLabel(/sổ nhật ký|tài khoản/i)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Thu tiền', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

test('Commerce records, cancels, reconciles and approves refunds with role and amount checks', async ({
  page,
  ui,
}) => {
  ui.allow(
    /^403 GET \/admin\/sales\/payment-reconciliation$/u,
    'the signed-in seller lacks reconciliation rights',
  )
  ui.allow(
    /^422 POST \/admin\/sales\/payment-reconciliation\/[^/]+\/reject(?:\?|$)/u,
    'the accountant cannot reject an already reconciled payment',
  )
  await signIn(page, SALES, ORDER)
  await ready(page)
  await expect(page.getByRole('link', { name: 'Thanh toán', exact: true })).toBeVisible()
  expect(await page.evaluate(async (url) => (await fetch(url)).status, QUEUE)).toBe(403)
  await keepDocument(page)
  await collect(page, '100000', 'payment-original')
  await expect(paymentRow(page, 'payment-original')).toContainText('Đã ghi nhận')
  await collect(page, '20000', 'payment-cancel')
  await paymentRow(page, 'payment-cancel').getByRole('button', { name: 'Huỷ khoản thanh toán' }).click()
  const cancellation = paymentDialog(page, 'Huỷ khoản thanh toán')
  await cancellation.getByLabel('Lý do').fill('Chuyển nhầm')
  await cancellation.getByRole('button', { name: 'Huỷ khoản thanh toán' }).click()
  await expect(paymentRow(page, 'payment-cancel')).toContainText('Đã huỷ')
  await expect(paymentRow(page, 'payment-cancel')).toContainText('Chuyển nhầm')

  await page.getByRole('button', { name: 'Hoàn tiền', exact: true }).click()
  const refund = paymentDialog(page, 'Hoàn tiền / hoàn cọc')
  await refund.getByLabel('Số tiền hoàn').fill('100001')
  await refund.getByLabel('Lý do').fill('Hoàn cọc theo đề nghị')
  await refund.getByRole('button', { name: 'Gửi chờ duyệt' }).click()
  await expect(refund.getByText('Số tiền hoàn vượt phần còn lại của khoản gốc.')).toBeVisible()
  await expect(refund.getByLabel('Lý do')).toHaveValue('Hoàn cọc theo đề nghị')
  await sameDocument(page)
  await refund.getByLabel('Số tiền hoàn').fill('10000')
  await refund.getByRole('button', { name: 'Gửi chờ duyệt' }).click()
  await expect(refund).toHaveCount(0)
  await expect(paymentTable(page)).toContainText('Chưa ghi nhận, chờ duyệt')
  await expect(paymentTable(page).getByRole('button', { name: 'Duyệt hoàn tiền' })).toHaveCount(0)
  await collect(page, '15000', 'payment-reject')
  await sameDocument(page)

  await page.context().clearCookies()
  await signIn(page, ACCOUNTING, QUEUE)
  await ready(page)
  await keepDocument(page)
  const queue = page.getByRole('table', { name: 'Chờ đối soát' })
  const original = queue.getByRole('row').filter({ hasText: 'payment-original' })
  await expect(original).toBeVisible()
  await expect(queue.getByRole('row').filter({ hasText: 'payment-cancel' })).toHaveCount(0)
  const rejectPath = await original.getByRole('link', { name: 'Từ chối' }).getAttribute('href')
  await original.getByRole('button', { name: 'Đối soát', exact: true }).click()
  await expect(original).toHaveCount(0)
  await sameDocument(page)
  expect(rejectPath).toBeTruthy()
  const staleRejection = await page.evaluate(async (url) => {
    const response = await fetch(url, {
      method: 'POST',
      body: new URLSearchParams({ reason: 'Sai lệch sao kê' }),
    })
    return response.status
  }, rejectPath!)
  expect(staleRejection).toBe(422)

  const rejected = queue.getByRole('row').filter({ hasText: 'payment-reject' })
  await rejected.getByRole('link', { name: 'Từ chối' }).click()
  await page.getByLabel('Lý do').fill('Sai lệch sao kê')
  await keepDocument(page)
  await page.getByRole('button', { name: 'Từ chối', exact: true }).click()
  await expect(page.getByRole('status').getByText('Đã đối soát hết')).toBeVisible()
  await sameDocument(page)

  await page.goto(ORDER)
  await ready(page)
  await keepDocument(page)
  await expect(paymentRow(page, 'payment-original').filter({ hasText: 'Đã đối soát' })).toBeVisible()
  await expect(paymentRow(page, 'payment-reject')).toContainText('Đã huỷ')
  await expect(paymentRow(page, 'payment-reject')).toContainText('Sai lệch sao kê')
  await paymentTable(page).getByRole('button', { name: 'Duyệt hoàn tiền' }).click()
  const approval = paymentDialog(page, 'Duyệt hoàn tiền')
  await approval.getByRole('button', { name: 'Duyệt hoàn tiền' }).click()
  await expect(approval).toHaveCount(0)
  await expect(paymentTable(page).getByRole('row').filter({ hasText: 'Hoàn tiền' })).toContainText(
    'Đã ghi nhận',
  )
  await expect(paymentTable(page)).not.toContainText('Chưa ghi nhận, chờ duyệt')
  await expect(page.getByText(/90[.\s]000\s*₫/).first()).toBeVisible()
  await sameDocument(page)
})
