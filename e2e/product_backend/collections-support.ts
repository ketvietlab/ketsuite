import { expect, post } from './support.js'
import type { Page } from '@playwright/test'

// Helpers shared by the collections specs that make their own fund and confirmed order.

export const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

type Answer = { status: number; body: { ok?: boolean; value?: Record<string, unknown> } | null }

/** A command called from the signed-in page; a refusal fails the test with what the server said. */
export const call = async (page: Page, name: string, input: Record<string, unknown>) => {
  const answer = (await post(page, `/_ket/fn/${name}`, input)) as Answer
  const value = answer.body?.value ?? (answer.body as Record<string, unknown> | null)
  expect(answer.status, `${name} ${JSON.stringify(answer.body)}`).toBe(200)
  expect((value as { ok?: boolean } | null)?.ok, `${name} ${JSON.stringify(answer.body)}`).not.toBe(false)
  return (value ?? {}) as Record<string, unknown>
}

/** The accounts and the cash journal a branch fund posts to, and the fund itself, made once. */
export const fundOf = async (page: Page) => {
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
export const confirmedOrder = async (page: Page, productId = 'foam-clean:default') => {
  const id = `collect-${unique()}`
  await call(page, 'sale.createOrder', { id, partnerId: 'spa-customer', warehouseId: 'wh-main' })
  await call(page, 'sale.addLine', {
    id: `${id}:line`,
    orderId: id,
    productId,
    productUomId: 'unit',
    productUomQty: '2',
    priceUnit: '500000',
  })
  await call(page, 'sale.confirmOrder', { id })
  return id
}
