import { writeFile } from 'node:fs/promises'
import type { Page, TestInfo } from '@playwright/test'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { test, expect } from '../product_backend/support.js'
import { countFixture } from './fixtures/count-adjustment.mjs'

// #2023: form 05-VT printed on A4 paper. Chromium lays the page out for print and the test reads the
// PDF's own pages back, so a page break is checked where the printer puts it, not on a screen of the
// same width. Every figure of a line is its own number (1000 + the line's number), so the test finds a
// whole line on one page.
const pad = (index: number) => String(index).padStart(2, '0')
const productName = (index: number) =>
  `Sản phẩm kiểm kê số ${index} — tên hàng dài gồm quy cách đóng gói, xuất xứ và ghi chú bảo quản để xuống dòng trên khổ A4`
const member = (index: number, long: boolean) => ({
  id: `member-${index}`,
  name: `Nguyễn Thị Thành Viên Số ${pad(index)}`,
  // A long title wraps over several lines of its cell, so a row could straddle a page break.
  title: long
    ? `Chức vụ ${index}: phó ban kiểm kê phụ trách kiểm đếm hàng hoá tại kho, xác nhận phẩm chất từng lô hàng, đối chiếu sổ sách kế toán với thẻ kho và ký xác nhận biên bản tổ T${pad(index)}`
    : `Thủ kho tổ T${pad(index)}`,
  role: `Vai trò ${pad(index)}`,
})
const paragraph = (index: number) =>
  `Đoạn ${index}: hội đồng thống nhất số liệu kiểm kê khớp sổ sách, đề nghị bộ phận kho tiếp tục theo dõi hàng cận hạn và báo cáo kế toán.`

/** The text of each PDF page, its runs joined by single spaces. */
async function pagesOf(pdf: Buffer) {
  const loading = getDocument({ data: new Uint8Array(pdf), useSystemFonts: false })
  const document = await loading.promise
  const pages: string[] = []
  for (let number = 1; number <= document.numPages; number++) {
    const content = await (await document.getPage(number)).getTextContent()
    pages.push(
      content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .normalize('NFC')
        .replace(/\s+/g, ' '),
    )
  }
  await loading.destroy()
  return pages
}
const occurrences = (page: string, text: string) => page.split(text).length - 1
/** How many times a figure stands as a word of its own on the page. */
const figures = (page: string, figure: string) =>
  (` ${page} `.match(new RegExp(`(?<= )${figure}(?= )`, 'g')) ?? []).length
const pagesWith = (pages: string[], text: string) =>
  pages.flatMap((page, index) => (page.includes(text) ? [index] : []))

/**
 * Seeds a done count of `lines` products with `members` on its committee and a resolution of
 * `paragraphs`, prints its valued copy as the manager on A4 and returns the text of each sheet.
 */
async function printedCount(
  page: Page,
  testInfo: TestInfo,
  options: { port: number; lines: number; members: number; longTitles: boolean; paragraphs: number },
) {
  const fixture = await countFixture(options.port)
  try {
    const setup = async (name: string, input: Record<string, unknown>) => {
      const result = await fixture.app.fixture.call(name, input, {
        scope: { company: 'test', branches: null },
      })
      if ((result.value as { ok?: boolean } | null)?.ok === false)
        throw new Error(`${name} refused the fixture`)
      return result.value as Record<string, unknown>[]
    }
    const productIds: string[] = []
    for (let index = 1; index <= options.lines; index++) {
      const template = `long-${index}`
      await setup('product.saveRecord', {
        id: template,
        name: productName(index),
        defaultCode: `LONG-${pad(index)}`,
        type: 'goods',
        uomId: 'each',
        listPrice: '2000',
        saleOk: true,
      })
      const productId = String((await setup('product.listVariants', { templateId: template }))[0]!.id)
      await setup('stock.configureProduct', { templateId: template, isStorable: true, tracking: 'none' })
      await setup('product.setCost', { productId, standardPrice: '1000' })
      await setup('stock.adjustInventory', {
        id: `opening-${index}`,
        productId,
        locationId: 'wh:stock',
        inventoryLocationId: 'adjustment',
        productUomId: 'each',
        countedQuantity: String(1000 + index),
      })
      productIds.push(productId)
    }
    // The count itself crosses HTTP as its people would: the keeper counts, the manager approves.
    const keeper = fixture.clients.get('keeper')!
    const manager = fixture.clients.get('manager')!
    const ok = async (call: Promise<{ value: unknown }>) => {
      const { value } = await call
      expect(value).toMatchObject({ ok: true })
      return value as { id: string }
    }
    const { id } = await ok(
      keeper.call('stock.startCountSession', { id: 'a4-count', warehouseId: 'wh', productIds, blind: false }),
    )
    const session = (
      await keeper.call<{ lines: { id: string; expected: string }[] }>('stock.getCountSession', { id })
    ).value
    expect(session.lines).toHaveLength(options.lines)
    await ok(
      keeper.call('stock.saveCountLines', {
        id,
        lines: session.lines.map((line) => ({ lineId: line.id, counted: line.expected })),
      }),
    )
    const committee = Array.from({ length: options.members }, (_, index) =>
      member(index + 1, options.longTitles),
    )
    const resolution = Array.from({ length: options.paragraphs }, (_, index) => paragraph(index + 1)).join(
      ' ',
    )
    await ok(keeper.call('stock.saveCountDetails', { id, committee, resolution }))
    await ok(keeper.call('stock.submitCountSession', { id }))
    await ok(manager.call('stock.approveCountSession', { id }))

    await page.goto(`${fixture.url}/_fixture/role/manager`)
    await page.goto(
      `${fixture.url}/admin/stock/count-session/${encodeURIComponent(id)}/print?lang=vi&values=1`,
    )
    await expect(page.getByText(productName(options.lines))).toBeVisible()
    // Chromium's own print margins when the page names none (0.4 in).
    const pdf = await page.pdf({
      format: 'A4',
      margin: { top: '0.4in', right: '0.4in', bottom: '0.4in', left: '0.4in' },
    })
    const pages = await pagesOf(pdf)
    await writeFile(testInfo.outputPath('05-vt-a4.pdf'), pdf)
    await writeFile(
      testInfo.outputPath('05-vt-a4-pages.txt'),
      pages.map((text, index) => `--- page ${index + 1}\n${text}`).join('\n'),
    )
    return { pages, committee }
  } finally {
    await fixture.close()
  }
}

