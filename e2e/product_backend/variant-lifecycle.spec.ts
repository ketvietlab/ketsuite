import type { Page } from '@playwright/test'
import {
  chooseValue,
  DESKTOP,
  expect,
  evidence,
  fitsWidth,
  MOBILE,
  openVariant,
  recordReady,
  settled,
  signIn,
  test,
  variantCard,
  variantRow,
  addAttribute,
} from './support.js'

// C4 (P27–P31): what choosing attribute values on the product page does to the SKUs a product
// already has, the variant fields each role types on a variant's line (T-35: there is no variant
// dialog; they save with the page), stopping a variant, and what a duplicate makes.
// Since #2144 the values are tags on the page's variant card, each variant is a row of it, and
// nothing is written until the page is saved.

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const T = '/admin/product/templates'
const save = (page: Page) => page.getByRole('button', { name: 'Lưu thay đổi', exact: true }).click()
/** The page's refusal of a save, read where the record shows it. */
const refusal = (page: Page) => page.getByRole('alert').filter({ hasText: 'Chưa lưu được' })

test('the first sizes keep the product code for the first one, and L sells at its own price', async ({
  page,
}) => {
  await signIn(page, 'admin', `${T}/towel-first`)
  await recordReady(page, 'Khăn tắm cấu hình lần đầu')
  await settled(page)
  await addAttribute(page, 'Kích cỡ áo')
  for (const size of ['S', 'M', 'L']) await chooseValue(page, 'Kích cỡ áo', size)
  // The sizes are previewed as new variants; L is given a price of its own before the save.
  await expect(variantCard(page).getByText('Biến thể mới')).toHaveCount(3)
  await (await openVariant(page, 'L')).getByRole('textbox', { name: 'Giá bán' }).fill('150.000')
  await save(page)
  await settled(page)

  await expect(variantRow(page, 'S')).toContainText('KT')
  await expect(variantRow(page, 'M')).toContainText('KTA')
  await expect(variantRow(page, 'L')).toContainText('KTB')
  await page.reload()
  await recordReady(page, 'Khăn tắm cấu hình lần đầu')
  await settled(page)
  await expect(variantCard(page).getByText('Biến thể mới')).toHaveCount(0)
  await expect(variantCard(page).locator('details[data-ui="disclosure"] > summary')).toHaveCount(3)
  await expect((await openVariant(page, 'L')).getByRole('textbox', { name: 'Giá bán' })).toHaveValue(
    '150.000',
  )
  // M has no price of its own: it sells at the product's.
  await expect((await openVariant(page, 'M')).getByRole('textbox', { name: 'Giá bán' })).toHaveValue('')
})

test('a size with stock or on an open quotation stays; an unused one leaves the product', async ({
  page,
  ui,
}) => {
  ui.allow(/^\d{3} POST /u, 'the save is refused on purpose')
  await signIn(page, 'admin', `${T}/robe-drop`)
  await recordReady(page, 'Áo choàng bỏ cỡ')
  await settled(page)

  // M has four on hand.
  await variantCard(page).getByRole('button', { name: 'Bỏ chọn: M' }).click()
  await save(page)
  await expect(refusal(page)).toContainText(
    'Áo choàng bỏ cỡ · M · ACDA: còn tồn kho hoặc hàng đang giữ. Xuất hết hoặc chuyển tồn trước khi bỏ biến thể.',
  )
  await page.reload()
  await recordReady(page, 'Áo choàng bỏ cỡ')
  await settled(page)
  // L is on a quotation nobody has finished.
  await variantCard(page).getByRole('button', { name: 'Bỏ chọn: L' }).click()
  await save(page)
  await expect(refusal(page)).toContainText(
    'Áo choàng bỏ cỡ · L · ACDB: còn trên chứng từ chưa hoàn tất. Hoàn tất hoặc hủy chứng từ trước khi bỏ biến thể.',
  )
  await page.reload()
  await recordReady(page, 'Áo choàng bỏ cỡ')
  await settled(page)
  // S was never used: it goes.
  await variantCard(page).getByRole('button', { name: 'Bỏ chọn: S' }).click()
  await save(page)
  await settled(page)
  await expect(refusal(page)).toHaveCount(0)
  await expect(variantRow(page, 'S')).toHaveCount(0)
  await expect(variantRow(page, 'M')).toContainText('ACDA')
  await expect(variantRow(page, 'L')).toContainText('ACDB')

  await page.reload()
  await recordReady(page, 'Áo choàng bỏ cỡ')
  await settled(page)
  await expect(variantRow(page, 'S')).toHaveCount(0)
  // Putting S back makes it sell again under its old code.
  await chooseValue(page, 'Kích cỡ áo', 'S')
  await save(page)
  await settled(page)
  await expect(variantRow(page, 'S')).toContainText('ACD')
  // The row says the variant is selling.
  await expect(variantRow(page, 'S')).toContainText('Đang bán')
})

