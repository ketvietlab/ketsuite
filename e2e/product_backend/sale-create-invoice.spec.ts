import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { DESKTOP, expect, post, settled, signIn, test } from './support.js'

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

type Row = Record<string, unknown>

async function call(page: Page, name: string, input: Row): Promise<Row> {
  const answer = await post(page, `/_ket/fn/${name}`, input)
  const body = answer.body as Row
  const value = (body?.value ?? body) as Row
  expect(answer.status, `${name}: ${JSON.stringify(body)}`).toBe(200)
  expect(value?.ok, `${name}: ${JSON.stringify(body)}`).not.toBe(false)
  return value
}

test('a seller invoices part of an order and posting applies its deposit', async ({ page }) => {
  const orderId = `invoice-order-${randomUUID()}`
  const path = `/admin/sales/orders/${encodeURIComponent(orderId)}`
  await signIn(page, 'role-sales-manager', '/admin/sales')
  await call(page, 'sale.createOrder', { id: orderId, partnerId: 'spa-customer', warehouseId: 'wh-main' })
  await call(page, 'sale.addLine', {
    id: `${orderId}:line`,
    orderId,
    name: 'Dịch vụ theo đơn',
    productUomQty: '2',
    priceUnit: '500000',
  })
  await call(page, 'sale.confirmOrder', { id: orderId })
  await page.context().clearCookies()
  await signIn(page, 'role-sales-representative', path)
  const depositId = `${orderId}:deposit`
  await call(page, 'sale.collectDeposit', { id: depositId, orderId, method: 'transfer', amount: '300000' })
  expect((await call(page, 'sale.getOrder', { id: orderId })).invoices).toEqual([])

  await page.getByRole('button', { name: 'Tạo hoá đơn', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Tạo hoá đơn' })
  const grid = dialog.getByRole('grid', { name: 'Số lượng lập hoá đơn' })
  await expect(grid).toBeVisible()
  await settled(page)
  await expect(dialog.getByText('Sổ nhật ký và tài khoản do kế toán cấu hình')).toBeVisible()
  for (const name of ['Sổ nhật ký', 'Tài khoản doanh thu', 'Tài khoản phải thu', 'Tài khoản thuế'])
    await expect(dialog.getByLabel(name, { exact: true })).toHaveCount(0)
  await expect(dialog.getByLabel('Ngày hoá đơn', { exact: true })).toBeVisible()
  const quantity = grid.getByRole('row').filter({ hasText: 'Dịch vụ theo đơn' }).getByRole('gridcell').nth(3)
  for (const value of ['3', '1']) {
    await quantity.dblclick()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type(value)
    await page.keyboard.press('Enter')
    if (value === '3') await expect(quantity).toHaveAttribute('aria-invalid', 'true')
  }
  await dialog.getByRole('button', { name: 'Tạo hoá đơn' }).click()
  await expect(dialog).toHaveCount(0)
  const order = await call(page, 'sale.getOrder', { id: orderId })
  const [invoice] = order.invoices as Row[]
  expect(invoice).toMatchObject({ state: 'draft', amountTotal: '500000' })
  expect((order.lines as Row[])[0]).toMatchObject({ qtyInvoiced: '1', qtyToInvoice: '1' })
  expect(order.deposits).toMatchObject([{ id: depositId, unapplied: '300000' }])

  const id = String(invoice!.id)
  const invoicePath = `/admin/sales/invoices/${encodeURIComponent(id)}`
  await page.goto(path)
  const invoiceLinks = page.locator(`a[href^="${invoicePath}?"]`)
  await expect(invoiceLinks).toHaveCount(2)
  await invoiceLinks.first().click()
  await expect(page).toHaveURL((url) => url.pathname === invoicePath)
  await expect(page.getByRole('cell', { name: 'Dịch vụ theo đơn' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Mở bên Kế toán' })).toHaveCount(0)
  await page.getByRole('link', { name: /^Thanh toán/ }).click()
  await expect(page.getByText('Chưa có khoản thu áp vào hoá đơn này', { exact: true })).toBeVisible()

  await page.context().clearCookies()
  await signIn(page, 'role-accountant', path)
  const draft = await call(page, 'account.getMove', { id })
  expect(draft.journalId).toBe('jr-sales')
  expect(draft.lines).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ accountId: 'acc-511', quantity: '1' }),
      expect.objectContaining({ id: `${id}:counterpart`, accountId: 'acc-131', amountResidual: '500000' }),
    ]),
  )
  await call(page, 'account.postMove', { id })
  const posted = await call(page, 'account.getMove', { id })
  expect(posted.state).toBe('posted')
  expect((posted.lines as Row[]).find((line) => line.id === `${id}:counterpart`)?.amountResidual).toBe(
    '200000',
  )
  expect((await call(page, 'sale.getOrder', { id: orderId })).deposits).toMatchObject([
    { id: depositId, unapplied: '0' },
  ])

  await page.context().clearCookies()
  await signIn(page, 'role-sales-representative', `${invoicePath}?section=payments`)
  await expect(page.getByRole('cell', { name: /300[.\s]000/ })).toBeVisible()
})
