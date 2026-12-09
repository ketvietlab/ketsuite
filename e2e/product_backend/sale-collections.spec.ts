import { DESKTOP, expect, post, settled, signIn, test } from './support.js'
import type { Page } from '@playwright/test'

// T-39: the collections workspace (/admin/sales/collections). Each test makes its own customer
// order, with a name of its own, so the specs run in any order against one server; the one
// shared record is the branch fund, which the workspace reads and the first test makes.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const WORKSPACE = '/admin/sales/collections'
const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

type Answer = { status: number; body: { ok?: boolean; value?: Record<string, unknown> } | null }

/** A command called from the signed-in page; a refusal fails the test with what the server said. */
const call = async (page: Page, name: string, input: Record<string, unknown>) => {
  const answer = (await post(page, `/_ket/fn/${name}`, input)) as Answer
  const value = answer.body?.value ?? (answer.body as Record<string, unknown> | null)
  expect(answer.status, `${name} ${JSON.stringify(answer.body)}`).toBe(200)
  expect((value as { ok?: boolean } | null)?.ok, `${name} ${JSON.stringify(answer.body)}`).not.toBe(false)
  return (value ?? {}) as Record<string, unknown>
}

/** The accounts and the cash journal a branch fund posts to, and the fund itself, made once. */
const fundOf = async (page: Page) => {
  const read = (await call(page, 'sale.getCollectionWorkspace', {})) as { funds?: Array<{ id: string }> }
  if (read.funds?.length) return read.funds[0]!.id
  const key = unique()
  for (const [suffix, accountType, reconcile] of [
    ['cash', 'asset_cash', false],
    ['recv', 'asset_receivable', true],
    ['emp', 'asset_current', true],
    ['adv', 'liability_current', false],
    ['transit', 'asset_current', false],
  ] as const)
    await call(page, 'account.saveAccount', {
      id: `fund-${suffix}-${key}`,
      code: `F${suffix.toUpperCase()}${key}`.slice(0, 20),
      name: `Quỹ ${suffix} ${key}`,
      accountType,
      reconcile,
    })
  await call(page, 'account.saveJournal', {
    id: `fund-journal-${key}`,
    name: `Sổ quỹ ${key}`,
    code: `Q${key}`.slice(0, 8).toUpperCase(),
    type: 'cash',
    defaultAccountId: `fund-cash-${key}`,
  })
  const saved = await call(page, 'sale.saveBranchFund', {
    branchId: 'root:default',
    journalId: `fund-journal-${key}`,
    receivableAccountId: `fund-recv-${key}`,
    employeeAccountId: `fund-emp-${key}`,
    advanceAccountId: `fund-adv-${key}`,
    transitAccountId: `fund-transit-${key}`,
    cashLimit: '5000000',
    differenceLimit: '50000',
  })
  return String(saved.id)
}

/** A confirmed order of two bottles at 500.000, for a customer of the seed, under a number of its own. */
const confirmedOrder = async (page: Page, quantity = '2', priceUnit = '500000') => {
  const id = `collect-${unique()}`
  await call(page, 'sale.createOrder', { id, partnerId: 'spa-customer', warehouseId: 'wh-main' })
  await call(page, 'sale.addLine', {
    id: `${id}:line`,
    orderId: id,
    productId: 'foam-clean:default',
    productUomId: 'unit',
    productUomQty: quantity,
    priceUnit,
  })
  await call(page, 'sale.confirmOrder', { id })
  return id
}