test('more than fifty combinations are refused before anything is written', async ({ page, ui }) => {
  ui.allow(/^\d{3} POST /u, 'the save is refused on purpose')
  await signIn(page, 'admin', `${T}/towel-many`)
  await recordReady(page, 'Khăn quá nhiều cỡ')
  await settled(page)
  for (const [name, count] of [
    ['Lưới A', 8],
    ['Lưới B', 7],
  ] as const) {
    await addAttribute(page, name)
    for (let n = 1; n <= count; n++) await chooseValue(page, name, `${name} ${n}`)
  }
  // 56 combinations: the card says so instead of listing them.
  await expect(variantCard(page)).toContainText('Tối đa 50 tổ hợp. Hãy giảm số giá trị.')
  await expect(variantCard(page).locator('details[data-ui="disclosure"] > summary')).toHaveCount(0)
  await save(page)
  await expect(refusal(page)).toContainText(
    'Tổ hợp này tạo 56 biến thể; tối đa 50. Bớt giá trị hoặc tách sản phẩm.',
  )
  await page.reload()
  await recordReady(page, 'Khăn quá nhiều cỡ')
  // Nothing was written, so the card still says the product has no variants.
  await expect(page.getByText('Sản phẩm chưa có biến thể')).toBeVisible()
})

test('the stock manager types a variant barcode and HS code and reads the catalogue fields', async ({
  page,
  ui,
}) => {
  ui.allow(/^\d{3} POST /u, 'the HS code is refused on purpose')
  ui.allow(/^last screen alert: Chưa lưu được/u, 'the refusal is read before it is fixed')
  await signIn(page, 'stockkeeper', `${T}/robe-roles`)
  await recordReady(page, 'Áo choàng chia nhóm')
  await settled(page)
  const row = await openVariant(page, 'M')
  for (const name of ['Mã nội bộ', 'Giá bán riêng', 'Cân nặng', 'Giá vốn'])
    await expect(row.getByRole('textbox', { name })).toHaveCount(0)
  await expect(row.getByRole('checkbox', { name: 'Đang bán biến thể này' })).toHaveCount(0)
  await expect(row).toContainText('Mã nội bộ')

  await row.getByRole('textbox', { name: 'Barcode' }).fill('8938500000201')
  await row.getByRole('textbox', { name: 'Mã HS' }).fill('12')
  await save(page)
  // The refusal opens the line under the field refused, and nothing is written.
  await expect(variantRow(page, 'M')).toContainText('Mã HS gồm 4 đến 10 chữ số.')
  await variantRow(page, 'M').getByRole('textbox', { name: 'Mã HS' }).fill('6302.60')
  await save(page)
  await settled(page)

  await page.reload()
  await recordReady(page, 'Áo choàng chia nhóm')
  await settled(page)
  const saved = await openVariant(page, 'M')
  await expect(saved.getByRole('textbox', { name: 'Mã HS' })).toHaveValue('630260')
  await expect(saved.getByRole('textbox', { name: 'Barcode' })).toHaveValue('8938500000201')
})

test('the accountant types a variant cost and nothing else', async ({ page }) => {
  await signIn(page, 'bookkeeper', `${T}/robe-roles`)
  await recordReady(page, 'Áo choàng chia nhóm')
  await settled(page)
  const row = await openVariant(page, 'L')
  for (const name of ['Mã nội bộ', 'Barcode', 'Mã HS', 'Cân nặng'])
    await expect(row.getByRole('textbox', { name })).toHaveCount(0)
  await row.getByRole('textbox', { name: 'Giá vốn' }).fill('95000')
  await save(page)
  await settled(page)
  await page.reload()
  await recordReady(page, 'Áo choàng chia nhóm')
  await settled(page)
  await expect((await openVariant(page, 'L')).getByRole('textbox', { name: 'Giá vốn' })).toHaveValue('95.000')
})

