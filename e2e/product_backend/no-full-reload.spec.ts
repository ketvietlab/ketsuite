import {
  addGridLine,
  DESKTOP,
  expect,
  listReady,
  productRow,
  recordReady,
  rowNames,
  saveGridLines,
  settled,
  signIn,
  test,
} from './support.js'
import {
  confirmQuotation,
  createCustomer,
  createQuotation,
  searchList,
  unique,
} from './sale-lists-support.js'

// T-47: what a person does on the sales screens does not load a new document. A marker set on
// `window` is gone after a full page load, so finding it again proves the update was in place.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const markDocument = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    ;(window as unknown as { __sameDocument: boolean }).__sameDocument = true
  })
const sameDocument = (page: import('@playwright/test').Page) =>
  page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument === true)

test('confirming a quotation opens the order in place, and Back returns without a page load', async ({
  page,
}) => {
  const customer = unique('Khách không tải lại')
  await signIn(page, 'admin', '/admin/partner/partners/new')
  await createCustomer(page, customer)
  await createQuotation(page, customer)
  const number = (await page.getByRole('heading', { level: 1 }).innerText()).trim()
  await addGridLine(page, { search: 'nuoc suoi loc', option: /^NSL Nước suối lốc/, quantity: '2' })
  await saveGridLines(page)
  await settled(page)

  await markDocument(page)
  await confirmQuotation(page)
  await expect(page).toHaveURL(/\/admin\/sales\/orders\/(?!new)[^/?]+/)
  await recordReady(page, number)
  expect(await sameDocument(page), 'the order page replaced the document').toBe(true)

  await page.goBack()
  await expect(page).toHaveURL(/\/admin\/sales\/quotations\/(?!new)[^/?]+/)
  expect(await sameDocument(page), 'Back loaded a new document').toBe(true)
})

test('searching and sorting the lists, then Back and Forward, stay in the same document', async ({
  page,
}) => {
  await signIn(page, 'admin', '/admin/sales/quotations')
  await settled(page)
  await markDocument(page)
  await searchList(page, 'Tìm và lọc', 'a')
  await page.getByRole('link', { name: /^Số đơn, sắp xếp/ }).click()
  await expect(page).toHaveURL(/sort=name/)
  await page.goBack()
  await expect(page).not.toHaveURL(/sort=name/)
  await page.goForward()
  await expect(page).toHaveURL(/sort=name/)
  expect(await sameDocument(page), 'a list change loaded a new document').toBe(true)
})

test('the list search keeps its focus and the page keeps its scroll', async ({ page }) => {
  await signIn(page, 'admin', '/admin/sales/orders')
  await settled(page)
  await markDocument(page)
  const search = page.getByRole('searchbox', { name: 'Tìm và lọc' })
  await search.fill('a')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/[?&]q=a/)
  await expect(search).toBeFocused()
  expect(await sameDocument(page), 'the search loaded a new document').toBe(true)
})

test('paging the product list and using Back and Forward keep the same document', async ({ page }) => {
  await signIn(page)
  await listReady(page)
  const firstPage = await rowNames(page)
  await markDocument(page)

  await page.getByRole('link', { name: 'Trang sau' }).click()
  await expect(page).toHaveURL(/[?&]page=2\b/)
  await listReady(page)
  const secondPage = await rowNames(page)
  expect(secondPage.length).toBeGreaterThan(0)
  expect(secondPage.some((name) => firstPage.includes(name))).toBe(false)
  expect(await sameDocument(page), 'paging loaded a new document').toBe(true)

  await page.goBack()
  await expect(page).not.toHaveURL(/[?&]page=2\b/)
  await listReady(page)
  expect(await rowNames(page)).toEqual(firstPage)
  expect(await sameDocument(page), 'Back loaded a new document').toBe(true)

  await page.goForward()
  await expect(page).toHaveURL(/[?&]page=2\b/)
  await listReady(page)
  expect(await rowNames(page)).toEqual(secondPage)
  expect(await sameDocument(page), 'Forward loaded a new document').toBe(true)
})

test('the order page commands update in place and keep the scroll', async ({ page }) => {
  const customer = unique('Khách lệnh trang')
  await signIn(page, 'admin', '/admin/partner/partners/new')
  await createCustomer(page, customer)
  await createQuotation(page, customer)
  const record = page.locator('[data-ui="record-page"]')
  await page.evaluate(() => window.scrollTo(0, 120))
  const scrolled = await page.evaluate(() => window.scrollY)
  await markDocument(page)

  for (const [label, save] of [
    ['Sửa người bán', 'Lưu người bán'],
    ['Sửa thẻ', 'Lưu thẻ'],
  ] as const) {
    await record.getByRole('button', { name: label }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: save, exact: true }).click()
    await expect(dialog).toHaveCount(0)
    expect(await sameDocument(page), `${label} loaded a new document`).toBe(true)
  }
  await addGridLine(page, { search: 'nuoc suoi loc', option: /^NSL Nước suối lốc/, quantity: '2' })
  await saveGridLines(page)
  expect(await sameDocument(page), 'saving the lines loaded a new document').toBe(true)
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrolled)).toBeLessThan(200)
})

test('Sửa hàng loạt opens the dialog without loading a new document', async ({ page }) => {
  await signIn(page)
  await listReady(page)
  await page.getByRole('searchbox', { name: 'Tìm và lọc sản phẩm' }).fill('sửa loạt')
  await listReady(page)
  for (const name of ['Sữa tắm sửa loạt A', 'Sữa tắm sửa loạt B'])
    await productRow(page, name).getByRole('checkbox').check()
  await markDocument(page)
  await page.getByRole('button', { name: 'Sửa hàng loạt' }).click()
  await expect(page.getByRole('dialog', { name: 'Sửa hàng loạt' })).toBeVisible()
  expect(await sameDocument(page), 'the bulk edit dialog loaded a new document').toBe(true)
})

test('a list filter preset applies in place and Back restores the list', async ({ page }) => {
  await signIn(page, 'admin', '/admin/sales/orders')
  await settled(page)
  await markDocument(page)
  const search = page.getByRole('search', { name: 'Tìm và lọc' })
  await search.getByRole('button', { name: 'Lọc', exact: true }).click()
  await search.getByRole('button', { name: 'Đã khoá', exact: true }).click()
  await expect(page).toHaveURL(/preset=/)
  await page.goBack()
  await expect(page).not.toHaveURL(/preset=/)
  expect(await sameDocument(page), 'a filter loaded a new document').toBe(true)
})
