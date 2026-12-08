import type { Locator, Page } from '@playwright/test'
import { DESKTOP, expect, fixtureFile, recordReady, signIn, test } from './support.js'

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

/** The product's own picture grid, and the grid of the variant whose page is open. */
const productGrid = (page: Page) => page.getByRole('group', { name: 'Ảnh sản phẩm' })
const variantGrid = (page: Page) => page.getByRole('group', { name: 'Ảnh biến thể' })

/** The saved pictures of a grid: the tiles that open in the viewer; the add tile is not one. */
const saved = (grid: Locator) =>
  grid
    .getByRole('listitem')
    .filter({ has: grid.page().getByRole('button', { name: /^Xem /, disabled: false }) })

/** Picking a file in the grid sends it at once: there is no dialog and no separate send step. */
const pick = (grid: Locator, file: string) =>
  grid.locator('input[type="file"]').setInputFiles(fixtureFile(file))

test('adds the first image from a file and it becomes the cover', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/soap-upload')
  await recordReady(page, 'Xà phòng cần ảnh')
  const grid = productGrid(page)
  await expect(grid.getByRole('button', { name: /^Thêm ảnh/ })).toBeVisible()
  await expect(saved(grid)).toHaveCount(0)
  await pick(grid, 'serum-front.png')
  await expect(saved(grid)).toHaveCount(1)
  await expect(saved(grid).first().getByRole('button', { name: 'Xem Ảnh bìa' })).toBeVisible()
  // The image is served back, not only previewed from the picked file.
  await expect
    .poll(() =>
      saved(grid)
        .first()
        .locator('img')
        .first()
        .evaluate((img) => (img as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0)

  await page.reload()
  await recordReady(page, 'Xà phòng cần ảnh')
  await expect(saved(productGrid(page))).toHaveCount(1)
})

test('removing an image leaves the others, and the first stays the cover', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/balm-remove')
  await recordReady(page, 'Son dưỡng bỏ ảnh')
  const grid = productGrid(page)
  await expect(saved(grid)).toHaveCount(2)
  await expect(saved(grid).first().getByRole('button', { name: 'Xem Ảnh bìa' })).toBeVisible()
  await saved(grid).nth(1).getByRole('button', { name: 'Gỡ Ảnh cần gỡ' }).click()
  // Taking a picture off asks first.
  const confirm = page.getByRole('dialog')
  await expect(confirm).toContainText('Ảnh kế tiếp trở thành ảnh bìa.')
  await confirm.getByRole('button', { name: 'Tiếp tục' }).click()
  await expect(confirm).toBeHidden()
  await expect(saved(grid)).toHaveCount(1)
  await expect(grid.getByRole('button', { name: 'Xem Ảnh cần gỡ' })).toHaveCount(0)

  await page.reload()
  await recordReady(page, 'Son dưỡng bỏ ảnh')
  await expect(saved(productGrid(page))).toHaveCount(1)
  await expect(saved(productGrid(page)).first().getByRole('button', { name: 'Xem Ảnh bìa' })).toBeVisible()
})

test('moving an image to the front makes it the cover, and the new order stays', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/balm-media')
  await recordReady(page, 'Son dưỡng có ảnh')
  const grid = productGrid(page)
  await expect(saved(grid)).toHaveCount(2)
  await expect(saved(grid).first().getByRole('button', { name: 'Xem Ảnh bìa' })).toBeVisible()
  await expect(saved(grid).nth(1).getByRole('button', { name: 'Xem Son dưỡng mặt bên' })).toBeVisible()
  // The Move handle follows the arrow keys: a picture moved to the start becomes the cover.
  const handle = saved(grid).nth(1).getByRole('button', { name: 'Kéo để đổi vị trí Son dưỡng mặt bên' })
  await handle.focus()
  await handle.press('Home')
  await expect(saved(grid).first().getByRole('button', { name: 'Xem Ảnh bìa' })).toBeVisible()
  await expect(saved(grid).nth(1).getByRole('button', { name: 'Xem Son dưỡng mặt trước' })).toBeVisible()

  // The order is saved, not only drawn.
  await page.reload()
  await recordReady(page, 'Son dưỡng có ảnh')
  const after = saved(productGrid(page))
  await expect(after).toHaveCount(2)
  await expect(after.nth(1).getByRole('button', { name: 'Xem Son dưỡng mặt trước' })).toBeVisible()
})

test('a variant takes its own image on its page', async ({ page }) => {
  await signIn(
    page,
    'admin',
    '/admin/product/templates/gel-variants/variants/gel-variants:capacity-30ml?tab=media',
  )
  await recordReady(page, '30ml')
  const grid = variantGrid(page)
  await expect(grid.getByRole('button', { name: /^Thêm ảnh/ })).toBeVisible()
  await expect(saved(grid)).toHaveCount(0)
  // Choosing a file sends it.
  await pick(grid, 'serum-box.png')
  await expect(saved(grid)).toHaveCount(1)
})

test('a variant image picked before the page has finished loading is still sent', async ({ page }) => {
  // The upload control's script arrives late, as on a slow connection: the file is chosen in the
  // server's copy of the form, before anything listens for it.
  let late = 0
  await page.route(/\/product-variant\.mjs(\?|$)/u, async (route) => {
    late += 1
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.continue()
  })
  await signIn(page, 'admin', '/admin/product/templates/gel-variants/variants/gel-variants:default?tab=media')
  await recordReady(page, '15ml')
  const grid = variantGrid(page)
  await expect(grid.getByRole('button', { name: /^Thêm ảnh/ })).toBeVisible()
  await expect(saved(grid)).toHaveCount(0)
  await pick(grid, 'serum-box.png')
  await expect(saved(grid)).toHaveCount(1)
  // The script was held back, so the file was indeed picked before it ran.
  expect(late).toBeGreaterThan(0)
})