test('who only sells reads the variants and types none of their fields', async ({ page }) => {
  await signIn(page, 'role-sales-representative', `${T}/robe-roles`)
  await recordReady(page, 'Áo choàng chia nhóm')
  await settled(page)
  const row = await openVariant(page, 'M')
  await expect(row).toBeVisible()
  await expect(row.getByRole('textbox')).toHaveCount(0)
  await expect(row.getByRole('checkbox')).toHaveCount(0)
})

test('a variant price of its own replaces the product price', async ({ page }) => {
  await signIn(page, 'admin', `${T}/robe-roles`)
  await recordReady(page, 'Áo choàng chia nhóm')
  await settled(page)
  // A value's extra no longer prices a variant (#2144): L sells at the product's price until it has its own.
  const row = await openVariant(page, 'L')
  await expect(row).toContainText('Để trống để bán theo giá sản phẩm: 250.000 ₫.')
  await row.getByRole('textbox', { name: 'Giá bán riêng' }).fill('265000')
  await save(page)
  await settled(page)
  await page.reload()
  await recordReady(page, 'Áo choàng chia nhóm')
  await settled(page)
  await expect((await openVariant(page, 'L')).getByRole('textbox', { name: 'Giá bán riêng' })).toHaveValue(
    '265.000',
  )
})

test('fields typed on two variant lines save together with the page', async ({ page }) => {
  await signIn(page, 'admin', `${T}/robe-roles`)
  await recordReady(page, 'Áo choàng chia nhóm')
  await settled(page)
  const m = await openVariant(page, 'M')
  await m.getByRole('textbox', { name: 'Giá bán riêng' }).fill('277000')
  const code = m.getByRole('textbox', { name: 'Mã nội bộ' })
  const before = await code.inputValue()
  await code.fill(`${before}-B`)
  await (await openVariant(page, 'L')).getByRole('textbox', { name: 'Thể tích' }).fill('0,002')
  await save(page)
  await settled(page)
  await page.reload()
  await recordReady(page, 'Áo choàng chia nhóm')
  await settled(page)
  const row = await openVariant(page, 'M')
  await expect(row.getByRole('textbox', { name: 'Giá bán riêng' })).toHaveValue('277.000')
  await expect(row.getByRole('textbox', { name: 'Mã nội bộ' })).toHaveValue(`${before}-B`)
  await expect((await openVariant(page, 'L')).getByRole('textbox', { name: 'Thể tích' })).toHaveValue('0,002')
})

