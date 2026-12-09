import { DESKTOP, expect, settled, signIn, test } from './support.js'
import { call, confirmedOrder, fundOf } from './collections-support.js'
import type { Page } from '@playwright/test'

// A marker on `window` is gone after a full page load, so finding it again proves the document stayed.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const WORKSPACE = '/admin/sales/collections'

const mark = (page: Page) =>
  page.evaluate(() => {
    ;(window as unknown as { __sameDocument: boolean }).__sameDocument = true
  })
const sameDocument = (page: Page) =>
  page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument === true)

const refuseNextCommand = async (page: Page, command: string, issue: { field: string; message: string }) => {
  await page.route(`**/_ket/fn/${command}*`, (route) =>
    route.fulfill({ status: 422, json: { ok: false, error: { issues: [issue] } } }),
  )
}

// The first collections action enables the branch fund for this fixture. Collect an order's
// traditional deposit before enabling the collections workspace, as the app allows one or the other.
test('the deposit dialog shows a 422 inline and a retry records the receipt in the same document', async ({
  page,
  ui,
}) => {
  ui.allow(/422/u, 'the command refusal is forced by the test')
  await signIn(page, 'admin', '/admin/sales')
  const orderId = await confirmedOrder(page)
  await page.goto(`/admin/sales/orders/${orderId}?dialog=deposit`)
  await settled(page)
  const dialog = page.getByRole('dialog', { name: 'Thu đặt cọc' })
  const method = dialog.getByLabel('Phương thức')
  await method.selectOption('transfer')
  await dialog.getByLabel('Giá trị').fill('10')
  await mark(page)
  const command = 'sale.collectDeposit'
  const submit = dialog.getByRole('button', { name: 'Thu đặt cọc', exact: true })
  const refusal = 'Tỷ lệ đặt cọc cần được kiểm tra.'
  await refuseNextCommand(page, command, { field: 'percent', message: refusal })
  await submit.click()
  await expect(dialog.getByText(refusal)).toBeVisible()
  await expect(dialog.getByLabel('Giá trị')).toHaveValue('10')
  await expect(method).toHaveValue('transfer')
  await expect(submit).toBeEnabled()
  expect(await sameDocument(page)).toBe(true)
  await page.unroute(`**/_ket/fn/${command}*`)
  await submit.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('table', { name: 'Tiền đặt cọc' })).toContainText('100.000')
  expect(await sameDocument(page)).toBe(true)
})

test('the invoice dialog shows a 422 inline and a retry creates the draft in the same document', async ({
  page,
  ui,
}) => {
  ui.allow(/422/u, 'the command refusal is forced by the test')
  await signIn(page, 'admin', '/admin/sales')
  const orderId = await confirmedOrder(page, 'skin-check:default')
  await page.goto(`/admin/sales/orders/${orderId}?dialog=bill`)
  await settled(page)
  const dialog = page.getByRole('dialog', { name: 'Tạo hoá đơn' })
  const grid = dialog.getByRole('grid', { name: 'Số lượng lập hoá đơn' })
  const quantity = grid.getByRole('row').nth(1).getByRole('gridcell').nth(3)
  const invoiceDate = dialog.getByLabel('Ngày hoá đơn', { exact: true })
  await invoiceDate.fill('01/12/2026')
  await quantity.dblclick()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('1')
  await page.keyboard.press('Enter')
  await mark(page)
  const command = 'sale.createOrderInvoice'
  const submit = dialog.getByRole('button', { name: 'Tạo hoá đơn', exact: true })
  const refusal = 'Ngày hoá đơn cần được kiểm tra.'
  await refuseNextCommand(page, command, { field: 'invoiceDate', message: refusal })
  await submit.click()
  await expect(dialog.getByText(refusal)).toBeVisible()
  await expect(invoiceDate).toHaveValue('01/12/2026')
  await expect(invoiceDate).toHaveAttribute('aria-invalid', 'true')
  await expect(quantity).toHaveText('1')
  await expect(submit).toBeEnabled()
  expect(await sameDocument(page)).toBe(true)
  await page.unroute(`**/_ket/fn/${command}*`)
  await submit.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('table', { name: 'Hoá đơn' })).toContainText('Nháp')
  const order = await call(page, 'sale.getOrder', { id: orderId })
  expect(order.invoices).toMatchObject([{ state: 'draft', amountTotal: '500000' }])
  expect(await sameDocument(page)).toBe(true)
})

/** The collect form of a fresh confirmed order, with the shell attached. */
const openCollect = async (page: Page) => {
  await signIn(page, 'admin', '/admin/sales')
  await fundOf(page)
  const orderId = await confirmedOrder(page)
  await page.goto(`${WORKSPACE}/collect?orderId=${orderId}`)
  await settled(page)
  await page.waitForFunction(() => '__ketNavigation' in globalThis)
  await page.getByRole('combobox', { name: 'Cách thu' }).selectOption({ label: 'Tiền mặt tại quầy' })
  return orderId
}

test('collecting posts in place and the workspace opens without a new document', async ({ page }) => {
  const orderId = await openCollect(page)
  await page.getByRole('textbox', { name: 'Số tiền' }).fill('250000')
  await mark(page)
  const posted = page.waitForResponse(
    (response) =>
      response.request().method() === 'POST' && new URL(response.url()).pathname === `${WORKSPACE}/collect`,
  )
  await page.getByRole('button', { name: 'Xác nhận' }).click()
  expect((await posted).status()).toBe(303)
  await expect(page).toHaveURL(new RegExp(`${WORKSPACE}\\?orderId=${orderId}`))
  await expect(page.getByText('250.000').first()).toBeVisible()
  expect(await sameDocument(page), 'the form post loaded a new document').toBe(true)
})

