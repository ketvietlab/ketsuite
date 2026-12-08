import type { Page } from '@playwright/test'
import { expect, recordReady, settled } from './support.js'

/** A name no other spec (nor an earlier run) holds, so a search finds just what the spec made. */
export const unique = (label: string) =>
  `${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** Creates a customer on the partner create page, as a person does, and lands on its record. */
export const createCustomer = async (page: Page, name: string, extra: Record<string, string> = {}) => {
  await page.goto('/admin/partner/partners/new')
  await settled(page)
  await page.getByRole('textbox', { name: 'Tên', exact: true }).fill(name)
  for (const [label, value] of Object.entries(extra))
    await page.getByRole('textbox', { name: label, exact: true }).fill(value)
  await page.getByRole('button', { name: 'Tạo đối tác' }).click()
  await expect(page).toHaveURL(/\/admin\/partner\/partners\/(?!new)[^/?]+/)
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
  // The record's form is the server's until its island takes over; text typed before is lost.
  await settled(page)
}

/** Creates a draft quotation for that customer from Create Quotation, and lands on its page. */
export const createQuotation = async (page: Page, customer: string) => {
  await page.goto('/admin/sales/quotations/new')
  await recordReady(page, 'Tạo báo giá')
  await settled(page)
  const record = page.locator('[data-ui="record-page"]')
  await record.getByRole('combobox', { name: 'Khách hàng' }).click()
  const customers = page.locator('[id$="partnerId-relation-menu"]')
  await customers.getByRole('searchbox').fill(customer)
  await customers.getByRole('option', { name: new RegExp(customer) }).click()
  await record.getByRole('combobox', { name: 'Kho hàng' }).click()
  await page
    .locator('[id$="warehouseId-relation-menu"]')
    .getByRole('option', { name: /Kho Hồ Chí Minh/ })
    .click()
  await record.getByRole('button', { name: 'Tạo báo giá' }).click()
  await expect(page).toHaveURL(/\/admin\/sales\/quotations\/(?!new)[^/?]+/)
  await recordReady(page, /^S\d+/)
  await settled(page)
}

/** Types into a list's search box and applies it; the list's address then carries the query. */
export const searchList = async (page: Page, label: string, q: string) => {
  await page.getByRole('searchbox', { name: label }).fill(q)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/[?&]q=/)
}

/**
 * Confirms the open quotation. A click that lands before the page has attached its handlers sends
 * nothing, so the click is repeated until the command has gone out; once it has, it is not repeated.
 */
export const confirmQuotation = async (page: Page) => {
  await expect(async () => {
    const sent = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/admin/sales/order-command',
      {
        timeout: 3_000,
      },
    )
    await page.locator('[data-ui="record-page"]').getByRole('button', { name: 'Xác nhận' }).click()
    await sent
  }).toPass({ timeout: 20_000 })
}
