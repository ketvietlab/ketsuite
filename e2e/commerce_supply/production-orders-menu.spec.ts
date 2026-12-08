import type { Page } from '@playwright/test'
import { DESKTOP, expect, settled, signIn, test } from '../product_backend/support.js'

// The sidebar's Manufacturing group lists "Danh sách lệnh sản xuất" for a person who may read
// production orders, opens the list, and shows nothing of it to a person who may not.

test.use({ locale: 'vi-VN' })

const PHONE = { width: 390, height: 844 }
const LABEL = 'Danh sách lệnh sản xuất'

/** The entry, wherever the sidebar draws it: on a phone the sidebar opens from its menu button. */
const entry = (page: Page) => page.getByRole('link', { name: LABEL, exact: true })

const openSidebar = async (page: Page) => {
  const toggle = page.getByRole('button', { name: /^(Menu|Mở menu|Thực đơn)/u })
  if ((await entry(page).count()) === 0 && (await toggle.count()) > 0) await toggle.first().click()
}

for (const [name, viewport] of [
  ['1440', DESKTOP],
  ['390', PHONE],
] as const) {
  test.describe(`${name}px`, () => {
    test.use({ viewport })

    // The tenant administrator (a superuser here) and a role that holds only `manufacturing.view`.
    for (const login of ['admin', 'xemlenh'] as const)
      test(`${login}, who may read production orders, sees the entry and opens the list`, async ({
        page,
      }) => {
        await signIn(page, login, login === 'admin' ? '/admin/sales/orders' : '/admin')
        await settled(page)
        await openSidebar(page)
        await expect(entry(page).first()).toBeVisible()
        await entry(page).first().click()
        await expect(page).toHaveURL(/\/admin\/manufacturing(\?|$)/u)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      })

    test('a cashier, without that permission, sees no entry', async ({ page }) => {
      await signIn(page, 'thungan', '/admin')
      await settled(page)
      await openSidebar(page)
      await expect(page.getByRole('navigation').first()).toBeVisible()
      await expect(entry(page)).toHaveCount(0)
    })
  })
}
