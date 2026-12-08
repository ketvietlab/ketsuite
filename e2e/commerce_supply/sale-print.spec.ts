import type { Page } from '@playwright/test'
import { DESKTOP, expect, settled, signIn, test } from '../product_backend/support.js'

// #2322: Print on quotations and sales orders opens the A4 PDF of the order; a cancelled order prints as a
// quotation; a reader without the Sales print grant gets no Print command. The spec owns its seeds
// (`quote-print`, `quote-print-cancelled`) and only reads them.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const link = (page: Page, id: string) =>
  page.locator(`a[href*="/reports/sale.quotation/${id}?"], a[href$="/reports/sale.quotation/${id}"]`)

/** Follows a Print link the way the browser does and checks a PDF came back. */
async function opensPdf(page: Page, id: string, print: ReturnType<Page['locator']>) {
  // The browser hands a PDF navigation to its viewer and keeps the body, so read the
  // link's own URL with the page's session first, then follow the link itself.
  const href = (await print.getAttribute('href'))!
  const head = await page.evaluate(async (url) => {
    const response = await fetch(url)
    const bytes = new Uint8Array(await response.arrayBuffer()).subarray(0, 5)
    return [response.status, response.headers.get('content-type'), String.fromCharCode(...bytes)] as const
  }, href)
  expect(head).toEqual([200, 'application/pdf', '%PDF-'])
  const [response] = await Promise.all([
    page.waitForResponse((r) => new URL(r.url()).pathname === `/reports/sale.quotation/${id}`),
    print.click(),
  ])
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toBe('application/pdf')
}

test('the Print column of the quotation list opens the quotation PDF', async ({ page }) => {
  await signIn(page, 'admin', '/admin/sales/quotations')
  await settled(page)
  const print = link(page, 'quote-print')
  await expect(print).toHaveCount(1)
  await expect(print).toHaveText('In')
  await opensPdf(page, 'quote-print', print)
})

test('the Print group of a quotation offers the quotation, and of a cancelled order the same', async ({
  page,
}) => {
  await signIn(page, 'admin', '/admin/sales/quotations/quote-print')
  for (const id of ['quote-print', 'quote-print-cancelled']) {
    await page.goto(`/admin/sales/quotations/${id}`)
    await settled(page)
    const quotation = page.getByRole('group', { name: 'In', exact: true }).getByRole('link')
    await expect(quotation).toHaveCount(1)
    await expect(quotation).toBeVisible()
    await expect(quotation).toHaveText('BÁO GIÁ')
    await opensPdf(page, id, quotation)
  }
})

test('a sales representative without the print grant sees no Print command', async ({ page }) => {
  await signIn(page, 'banhang', '/admin/sales/quotations')
  await settled(page)
  await expect(page.getByRole('table').first()).toBeVisible()
  await expect(page.locator('a[href*="/reports/sale."]')).toHaveCount(0)
  await page.goto('/admin/sales/quotations/quote-print')
  await settled(page)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('a[href*="/reports/sale."]')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'BÁO GIÁ', exact: true })).toHaveCount(0)
})
