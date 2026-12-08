import type { Page } from '@playwright/test'
import {
  DESKTOP,
  addGridLine,
  expect,
  gridLine,
  saveGridLines,
  settled,
  signIn,
  test,
} from '../product_backend/support.js'

// Tax by who buys (mock D34): a product keeps a second sales tax for organisations, accounting marks
// the customers charged it, and a new line left on "Theo sản phẩm" takes the tax for its order's customer.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const VAT5 = 'GTGT 5% nông sản'
const UNDECLARED = 'Không kê khai nông sản'
const record = (page: Page) => page.locator('[data-ui="record-page"]')
const taxCell = (page: Page) => gridLine(page, /NS-01/).locator('[data-kg-key="taxId"]')

test('the product page shows its sales tax and the tax for organisations', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/bt-mango')
  await settled(page)
  await expect(record(page).getByLabel('Thuế bán', { exact: true })).toHaveValue('bt-vat5')
  const organisation = record(page).getByLabel('Thuế khi bán cho tổ chức', { exact: true })
  await expect(organisation).toHaveValue('bt-undeclared')
  await expect(organisation.locator('option').first()).toHaveText('Như thuế bán')
})

// Labels sit above their controls: the two taxes take the first two tracks of the design system's
// form grid. A wide region has three equal tracks with the third left empty on purpose, a middle one
// has two, and below 48rem there is one and the taxes stack. Width 1024 is left to the grid's own
// container query, so only its row is checked there.
for (const [width, colorScheme, tracks] of [
  [1440, 'light', 3],
  [1440, 'dark', 3],
  [1024, 'light', null],
  [768, 'light', 2],
  [390, 'light', 1],
] as const)
  test(`the two taxes sit on ${tracks ?? 'the grid’s'} tracks at ${width} (${colorScheme})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme })
    await signIn(page, 'admin', '/admin/product/templates/bt-mango')
    await settled(page)
    const taxField = record(page).getByLabel('Thuế bán', { exact: true })
    const tax = (await taxField.boundingBox())!
    const organisation = (await record(page)
      .getByLabel('Thuế khi bán cho tổ chức', { exact: true })
      .boundingBox())!
    const grid = taxField.locator('xpath=ancestor::*[@data-ui="form-grid"][1]')
    const columns = await grid.evaluate(
      (node) => getComputedStyle(node).gridTemplateColumns.split(' ').length,
    )
    const box = (await grid.boundingBox())!
    if (tracks !== null) expect(columns).toBe(tracks)
    expect(organisation.width).toBe(tax.width)
    if (columns === 1) {
      expect(organisation.x).toBe(tax.x)
      expect(organisation.y).toBeGreaterThanOrEqual(tax.y + tax.height)
    } else {
      expect(organisation.y).toBe(tax.y)
      expect(organisation.x).toBeGreaterThanOrEqual(tax.x + tax.width)
    }
    if (columns === 3) {
      // Three equal tracks: both fields have a track's width, and the third track stays empty.
      const gap = organisation.x - (tax.x + tax.width)
      expect(Math.abs(box.width - (3 * tax.width + 2 * gap))).toBeLessThan(2)
      expect(organisation.x + organisation.width).toBeLessThanOrEqual(box.x + 2 * tax.width + gap + 1)
    }
  })

test('a reader who may not edit the product still reads both taxes', async ({ page }) => {
  await signIn(page, 'reader', '/admin/product/templates/bt-mango')
  await settled(page)
  await expect(record(page).getByLabel('Thuế bán', { exact: true })).toHaveCount(0)
  await expect(record(page)).toContainText(VAT5)
  await expect(record(page)).toContainText(UNDECLARED)
})

test('the credit dialog changes how the customer is taxed, and the page keeps it', async ({ page }) => {
  const ORGANISATION = 'Doanh nghiệp, hợp tác xã: thuế bán cho tổ chức'
  const STANDARD = 'Theo thuế của sản phẩm'
  const choose = async (value: 'standard' | 'organisation') => {
    await record(page).getByRole('button', { name: 'Sửa hạn mức và điều khoản' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Thuế khi bán', { exact: true }).selectOption(value)
    await dialog.getByRole('button', { name: 'Lưu thay đổi' }).click()
    await expect(dialog).toHaveCount(0)
  }
  await signIn(page, 'admin', '/admin/sales/customers/bt-coop')
  await settled(page)
  await expect(record(page)).toContainText(ORGANISATION)
  await choose('standard')
  await expect(record(page)).toContainText(STANDARD)
  await page.reload()
  await settled(page)
  await expect(record(page)).toContainText(STANDARD)
  // Back to the cooperative's mark, which the orders below rely on.
  await choose('organisation')
  await page.reload()
  await settled(page)
  await expect(record(page)).toContainText(ORGANISATION)
})

for (const [order, customer, tax] of [
  ['order-tax-coop', 'the marked cooperative', UNDECLARED],
  ['order-tax-spa', 'an ordinary customer', VAT5],
] as const)
  test(`a new line for ${customer} takes its tax on save`, async ({ page }) => {
    await signIn(page, 'admin', `/admin/sales/orders/${order}`)
    await settled(page)
    await addGridLine(page, { search: 'NS-01', option: /NS-01/, quantity: '10' })
    await expect(taxCell(page)).toContainText('Theo sản phẩm')
    await saveGridLines(page)
    await expect(taxCell(page)).toContainText(tax)
    await page.reload()
    await settled(page)
    await expect(taxCell(page)).toContainText(tax)
  })

// The product page words the refusal in the page's language: the account module's own English
// message gives way to the account.error.* wording the page ships.
for (const [lang, label, message] of [
  ['vi', 'Thuế khi bán cho tổ chức', 'Thuế khi bán cho tổ chức phải khác thuế bán của sản phẩm.'],
  ['en', 'Tax for organisations', 'The tax for organisations must differ from the product’s sales tax.'],
] as const)
  test(`the tax for organisations equal to the sales tax is refused in ${lang}`, async ({ page }) => {
    const path = '/admin/product/templates/bt-mango'
    await signIn(page, 'admin', lang === 'en' ? `${path}?lang=en` : path, lang)
    await settled(page)
    const organisation = record(page).getByLabel(label, { exact: true })
    await organisation.selectOption('bt-vat5')
    await page.getByRole('button', { name: lang === 'en' ? 'Save changes' : 'Lưu thay đổi' }).click()
    await expect(record(page).getByText(message)).toBeVisible()
    await expect(record(page)).not.toContainText('the tax for organisations must differ from the sales tax')
    await page.reload()
    await settled(page)
    await expect(record(page).getByLabel(label, { exact: true })).toHaveValue('bt-undeclared')
  })

test('the order names the customer’s sales tax only for a customer charged the one for organisations', async ({
  page,
}) => {
  const information = () => record(page).locator('[data-ui="description-list"]').first()
  await signIn(page, 'admin', '/admin/sales/orders/order-tax-coop')
  await settled(page)
  await expect(information()).toContainText('Thuế khi bán')
  await expect(information()).toContainText('Thuế bán cho tổ chức')
  await page.goto('/admin/sales/orders/order-tax-spa')
  await settled(page)
  await expect(information()).toContainText('Khách hàng')
  await expect(information()).not.toContainText('Thuế khi bán')
})