/** The page each line of the count lies on; a line split over two pages or missing a figure fails. */
function linePages(pages: string[], lines: number) {
  return Array.from({ length: lines }, (_, offset) => {
    const index = offset + 1
    const figure = String(1000 + index)
    const at = pagesWith(pages, figure)
    expect.soft(at, `line ${index} is on one page`).toHaveLength(1)
    // Expected and counted in the quantity row, good quality in the quality row, under the line's title.
    expect.soft(figures(pages[at[0]!] ?? '', figure), `line ${index} is whole`).toBe(3)
    expect.soft(pages[at[0]!], `line ${index} title`).toContain(`LONG-${pad(index)}`)
    return at[0]!
  })
}

/** The resolution and the first signatures share a sheet, and every signature is whole. */
function closingPages(pages: string[], committee: ReturnType<typeof member>[], paragraphs: number) {
  const heading = pagesWith(pages, 'Ý kiến giải quyết')
  expect.soft(heading, 'the resolution is on one page').toHaveLength(1)
  const end = pagesWith(pages, `Đoạn ${paragraphs}:`)
  const signatures = committee.map((person) => {
    const name = pages.findLastIndex((text) => text.includes(person.name))
    expect
      .soft(
        pages.findLastIndex((text) => text.includes(person.role)),
        `${person.role} signs whole`,
      )
      .toBe(name)
    return name
  })
  expect.soft(signatures[0], 'the first signatures share the resolution’s last page').toBe(end[0])
  return { heading: heading[0], signatures }
}

test('2023 05-VT prints a long count on A4: whole rows and lines, repeated headers, nothing on a blank sheet', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000)
  // Twenty members (the most a count keeps), thirty products with long names and a long resolution.
  const lines = 30
  const paragraphs = 8
  const { pages, committee } = await printedCount(page, testInfo, {
    port: 4318,
    lines,
    members: 20,
    longTitles: true,
    paragraphs,
  })
  expect(pages.length).toBeGreaterThan(2)
  expect
    .soft(
      pages.findIndex((text) => !text.trim()),
      'a blank page',
    )
    .toBe(-1)

  // The screen's way back and its printing hint stay off the paper.
  expect.soft(pagesWith(pages, 'Quay lại phiên kiểm kê')).toEqual([])
  expect.soft(pagesWith(pages, 'Ctrl/⌘ + P')).toEqual([])

  // A committee row is never cut nor runs past the sheet's edge (its long title ends on the page of its
  // name), and every sheet that carries rows of the committee table repeats its header.
  const committeePages = new Set<number>()
  for (const person of committee) {
    const first = pages.findIndex((text) => text.includes(person.name))
    expect.soft(pages[first], person.name).toContain(person.title)
    committeePages.add(first)
  }
  expect.soft(committeePages.size, 'the committee table runs over a page break').toBeGreaterThan(1)
  for (const index of committeePages) expect.soft(pages[index], `page ${index + 1}`).toContain('Họ và tên')

  // A line lies on one sheet under its own headers.
  const at = linePages(pages, lines)
  const perPage = new Map<number, number>()
  for (const index of at) perPage.set(index, (perPage.get(index) ?? 0) + 1)
  expect.soft(perPage.size, 'the lines run over several pages').toBeGreaterThan(1)
  for (const [index, count] of perPage) {
    expect.soft(occurrences(pages[index]!, 'Trên sổ'), `page ${index + 1} headers`).toBe(count)
    expect.soft(occurrences(pages[index]!, 'Còn tốt'), `page ${index + 1} quality headers`).toBe(count)
  }

  const closing = closingPages(pages, committee, paragraphs)
  expect.soft(closing.heading, 'the resolution follows the last line').toBe(Math.max(...at))
  expect
    .soft(closing.signatures.every((page, index) => index === 0 || page >= closing.signatures[index - 1]!))
    .toBe(true)
})

test('2023 05-VT keeps its closing with the last line: resolution and six signatures never stand alone', async ({
  page,
}, testInfo) => {
  test.setTimeout(180_000)
  // Six members, the usual committee. The count's length puts the closing at the foot of a sheet,
  // where it would otherwise be cut from the last line or from its own signatures.
  const lines = 4
  const paragraphs = 4
  const { pages, committee } = await printedCount(page, testInfo, {
    port: 4319,
    lines,
    members: 6,
    longTitles: false,
    paragraphs,
  })
  expect(pages.length).toBeGreaterThan(1)
  const at = linePages(pages, lines)
  const closing = closingPages(pages, committee, paragraphs)
  expect.soft(closing.heading, 'the resolution follows the last line').toBe(Math.max(...at))
  expect.soft(new Set(closing.signatures).size, 'the six signatures share one sheet').toBe(1)
})