for (const [name, width, height] of [
  ['1440', 1440, 900],
  ['1024', 1024, 800],
  ['390', 390, 844],
] as const) {
  test(`a variant line sits in its own frame and lays its fields on a three column grid at ${name}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height })
    await signIn(page, 'admin', `${T}/robe-roles`)
    await recordReady(page, 'Áo choàng chia nhóm')
    await settled(page)
    const row = await openVariant(page, 'M')
    // Each variant is wrapped in a subtle surface of its own, not left bare on the page.
    const frame = row.locator('xpath=ancestor::*[@data-ui="surface"][1]')
    await expect(frame).toHaveCount(1)
    await expect(frame).toHaveAttribute('data-tone', 'subtle')
    // It is the variant's own frame, not the outer card that holds the whole variants block.
    expect(await frame.evaluate((el) => el.matches('#product-record-variants *'))).toBe(true)
    expect(await frame.evaluate((el) => el.id === 'product-record-variants')).toBe(false)
    // And M's frame is not L's: each variant has its own.
    const mFrame = await frame.elementHandle()
    const lFrame = await (await openVariant(page, 'L'))
      .locator('xpath=ancestor::*[@data-ui="surface"][1]')
      .elementHandle()
    expect(await page.evaluate(([a, b]) => a !== b, [mFrame, lFrame])).toBe(true)
    const top = async (label: string) =>
      Math.round((await row.getByRole('textbox', { name: label }).boundingBox())?.y ?? -1)
    const [code, barcode, hs] = [await top('Mã nội bộ'), await top('Barcode'), await top('Mã HS')]
    if (width >= 1440) {
      // The three identity fields share a row once the group is wide enough for three columns.
      expect(barcode).toBe(code)
      expect(hs).toBe(code)
    } else {
      // Narrower, the grid falls back to fewer columns and the last field wraps.
      expect(hs).toBeGreaterThan(code)
    }
    if (width === 1440) {
      const columns = await row.getByRole('textbox', { name: 'Mã nội bộ' }).evaluate((el) => {
        const grid = el.closest('[data-ui="form-grid"]')
        return grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0
      })
      expect(columns).toBe(3)
    }
    await fitsWidth(page)
    await evidence(page, info, `variant-frame-${name}`)
  })
}

test('a variant stops selling unless it is on an open document or the last one selling', async ({
  page,
  ui,
}) => {
  ui.allow(/^\d{3} POST /u, 'stopping is refused on purpose')
  ui.allow(/^last screen alert: Chưa lưu được/u, 'the last refusal is still on screen')
  // L of robe-drop is on an open quotation.
  await signIn(page, 'admin', `${T}/robe-drop`)
  await recordReady(page, 'Áo choàng bỏ cỡ')
  await settled(page)
  await (await openVariant(page, 'L')).getByRole('checkbox', { name: 'Đang bán biến thể này' }).uncheck()
  await save(page)
  await expect(page.getByText('còn trên chứng từ chưa hoàn tất').first()).toBeVisible()

  await page.goto(`${T}/robe-stop`)
  await recordReady(page, 'Áo choàng ngừng bán')
  await settled(page)
  await (await openVariant(page, 'S')).getByRole('checkbox', { name: 'Đang bán biến thể này' }).uncheck()
  await save(page)
  await settled(page)
  // A stopped variant says so on its row.
  await expect(variantRow(page, 'S')).toContainText('Không bán')

  // M is now the only size selling.
  await (await openVariant(page, 'M')).getByRole('checkbox', { name: 'Đang bán biến thể này' }).uncheck()
  await save(page)
  await expect(
    page
      .getByText(
        'Áo choàng ngừng bán: phải còn ít nhất một biến thể đang dùng. Muốn ngừng bán hẳn, hãy lưu trữ sản phẩm.',
      )
      .first(),
  ).toBeVisible()
})

test('a duplicate makes the same sizes under new codes, without barcodes or cost', async ({ page }) => {
  await signIn(page, 'admin', `${T}/new?duplicate=robe-copy`)
  await recordReady(page, 'Tạo sản phẩm')
  await settled(page)
  await expect(
    page.getByText(
      'Tạo sản phẩm sẽ sinh 3 biến thể theo thuộc tính của sản phẩm gốc, với mã mới, chưa có barcode và giá vốn.',
    ),
  ).toBeVisible()
  await page.getByRole('textbox', { name: 'Tên sản phẩm' }).fill('Áo choàng bản sao')
  await page.getByRole('textbox', { name: 'Mã nội bộ' }).fill('ACB')
  await page.getByRole('button', { name: 'Tạo sản phẩm' }).click()
  await expect(page).not.toHaveURL(/\/templates\/new\b/)
  await recordReady(page, 'Áo choàng bản sao')
  await settled(page)
  await expect(variantRow(page, 'S')).toContainText('ACB')
  await expect(variantRow(page, 'M')).toContainText('ACBA')
  await expect(variantRow(page, 'L')).toContainText('ACBB')
  const large = await openVariant(page, 'L')
  await expect(large.getByRole('textbox', { name: 'Barcode' })).toHaveValue('')
  await expect(large.getByRole('textbox', { name: 'Giá vốn' })).toHaveValue('')
})

test.describe('in English on a phone', () => {
  test.use({ viewport: MOBILE, locale: 'en-US' })

  test('the stock manager types the HS code on a variant line that fits the phone', async ({ page }) => {
    await signIn(page, 'stockkeeper', `${T}/robe-roles?lang=en`, 'en')
    await recordReady(page, 'Áo choàng chia nhóm')
    await settled(page)
    const row = await openVariant(page, 'S')
    await expect(row.getByRole('link', { name: 'Edit variant' })).toHaveCount(0)
    await expect(row.getByRole('textbox', { name: 'HS code' })).toBeEditable()
    await expect(row.getByRole('textbox', { name: 'Internal reference' })).toHaveCount(0)
    await expect(row.getByRole('heading', { name: 'Identification' })).toBeVisible()
    await fitsWidth(page)
  })
})
