import {
  DESKTOP,
  evidence,
  expect,
  fitsWidth,
  MOBILE,
  recordReady,
  refusedAsEmpty,
  settled,
  signIn,
  test,
  variantRow,
} from './support.js'

test.use({ viewport: DESKTOP, locale: 'vi-VN' })

const rail = (page: import('@playwright/test').Page) => page.getByRole('complementary', { name: 'Tóm tắt' })

test('reads one product: the figures, the rail and every section of the page', async ({ page }, info) => {
  await signIn(page, 'admin', '/admin/product/templates/serum')
  await recordReady(page, 'Serum B5 phục hồi 30ml')
  for (const name of ['Về danh sách', 'Lưu trữ', 'Lưu thay đổi'])
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  // A duplicate opens an unsaved create page, so it is a link.
  await expect(page.getByRole('link', { name: 'Nhân bản', exact: true })).toBeVisible()

  // A complete product has nothing to fix, so the rail starts at its completeness.
  await expect(rail(page).getByRole('heading', { name: 'Cần xử lý' })).toHaveCount(0)
  await expect(rail(page).getByRole('progressbar', { name: 'Đủ thông tin để bán' })).toBeVisible()
  await expect(rail(page).getByRole('definition').first()).toHaveText('SR-B5-30')

  // The figures: stock on hand, margin from the saved cost.
  await expect(page.getByRole('article').filter({ hasText: 'Tồn kho' })).toContainText('40 Cái')
  await expect(page.getByRole('article').filter({ hasText: 'Biên lợi nhuận' })).toContainText('57,1%')
  await expect(page.getByRole('article').filter({ hasText: 'Biên lợi nhuận' })).toContainText(
    'Lãi 200.000 ₫ mỗi Cái',
  )

  for (const section of [
    'Thông tin chung',
    'Hình ảnh',
    'Giá & lợi nhuận',
    'Kho & vận chuyển',
    'Tồn theo kho',
    'Biến thể',
    'Nhà cung cấp',
    'Hoạt động',
  ])
    await expect(page.getByRole('heading', { level: 2, name: section, exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Tên sản phẩm' })).toHaveValue('Serum B5 phục hồi 30ml')
  await expect(page.getByRole('textbox', { name: 'Barcode' })).toHaveValue('8938501230010')
  await expect(page.getByRole('textbox', { name: 'Giá bán' })).toHaveValue('350.000')
  await expect(page.getByRole('textbox', { name: 'Giá vốn' })).toHaveValue('150.000')

  // The cover is the first image; stock is per warehouse, and stock on hand locks the unit.
  // Each saved picture is a tile that opens in the viewer; the add tile is not a picture.
  const images = page
    .getByRole('group', { name: 'Ảnh sản phẩm' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: /^Xem / }) })
  await expect(images).toHaveCount(2)
  await expect(images.first().getByRole('button', { name: 'Xem Ảnh bìa' })).toBeVisible()
  await expect(images.nth(1).getByRole('button', { name: 'Xem Hộp serum' })).toBeVisible()
  const stock = page
    .getByRole('table', { name: 'Tồn theo kho' })
    .getByRole('row', { name: /Kho Hồ Chí Minh/ })
  await expect(stock.getByRole('cell').nth(1)).toHaveText('40')
  const unit = page.getByRole('combobox', { name: 'Đơn vị tính', exact: true })
  await expect(unit).toBeDisabled()
  await expect(unit).toHaveText('Cái')
  await evidence(page, info, 'serum')
})

test('what a product still lacks is listed, and each item leads to its field', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/cream')
  await recordReady(page, 'Kem dưỡng ẩm ban đêm')
  await expect(rail(page).getByRole('heading', { name: 'Cần xử lý' })).toBeVisible()
  await expect(rail(page)).toContainText('2 biến thể đang bán chưa có barcode')
  await expect(rail(page).getByRole('progressbar', { name: 'Đã có 1/7 thông tin' })).toBeVisible()
  const description = rail(page).getByRole('link', { name: 'Mô tả bán hàng' })
  await expect(description).toHaveAttribute('href', '#product-record-description')
  // The field starts below the fold, so reaching it is the link's doing (the page once swallowed it).
  const field = page.getByRole('textbox', { name: 'Mô tả bán hàng' })
  await expect(field).not.toBeInViewport()
  await description.click()
  await expect(field).toBeInViewport()
  await expect(field).toBeFocused()

  // With variants, codes and costs live on each variant.
  await expect(variantRow(page, '30ml')).toBeVisible()
  await expect(variantRow(page, '50ml')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Mã nội bộ' })).toHaveCount(0)
})

test('edits a product and the change holds after a reload', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/toner-edit')
  await recordReady(page, 'Toner cân bằng (sửa)')
  await page.getByRole('textbox', { name: 'Tên sản phẩm' }).fill('Toner cân bằng da')
  await page.getByRole('textbox', { name: 'Giá bán' }).fill('235000')
  await page.getByRole('textbox', { name: 'Mô tả bán hàng' }).fill('Cân bằng độ ẩm sau rửa mặt.')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await recordReady(page, 'Toner cân bằng da')

  await page.reload()
  await recordReady(page, 'Toner cân bằng da')
  await expect(page.getByRole('textbox', { name: 'Giá bán' })).toHaveValue('235.000')
  await expect(page.getByRole('textbox', { name: 'Mô tả bán hàng' })).toHaveValue(
    'Cân bằng độ ẩm sau rửa mặt.',
  )
})

