import type { Locator, Page, Route } from '@playwright/test'
import { DESKTOP, expect, fixtureFile, openVariant, recordReady, signIn, test } from './support.js'

test.use({ locale: 'vi-VN' })

const PHONE = { width: 390, height: 844 }

/** The product's own picture grid, and the grid of one variant once its row is open. */
const productGrid = (page: Page) => page.getByRole('group', { name: 'Ảnh sản phẩm' })
const variantGrid = (row: Locator) => row.getByRole('group', { name: 'Ảnh biến thể' })

/** The saved pictures of a grid: the tiles that open in the viewer. */
const saved = (grid: Locator) =>
  grid
    .getByRole('listitem')
    .filter({ has: grid.page().getByRole('button', { name: /^Xem /, disabled: false }) })

/** The count before the test's own upload: read once the grid has drawn, not while the page is still loading. */
const settledCount = async (grid: Locator) => {
  await expect(grid.getByRole('button', { name: /^Thêm ảnh/ })).toBeVisible()
  return saved(grid).count()
}

/** A card on its way up or failed: the design system marks it, and a saved picture of the same name is not it. */
const cardWith = (grid: Locator, status: 'uploading' | 'error') =>
  grid.locator(`[data-ui="picture-grid-item"][data-status="${status}"]`)

const pick = (grid: Locator, file: string) =>
  grid.locator('input[type="file"]').setInputFiles(fixtureFile(file))

/** Holds every upload of the page until `release()`: the upload is a POST to `/files`. */
const holdUploads = async (page: Page) => {
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const handler = async (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    await gate
    return route.fallback()
  }
  await page.route('**/files', handler)
  return {
    release,
    stop: () => page.unroute('**/files', handler),
  }
}

const refuseUploads = async (page: Page) => {
  const handler = async (route: Route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    return route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Kho lưu trữ tạm thời không dùng được' }),
    })
  }
  await page.route('**/files', handler)
  return { stop: () => page.unroute('**/files', handler) }
}

for (const [name, viewport] of [
  ['1440', DESKTOP],
  ['390', PHONE],
] as const) {
  test.describe(`${name}px`, () => {
    test.use({ viewport })

    test('a product picture shows the design system uploading card, then the saved picture', async ({
      page,
    }) => {
      await signIn(page, 'admin', '/admin/product/templates/upload-states')
      await recordReady(page, 'Sữa rửa mặt tải ảnh')
      const grid = productGrid(page)
      const before = await settledCount(grid)
      const name_ = page.getByRole('textbox', { name: 'Tên sản phẩm' })
      await name_.fill('Tên đang sửa dở')
      const held = await holdUploads(page)

      await pick(grid, 'serum-front.png')
      // While the file travels the card says so, and the page stays usable.
      const card = cardWith(grid, 'uploading')
      await expect(card).toBeVisible()
      await expect(card.getByRole('progressbar')).toBeVisible()
      // Nothing to take off a picture still travelling.
      await expect(card.getByRole('button', { name: /^Gỡ / })).toBeDisabled()
      await expect(page.getByRole('textbox', { name: 'Tên sản phẩm' })).toBeEnabled()
      await expect(saved(grid)).toHaveCount(before)
      await page.screenshot({ path: test.info().outputPath(`product-uploading-${name}.png`) })

      held.release()
      await expect(saved(grid)).toHaveCount(before + 1)
      await expect(cardWith(grid, 'uploading')).toHaveCount(0)
      await expect(name_).toHaveValue('Tên đang sửa dở')
      await held.stop()
    })

    test('a refused product picture shows the error card, and Retry sends it again', async ({ page, ui }) => {
      ui.allow(/\/files/u, 'the upload is refused on purpose')
      await signIn(page, 'admin', '/admin/product/templates/upload-states')
      await recordReady(page, 'Sữa rửa mặt tải ảnh')
      const grid = productGrid(page)
      const before = await settledCount(grid)
      const name_ = page.getByRole('textbox', { name: 'Tên sản phẩm' })
      await name_.fill('Tên đang sửa dở')
      const refused = await refuseUploads(page)

      await pick(grid, 'serum-box.png')
      const card = cardWith(grid, 'error')
      await expect(card).toContainText('Kho lưu trữ tạm thời không dùng được')
      await expect(saved(grid)).toHaveCount(before)
      await expect(name_).toHaveValue('Tên đang sửa dở')
      await page.screenshot({ path: test.info().outputPath(`product-error-${name}.png`) })

      await refused.stop()
      await card.getByRole('button', { name: /^Thử lại / }).click()
      await expect(saved(grid)).toHaveCount(before + 1)
      await expect(cardWith(grid, 'error')).toHaveCount(0)
    })

    test('a failed picture can be removed without touching the saved ones', async ({ page, ui }) => {
      ui.allow(/\/files/u, 'the upload is refused on purpose')
      await signIn(page, 'admin', '/admin/product/templates/upload-states')
      await recordReady(page, 'Sữa rửa mặt tải ảnh')
      const grid = productGrid(page)
      const before = await settledCount(grid)
      await refuseUploads(page)

      await pick(grid, 'serum-box.png')
      const card = cardWith(grid, 'error')
      await expect(card).toContainText('Kho lưu trữ tạm thời không dùng được')
      await card.getByRole('button', { name: /^Gỡ / }).click()
      await expect(card).toHaveCount(0)
      await expect(saved(grid)).toHaveCount(before)
    })

    test('a variant picture shows the uploading card, then the picture; a refusal shows the error', async ({
      page,
      ui,
    }) => {
      ui.allow(/\/files/u, 'the upload is refused on purpose')
      await signIn(page, 'admin', '/admin/product/templates/upload-states')
      await recordReady(page, 'Sữa rửa mặt tải ảnh')
      const row = await openVariant(page, '30ml')
      const grid = variantGrid(row)
      const before = await settledCount(grid)

      const held = await holdUploads(page)
      await pick(grid, 'serum-front.png')
      const card = cardWith(grid, 'uploading')
      await expect(card.getByRole('progressbar')).toBeVisible()
      await expect(card.getByRole('button', { name: /^Gỡ / })).toBeDisabled()
      await page.screenshot({ path: test.info().outputPath(`variant-uploading-${name}.png`) })
      held.release()
      await expect(saved(grid)).toHaveCount(before + 1)
      await held.stop()

      const refused = await refuseUploads(page)
      await pick(grid, 'serum-box.png')
      const failed = cardWith(grid, 'error')
      await expect(failed).toContainText('Kho lưu trữ tạm thời không dùng được')
      await page.screenshot({ path: test.info().outputPath(`variant-error-${name}.png`) })
      await refused.stop()
      await failed.getByRole('button', { name: /^Thử lại / }).click()
      await expect(saved(grid)).toHaveCount(before + 2)
    })
  })
}
