import { randomUUID } from 'node:crypto'
import { DESKTOP, expect, expectSameDocument, signIn, test } from './support.js'

const AMENITIES = '/admin/hospitality/amenities'

test.use({ viewport: DESKTOP, locale: 'vi-VN' })
test.skip(process.env.E2E_PRODUCT_DEPLOYMENT === 'commerce', 'The KetSuite fixture includes Hospitality')

test('the hospitality amenity dialog keeps a refused POST and a successful retry in the same document', async ({
  page,
  ui,
}) => {
  ui.allow(/400 POST \/admin\/hospitality\/amenities|last screen alert: /u, 'the first POST omits its key')
  await signIn(page, 'admin', `${AMENITIES}?create=1`)
  await page.waitForFunction(() => Reflect.get(globalThis, '__ketNavigation'))

  const dialog = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Thêm tiện nghi' }) })
  const name = dialog.getByRole('textbox', { name: 'Tên', exact: true })
  const submit = dialog.getByRole('button', { name: 'Lưu tiện nghi' })
  const amenity = 'Máy lọc nước'
  await dialog.getByRole('textbox', { name: 'Mã', exact: true }).fill(`AM-${randomUUID().slice(0, 8)}`)
  await name.fill(amenity)
  const sameDocument = await expectSameDocument(page)
  const loads: string[] = []
  page.on('load', () => loads.push(page.url()))

  const url = `**${AMENITIES}*`
  await page.route(url, (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const body = new URLSearchParams(route.request().postData() ?? '')
    body.delete('requestKey')
    return route.continue({ postData: body.toString() })
  })
  const refusal = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().includes(AMENITIES),
  )
  await submit.click()
  expect((await refusal).status()).toBe(400)
  await expect(dialog.getByRole('alert')).toContainText('Chưa xác nhận được kết quả')
  await expect(name).toHaveValue(amenity)
  await expect(submit).toBeEnabled()
  await sameDocument()

  await page.unroute(url)
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().includes(AMENITIES),
  )
  await submit.click()
  expect((await saved).status()).toBe(303)
  await expect(page).toHaveURL(new RegExp(`${AMENITIES}\\?status=saved$`))
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(amenity, { exact: true })).toBeVisible()
  await sameDocument()
  expect(loads).toEqual([])
})