test('a product without a name is not saved', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/toner-edit')
  const name = page.getByRole('textbox', { name: 'Tên sản phẩm' })
  await expect(name).not.toHaveValue('')
  const before = await name.inputValue()
  await name.fill('')
  await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
  await refusedAsEmpty(name)

  await page.reload()
  await recordReady(page, before)
})

test('archives a product and restores it', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/toner-archive')
  await recordReady(page, 'Toner cân bằng (lưu trữ)')
  // Both ways ask first, in a small dialog that says what changes.
  await page.getByRole('button', { name: 'Lưu trữ', exact: true }).click()
  const archive = page.getByRole('dialog', { name: 'Lưu trữ' })
  await expect(archive).toContainText('có thể khôi phục bất cứ lúc nào')
  await archive.getByRole('textbox', { name: 'Lý do lưu trữ' }).fill('Hết mùa bán')
  await archive.getByRole('button', { name: 'Lưu trữ' }).click()
  await expect(archive).toBeHidden()
  const restoreButton = page.getByRole('button', { name: 'Khôi phục', exact: true })
  await expect(restoreButton).toBeVisible()
  await expect(page.getByText('Đang bán', { exact: true })).toHaveCount(0)

  await page.reload()
  await recordReady(page, 'Toner cân bằng (lưu trữ)')
  // The history says who archived it and why.
  const history = page.getByRole('list', { name: 'Lịch sử trạng thái' })
  await expect(history).toContainText('Quản trị sản phẩm')
  await expect(history).toContainText('Hết mùa bán')
  await restoreButton.click()
  const restore = page.getByRole('dialog', { name: 'Khôi phục' })
  await restore.getByRole('button', { name: 'Khôi phục' }).click()
  await expect(restore).toBeHidden()
  await expect(page.getByRole('button', { name: 'Lưu trữ', exact: true })).toBeVisible()
  await expect(page.getByText('Đang bán', { exact: true })).toBeVisible()
})

test('duplicates a product into a new one without its code', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/toner-copy')
  await recordReady(page, 'Toner để nhân bản')
  // Duplicating opens the create page filled from the source; nothing is written until it is created.
  await page.getByRole('link', { name: 'Nhân bản', exact: true }).click()
  await expect(page).toHaveURL(/\/templates\/new\?duplicate=toner-copy\b/)
  await recordReady(page, 'Tạo sản phẩm')
  const copyName = page.getByRole('textbox', { name: 'Tên sản phẩm' })
  await expect(copyName).toHaveValue('Toner để nhân bản (bản sao)')
  await copyName.fill('Toner nhân bản cho quầy 2')
  // The code is the copy's own: it starts empty, the price comes along.
  const code = page.getByRole('textbox', { name: 'Mã nội bộ' })
  await expect(code).toHaveValue('')
  await expect(page.getByRole('textbox', { name: 'Giá bán' })).toHaveValue('220.000')
  await code.fill('TONER-Q2')
  await page.getByRole('button', { name: 'Tạo sản phẩm' }).click()
  await expect(page).not.toHaveURL(/\/templates\/(?:new|toner-copy)\b/)
  await recordReady(page, 'Toner nhân bản cho quầy 2')
  await expect(page.getByRole('textbox', { name: 'Mã nội bộ' })).toHaveValue('TONER-Q2')
  await expect(page.getByRole('textbox', { name: 'Giá bán' })).toHaveValue('220.000')
})

test('creates a product from the new page', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/new')
  await recordReady(page, 'Tạo sản phẩm')
  // A new product has no unit yet, and its unit is required: it is chosen from the picker.
  const unit = page.getByRole('combobox', { name: 'Đơn vị tính', exact: true })
  await expect(unit).toHaveText('Chọn một bản ghi')
  await unit.click()
  // The options are the listbox the combobox controls.
  await page
    .locator(`[id="${await unit.getAttribute('aria-controls')}"]`)
    .getByRole('option', { name: /^Cái/ })
    .click()
  await expect(unit).toHaveText('Cái')
  await page.getByRole('textbox', { name: 'Tên sản phẩm' }).fill('Sữa rửa mặt dịu nhẹ')
  await page.getByRole('textbox', { name: 'Mã nội bộ' }).fill('SRM-001')
  await page.getByRole('textbox', { name: 'Giá bán' }).fill('185000')
  await page.getByRole('button', { name: 'Tạo sản phẩm' }).click()
  await expect(page).not.toHaveURL(/\/templates\/new\b/)
  await recordReady(page, 'Sữa rửa mặt dịu nhẹ')

  await page.reload()
  await recordReady(page, 'Sữa rửa mặt dịu nhẹ')
  await expect(page.getByRole('textbox', { name: 'Mã nội bộ' })).toHaveValue('SRM-001')
  await expect(page.getByRole('textbox', { name: 'Giá bán' })).toHaveValue('185.000')
  await expect(page.getByRole('combobox', { name: 'Đơn vị tính', exact: true })).toHaveText('Cái')
})