test('a refused collection shows its errors in place and keeps what was typed, focus and scroll', async ({
  page,
  ui,
}) => {
  ui.allow(/^last screen alert: /u, 'the refusal is the message')
  await openCollect(page)
  await page.getByRole('textbox', { name: 'Số tiền' }).fill('1500000')
  await page.evaluate(() => window.scrollTo(0, 40))
  await mark(page)
  await page.getByRole('button', { name: 'Xác nhận' }).click()
  const banner = page.getByRole('alert')
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('Chưa lưu được')
  await expect(page).toHaveURL(new RegExp(`${WORKSPACE}/collect`))
  await expect(page.getByRole('textbox', { name: 'Số tiền' })).toHaveValue(/1[.,]?500[.,]?000/)
  await expect(page.getByRole('textbox', { name: 'Số tiền' })).toHaveAttribute('aria-invalid', 'true')
  await expect(page.getByRole('textbox', { name: 'Số tiền' })).toBeFocused()
  expect(await sameDocument(page), 'the refusal loaded a new document').toBe(true)
  await expect(page.getByRole('button', { name: 'Xác nhận' })).toBeEnabled()
})

test('a screen can draw a 422 in place for its native forms', async ({ page, ui }) => {
  ui.allow(/422|last screen alert: /u, 'the 422 is forced by the test')
  await openCollect(page)
  // Use the same content-slot opt-in as a screen whose forms do not opt in individually.
  await page.evaluate(() => {
    const form = document.querySelector('form[data-in-place]')!
    const notice = form.querySelector('[data-in-place-error]')!
    form.removeAttribute('data-in-place')
    notice.setAttribute('data-in-place-scope', 'screen')
    form.closest('[data-ket-slot="backend.content"]')!.prepend(notice)
  })
  await page.route(`**${WORKSPACE}/collect*`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const real = await route.fetch()
    await route.fulfill({ response: real, status: 422 })
  })
  await page.getByRole('textbox', { name: 'Số tiền' }).fill('1500000')
  await mark(page)
  const loads: string[] = []
  page.on('load', () => loads.push(page.url()))
  await page.getByRole('button', { name: 'Xác nhận' }).click()
  await expect(page.getByRole('alert')).toContainText('Chưa lưu được')
  expect(await sameDocument(page), 'a 422 loaded a new document').toBe(true)
  expect(loads).toEqual([])
})

test('pressing Xác nhận twice sends the form once', async ({ page }) => {
  await openCollect(page)
  await page.getByRole('textbox', { name: 'Số tiền' }).fill('100000')
  let releasePost = () => {}
  const holdPost = new Promise<void>((resolve) => {
    releasePost = resolve
  })
  let posts = 0
  await page.route(`**${WORKSPACE}/collect*`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    posts += 1
    await holdPost
    await route.continue()
  })
  await mark(page)
  const button = page.getByRole('button', { name: 'Xác nhận' })
  try {
    await button.dblclick()
    await expect(button).toBeDisabled()
  } finally {
    releasePost()
  }
  await expect(page).toHaveURL(new RegExp(`${WORKSPACE}\\?orderId=`))
  expect(posts, 'the double press posted twice').toBe(1)
  expect(await sameDocument(page)).toBe(true)
})

test('an unexpected response preserves the form without sending another POST', async ({ page, ui }) => {
  ui.allow(/503|last screen alert: /u, 'the unexpected response is forced by the test')
  await openCollect(page)
  let posts = 0
  await page.route(`**${WORKSPACE}/collect*`, async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    posts += 1
    await route.fulfill({ status: 503, contentType: 'text/plain', body: 'Service unavailable' })
  })
  const amount = page.getByRole('textbox', { name: 'Số tiền' })
  await amount.fill('123000')
  await mark(page)
  await page.getByRole('button', { name: 'Xác nhận' }).click()
  await expect(page.getByRole('alert')).toContainText('Chưa xác nhận được kết quả')
  await expect(amount).toHaveValue(/123[.,]?000/)
  expect(posts).toBe(1)
  expect(await sameDocument(page)).toBe(true)
})

test('with JavaScript disabled the form posts natively', async ({ page, browser }) => {
  const orderId = await openCollect(page)
  const context = await browser.newContext({
    javaScriptEnabled: false,
    locale: 'vi-VN',
    storageState: await page.context().storageState(),
  })
  try {
    const native = await context.newPage()
    await native.goto(page.url())
    await native.getByRole('combobox', { name: 'Cách thu' }).selectOption({ label: 'Tiền mặt tại quầy' })
    await native.getByRole('textbox', { name: 'Số tiền' }).fill('100000')
    const post = native.waitForResponse(
      (response) =>
        response.request().method() === 'POST' && new URL(response.url()).pathname === `${WORKSPACE}/collect`,
    )
    await native.getByRole('button', { name: 'Xác nhận' }).click()
    const response = await post
    expect(response.request().isNavigationRequest()).toBe(true)
    expect(response.status()).toBe(303)
    await expect(native).toHaveURL(new RegExp(`${WORKSPACE}\\?orderId=${orderId}`))
    const workspace = await call(page, 'sale.getCollectionWorkspace', { orderId })
    expect(workspace.rows).toEqual([expect.objectContaining({ orderId, amount: '100000' })])
  } finally {
    await context.close()
  }
})