test('the workspace lists a fund, the totals and the queue, with money in the company currency', async ({
  page,
}) => {
  await signIn(page, 'admin', '/admin/sales')
  const fundId = await fundOf(page)
  const orderId = await confirmedOrder(page)
  await call(page, 'sale.collectOrderPayment', {
    id: `receipt-${unique()}`,
    orderId,
    fundId,
    method: 'cash',
    amount: '300000',
  })
  await page.goto(`${WORKSPACE}?orderId=${orderId}`)
  await settled(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Thu tiền và đối soát' })).toBeVisible()
  // The totals are the order's: 300.000 received of 1.000.000, 700.000 still to collect.
  const totals = page.getByText('Đã thu', { exact: true }).locator('xpath=ancestor::dl[1]')
  await expect(totals).toContainText('300.000')
  await expect(totals).toContainText('700.000')
  // The queue holds the receipt, in the state a counter payment has.
  const queue = page.getByRole('table').filter({ hasText: 'Đã ghi nhận' })
  await expect(queue.getByRole('row').filter({ hasText: '300.000' })).toContainText('Đã ghi nhận')
})

/** A bank account of the company and the journal behind it, for the transfers a customer declares. */
const bankOf = async (page: Page) => {
  const key = unique()
  await call(page, 'account.saveAccount', {
    id: `bank-liquidity-${key}`,
    code: `B${key}`.slice(0, 20),
    name: `Ngân hàng ${key}`,
    accountType: 'asset_cash',
  })
  await call(page, 'account.saveJournal', {
    id: `bank-journal-${key}`,
    name: `Sổ ngân hàng ${key}`,
    code: `N${key}`.slice(0, 8).toUpperCase(),
    type: 'bank',
    defaultAccountId: `bank-liquidity-${key}`,
  })
  const read = (await call(page, 'sale.getCollectionWorkspace', {})) as {
    funds?: Array<Record<string, string>>
  }
  const fund = read.funds![0]!
  await call(page, 'account.saveBankAccount', {
    id: `bank-${key}`,
    name: `Tài khoản ${key}`,
    journalId: `bank-journal-${key}`,
    liquidityAccountId: `bank-liquidity-${key}`,
    clearingAccountId: fund.transitAccountId,
    suspenseAccountId: fund.employeeAccountId,
    currency: 'VND',
  })
  return `bank-${key}`
}

const rowOf = (page: Page, text: string) => page.getByRole('row').filter({ hasText: text })

test('collecting from the form records the payment, and the order shows what is left', async ({ page }) => {
  await signIn(page, 'admin', '/admin/sales')
  await fundOf(page)
  const orderId = await confirmedOrder(page)
  await page.goto(`${WORKSPACE}?orderId=${orderId}`)
  await settled(page)
  await page.getByRole('link', { name: 'Thu tiền', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Thu tiền' })).toBeVisible()
  await page.getByRole('combobox', { name: 'Cách thu' }).selectOption({ label: 'Tiền mặt tại quầy' })
  await page.getByRole('textbox', { name: 'Số tiền' }).fill('250000')
  await page.getByRole('button', { name: 'Xác nhận' }).click()
  // The form goes back to the workspace of the same order, with the receipt in its queue.
  await expect(page).toHaveURL(new RegExp(`${WORKSPACE}\\?orderId=${orderId}`))
  await settled(page)
  const totals = page.getByText('Đã thu', { exact: true }).locator('xpath=ancestor::dl[1]')
  await expect(totals).toContainText('250.000')
  await expect(totals).toContainText('750.000')
  await expect(rowOf(page, '250.000').filter({ hasText: 'Đã ghi nhận' })).toHaveCount(1)
})

test('a payment above what is left on the order is refused at the form, and nothing is recorded', async ({
  page,
}) => {
  await signIn(page, 'admin', '/admin/sales')
  await fundOf(page)
  const orderId = await confirmedOrder(page)
  await page.goto(`${WORKSPACE}/collect?orderId=${orderId}`)
  await page.getByRole('combobox', { name: 'Cách thu' }).selectOption({ label: 'Tiền mặt tại quầy' })
  await page.getByRole('textbox', { name: 'Số tiền' }).fill('1500000')
  await page.getByRole('button', { name: 'Xác nhận' }).click()
  await expect(page).toHaveURL(new RegExp(`${WORKSPACE}/collect`))
  await expect(page.getByRole('alert')).toBeVisible()
  await page.goto(`${WORKSPACE}?orderId=${orderId}`)
  await settled(page)
  await expect(page.getByText('Chưa có dữ liệu trong hàng đợi này').first()).toBeVisible()
})

test('a transfer declared by the customer waits for a match, and withdrawing it frees the order again', async ({
  page,
}) => {
  await signIn(page, 'admin', '/admin/sales')
  const fundId = await fundOf(page)
  const bankAccountId = await bankOf(page)
  const orderId = await confirmedOrder(page)
  const reference = `CK${unique()}`.toUpperCase()
  await call(page, 'sale.collectOrderPayment', {
    id: `declared-${unique()}`,
    orderId,
    fundId,
    method: 'bank',
    bankAccountId,
    amount: '600000',
    reference,
  })
  await page.goto(`${WORKSPACE}?orderId=${orderId}`)
  await settled(page)
  const totals = page.getByText('Chờ đối soát', { exact: true }).first().locator('xpath=ancestor::dl[1]')
  // Pending is not received: the declaration reserves the amount without posting it.
  await expect(totals).toContainText('600.000')
  const declared = rowOf(page, reference)
  await expect(declared.first()).toContainText('Chờ đối soát')
  await declared.first().getByRole('link', { name: 'Rút khai báo chuyển khoản' }).click()
  await page.getByRole('textbox', { name: 'Lý do' }).fill('Khách chuyển nhầm đơn')
  await page.getByRole('button', { name: 'Xác nhận' }).click()
  await settled(page)
  await expect(rowOf(page, reference).first()).toContainText('Đã rút')
  // A withdrawn declaration offers no more actions, and the order has nothing pending again.
  await expect(
    rowOf(page, reference).first().getByRole('link', { name: 'Rút khai báo chuyển khoản' }),
  ).toHaveCount(0)
  await page.goto(`${WORKSPACE}?orderId=${orderId}`)
  await settled(page)
  const after = page.getByText('Chờ đối soát', { exact: true }).first().locator('xpath=ancestor::dl[1]')
  await expect(after).toContainText('1.000.000')
  await expect(after).not.toContainText('600.000')
})

test('the queue narrows to one state', async ({ page }) => {
  await signIn(page, 'admin', '/admin/sales')
  const fundId = await fundOf(page)
  const bankAccountId = await bankOf(page)
  const orderId = await confirmedOrder(page)
  const cash = `TM${unique()}`.toUpperCase()
  const transfer = `CK${unique()}`.toUpperCase()
  await call(page, 'sale.collectOrderPayment', {
    id: `cash-${unique()}`,
    orderId,
    fundId,
    method: 'cash',
    amount: '100000',
    reference: cash,
  })
  await call(page, 'sale.collectOrderPayment', {
    id: `transfer-${unique()}`,
    orderId,
    fundId,
    method: 'bank',
    bankAccountId,
    amount: '200000',
    reference: transfer,
  })
  await page.goto(`${WORKSPACE}?orderId=${orderId}&state=pending`)
  await settled(page)
  await expect(rowOf(page, transfer)).toHaveCount(1)
  await expect(rowOf(page, cash)).toHaveCount(0)
  await page.goto(`${WORKSPACE}?orderId=${orderId}&state=received`)
  await settled(page)
  await expect(rowOf(page, cash)).toHaveCount(1)
  await expect(rowOf(page, transfer)).toHaveCount(0)
})