test('the unit picker creates a unit, and its More list offers no Edit', async ({ page }, info) => {
  await signIn(page, 'admin', '/admin/product/templates/new')
  await recordReady(page, 'Tạo sản phẩm')
  const unit = page.getByRole('combobox', { name: 'Đơn vị tính', exact: true })
  await unit.click()
  await page.locator('[id$="uomId-relation-menu"]').getByRole('searchbox').fill('Hũ')
  await page.getByRole('button', { name: 'Tạo “Hũ”' }).click()
  const create = page.getByRole('dialog', { name: 'Đơn vị tính mới' })
  await expect(create.getByRole('textbox')).toHaveValue('Hũ')
  await create.getByRole('button', { name: 'Lưu', exact: true }).click()
  await expect(create).toBeHidden()
  await expect(unit).toHaveText('Hũ')

  // `uom.createUnit` changes no unit that exists, so the More list offers no Edit on any row:
  // renames and conversions stay on the units screen.
  await unit.click()
  await page.getByRole('button', { name: 'Xem thêm…' }).click()
  const browse = page.getByRole('dialog', { name: 'Đơn vị tính' })
  const rows = browse.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Chọn' }) })
  await expect(rows.filter({ hasText: 'Hũ' })).toHaveCount(1)
  await expect(browse.getByRole('button', { name: /Sửa/ })).toHaveCount(0)
  await expect(browse.getByRole('menuitem', { name: 'Sửa' })).toHaveCount(0)
  await evidence(page, info, 'unit-more-no-edit')
})

test('a new product without a name is not created', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/new')
  await recordReady(page, 'Tạo sản phẩm')
  await page.getByRole('button', { name: 'Tạo sản phẩm' }).click()
  await refusedAsEmpty(page.getByRole('textbox', { name: 'Tên sản phẩm' }))
  await expect(page).toHaveURL(/\/templates\/new\b/)
})

test('the screen guide opens from the rail and Escape closes it', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/serum')
  await recordReady(page, 'Serum B5 phục hồi 30ml')
  await settled(page)
  const trigger = page.getByRole('button', { name: 'Hướng dẫn màn hình' })
  await trigger.click()
  const guide = page.getByRole('heading', { name: 'Trang sản phẩm' })
  await expect(guide).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Nhân bản và lưu trữ' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide).toBeHidden()
  await expect(trigger).toBeFocused()
})

test('reads in English', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/serum?lang=en', 'en')
  await recordReady(page, 'Serum B5 phục hồi 30ml')
  for (const name of ['Back to list', 'Save changes'])
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible()
  await expect(
    page.getByRole('heading', { level: 2, name: 'General information', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Product name' })).toHaveValue('Serum B5 phục hồi 30ml')
})

test.describe('on a phone', () => {
  test.use({ viewport: MOBILE })

  test('the page fits the screen and keeps its commands', async ({ page }, info) => {
    await signIn(page, 'admin', '/admin/product/templates/serum')
    await recordReady(page, 'Serum B5 phục hồi 30ml')
    await expect(page.getByRole('button', { name: 'Lưu thay đổi' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Tên sản phẩm' })).toBeVisible()
    await fitsWidth(page)
    await evidence(page, info, 'serum-phone')
  })
})

test('a stacked rail lays its cards side by side, and in one column on a phone', async ({ page }) => {
  await signIn(page, 'admin', '/admin/product/templates/serum')
  await recordReady(page, 'Serum B5 phục hồi 30ml')
  const cards = page.locator('[data-ui="record-page-aside"] > [data-ui="stack"] > *')
  const boxes = async () => Promise.all([0, 1].map(async (index) => (await cards.nth(index).boundingBox())!))
  // At 1440 the rail sits above the record at the page's width: its cards share one row.
  let [first, second] = await boxes()
  expect(second!.y).toBe(first!.y)
  expect(second!.x).toBeGreaterThanOrEqual(first!.x + first!.width)
  await fitsWidth(page)
  await page.setViewportSize(MOBILE)
  ;[first, second] = await boxes()
  expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height)
  await fitsWidth(page)
})
