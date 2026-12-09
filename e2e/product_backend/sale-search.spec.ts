import { DESKTOP, expect, settled, signIn, test } from './support.js'
import { createCustomer, unique } from './sale-lists-support.js'

// The top bar's search over the whole system: a customer is found under Đối tác, its result opens
// the record, and a name nobody holds answers in words, not an empty page.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

test('the top bar searches the whole system and a customer opens from its result', async ({ page }) => {
  const customer = unique('Khách tìm kiếm')
  await signIn(page, 'admin', '/admin/partner/partners/new')
  await createCustomer(page, customer)

  await page.goto('/admin/partner/partners')
  await settled(page)
  // The top bar opens the search as a dialog over the screen; Enter takes its words to the results page.
  await page.getByRole('link', { name: 'Tìm kiếm toàn hệ thống' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tìm kiếm toàn hệ thống' })
  await dialog.getByRole('searchbox', { name: 'Tìm kiếm toàn hệ thống' }).fill(customer)
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/admin\/search\?.*q=/)
  await expect(page.getByRole('heading', { level: 1, name: 'Tìm kiếm toàn hệ thống' })).toBeVisible()
  await settled(page)
  const partners = page.getByRole('navigation', { name: 'Đối tác' })
  await expect(partners.getByRole('link', { name: customer })).toHaveCount(1)
  await partners.getByRole('link', { name: customer }).click()
  await expect(page).toHaveURL(/\/admin\/partner\/partners\/(?!new)[^/?]+/)
  await expect(page.getByRole('heading', { level: 1, name: customer })).toBeVisible()
})

test('a name nobody holds answers that nothing matched', async ({ page }) => {
  await signIn(page, 'admin', `/admin/search?lang=vi&q=${encodeURIComponent(unique('Không ai tên này'))}`)
  await settled(page)
  await expect(page.getByRole('heading', { level: 2, name: 'Đối tác' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Không có kết quả phù hợp.')
  await expect(page.getByRole('navigation', { name: 'Đối tác' })).toHaveCount(0)
})
