import type { Page } from '@playwright/test'
import { DESKTOP, expect, settled, signIn, test } from '../product_backend/support.js'

// A sale sees the orders it opened (manufacturing M11): the order's side panel lists each production
// order with its number and state, flags one that used a component below zero and one nobody has
// reported on yet, and opens it on its own page, whose Back returns to the same sale.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const ORDER = '/admin/sales/orders/order-basket'
const card = (page: Page) =>
  page
    .locator('[data-ui="surface"]')
    .filter({ has: page.getByRole('heading', { name: 'Sản xuất theo đơn' }) })
const entry = (page: Page, index: number) => card(page).locator('[data-ui="key-value"]').nth(index)

test('the sale lists its production orders with their flags, opens one, and Back returns to the sale', async ({
  page,
}) => {
  await signIn(page, 'admin', ORDER)
  await settled(page)
  await expect(card(page)).toBeVisible()
  await expect(card(page).locator('[data-ui="key-value"]')).toHaveCount(2)
  // The first used two apples of the one in stock and is reported; the second is a draft nobody reported on.
  const first = entry(page, 0)
  await expect(first).toContainText('Giỏ quà Tết')
  await expect(first).toContainText('Đang sản xuất')
  await expect(first).toContainText('Thiếu tồn')
  await expect(first).not.toContainText('Chưa báo số')
  const second = entry(page, 1)
  await expect(second).toContainText('Nháp')
  await expect(second).toContainText('Chưa báo số')
  await expect(second).not.toContainText('Thiếu tồn')

  const link = first.getByRole('link')
  const number = (await link.textContent())!.trim()
  await link.click()
  await expect(page).toHaveURL(/\/admin\/manufacturing\/orders\/sale%3Abasket-1\?/)
  await expect(page.getByRole('heading', { level: 1 })).toContainText(number)
  await page.getByRole('link', { name: 'Quay lại', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`${ORDER}(\\?|$)`))
  await settled(page)
  await expect(card(page)).toBeVisible()
})

test('a sale that opened no production order has no such card', async ({ page }) => {
  await signIn(page, 'admin', '/admin/sales/orders/order-tax-spa')
  await settled(page)
  await expect(page.getByText('Khách hàng').first()).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})

for (const [width, colorScheme] of [
  [1440, 'light'],
  [1440, 'dark'],
  [1024, 'light'],
  [768, 'light'],
  [390, 'light'],
] as const)
  test(`the card fits the side panel at ${width} (${colorScheme})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme })
    await signIn(page, 'admin', ORDER)
    await settled(page)
    await expect(card(page)).toBeVisible()
    const fits = await card(page).evaluate((element) => {
      const box = element.getBoundingClientRect()
      const parent = element.parentElement!.getBoundingClientRect()
      const badges = [...element.querySelectorAll('[data-ui="badge"]')].map((badge) =>
        badge.getBoundingClientRect(),
      )
      return {
        inside: box.left >= parent.left - 0.5 && box.right <= parent.right + 0.5,
        overflow: element.scrollWidth - element.clientWidth,
        badgesInside: badges.every((badge) => badge.left >= box.left && badge.right <= box.right + 0.5),
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        // The flags read against their card in both themes.
        contrast: getComputedStyle(element).backgroundColor !== getComputedStyle(element).color,
      }
    })
    expect(fits).toEqual({ inside: true, overflow: 0, badgesInside: true, page: 0, contrast: true })
  })
