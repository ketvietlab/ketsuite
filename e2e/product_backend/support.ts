import { mkdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test as base, expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import { PASSWORD } from './fixtures/users.mjs'

export { expect }

/**
 * What a person would see go wrong on a screen, read from the page as it stands: an alert
 * showing, a message key or error code instead of words, a value the page failed to format.
 */
export const visibleProblems = async (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const problems: string[] = []
    const shown = (element: Element) => {
      const box = element.getBoundingClientRect()
      return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden'
    }
    for (const alert of document.querySelectorAll('[role="alert"]'))
      if (shown(alert) && (alert.textContent ?? '').trim())
        problems.push(`alert: ${(alert.textContent ?? '').trim().replace(/\s+/gu, ' ').slice(0, 160)}`)
    const text = document.body?.innerText ?? ''
    const leaks = [
      // A message key the screen printed instead of its words: `product_backend.create.title`.
      /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)*(?:\.[a-zA-Z][a-zA-Z0-9]*){2,}\b/gu,
      /\b(?:recordModal|ws|search|validation|backend)\.[a-zA-Z][a-zA-Z0-9]*\b/gu,
      /\bE_[A-Z][A-Z_]{2,}\b/gu,
      /\[object Object\]|\bundefined\b|\bNaN\b|Invalid Date/gu,
    ]
    for (const pattern of leaks)
      for (const match of text.match(pattern) ?? []) problems.push(`on screen: ${match}`)
    return problems
  })

type UiGuard = {
  /** Tolerates a problem this test brings about on purpose, and says why. */
  allow: (pattern: RegExp, why: string) => void
  /** Reads the screen as it stands now, for a test that walks several screens. */
  check: (where: string) => Promise<void>
}

/**
 * Every spec runs under this guard: an uncaught exception, a console error, a request the
 * server refused or that failed, and anything on the last screen a person would read as an
 * error fail the test, unless the test says it brought that about on purpose.
 */
export const test = base.extend<{ ui: UiGuard }>({
  ui: [
    async ({ page }, use) => {
      const problems: string[] = []
      const allowed: RegExp[] = []
      page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`))
      page.on('console', (message) => {
        // A refused resource is reported below with its address; the console line has none.
        if (message.type() === 'error' && !message.text().startsWith('Failed to load resource'))
          problems.push(`console: ${message.text().slice(0, 200)}`)
      })
      page.on('response', (response) => {
        if (response.status() < 400) return
        const url = new URL(response.url())
        problems.push(`${response.status()} ${response.request().method()} ${url.pathname}${url.search}`)
      })
      page.on('requestfailed', (request) => {
        const failure = request.failure()?.errorText ?? ''
        // Leaving a page cancels what it was still loading; that is not a failure anyone sees.
        if (failure.includes('ERR_ABORTED')) return
        const url = new URL(request.url())
        problems.push(`failed ${request.method()} ${url.pathname}: ${failure}`)
      })
      const guard: UiGuard = {
        allow: (pattern) => {
          allowed.push(pattern)
        },
        check: async (where) => {
          for (const problem of await visibleProblems(page)) problems.push(`${where} ${problem}`)
        },
      }
      await use(guard)
      if (!page.isClosed()) await guard.check('last screen').catch(() => {})
      const unexpected = problems.filter((problem) => !allowed.some((pattern) => pattern.test(problem)))
      expect(unexpected, 'what a person would have seen go wrong').toEqual([])
    },
    { auto: true },
  ],
})

const here = dirname(fileURLToPath(import.meta.url))
const artifacts = join(here, 'artifacts')

/** A file the fixtures ship, for the upload a person would make. */
export const fixtureFile = (name: string) => join(here, 'fixtures', name)

export const DESKTOP = { width: 1440, height: 900 }
export const MOBILE = { width: 390, height: 844 }

// Posted from the page, as its own form is: the session cookie is Secure, which the browser sends on
// this loopback origin but Playwright's own request client does not, so `page.request` calls in
// anonymously and every guarded route answers 403 whoever signed in.
export const post = (page: Page, url: string, data: unknown) =>
  page.evaluate(
    async ([url, data]) => {
      const response = await fetch(url as string, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data),
      })
      const text = await response.text()
      let body: unknown = null
      try {
        body = JSON.parse(text)
      } catch {}
      return { status: response.status, body }
    },
    [url, data] as const,
  )

/** Signs in through the login form, the way a person does, and lands on `next`. */
export const signIn = async (
  page: Page,
  login:
    | 'admin'
    | 'viewer'
    | 'reader'
    | 'outsider'
    | 'stockkeeper'
    | 'thukho'
    | 'thungan'
    | 'xemlenh'
    | 'bookkeeper'
    | `role-${string}` = 'admin',
  next = '/admin/product/templates',
  lang: 'vi' | 'en' = 'vi',
) => {
  await page.goto(`/login?lang=${lang}&next=${encodeURIComponent(next)}`)
  await page.locator('input[name="login"]').fill(login)
  await page.locator('input[name="password"]').fill(PASSWORD)
  await page.locator('button[type="submit"]').click()
  await expect(page).not.toHaveURL(/\/login/)
  // The screen's scripts (islands, Help, menus) are wired once the page has loaded.
  await page.waitForLoadState('load')
}

/**
 * A server-rendered screen's islands have loaded their bundles and taken over their markup.
 * They do so after the load event, and text typed into the server's copy of a control is lost.
 */
export const settled = async (page: Page) => {
  await page.waitForLoadState('networkidle')
}

/** Captures the current document and returns a check that a command kept it. */
export const expectSameDocument = async (page: Page) => {
  await page.evaluate(() => Reflect.set(window, '__sameDocument', true))
  return async () => expect(await page.evaluate(() => Reflect.get(window, '__sameDocument'))).toBe(true)
}

/** The browser refuses to submit a required field left empty, before anything reaches the server. */
export const refusedAsEmpty = async (field: Locator) => {
  await expect
    .poll(() => field.evaluate((element) => (element as HTMLInputElement).validity.valueMissing))
    .toBe(true)
}

/** The product list has finished its read: its rows are on screen and nothing is loading. */
export const listReady = async (page: Page) => {
  await expect(page.locator('[data-product-list="true"]')).toHaveAttribute('aria-busy', 'false')
}

/** A product's own page has rendered its record: the heading carries the product's name. */
export const recordReady = async (page: Page, name: string | RegExp) => {
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}

/** A new product's unit is required and starts empty: picks the unit called `name` from its picker. */
export const chooseUnit = async (page: Page, name = 'Cái', label = 'Đơn vị tính') => {
  const unit = page.getByRole('combobox', { name: label, exact: true })
  await unit.click()
  await page
    .locator(`[id="${await unit.getAttribute('aria-controls')}"]`)
    .getByRole('option', { name: new RegExp(`^${name}`, 'u') })
    .click()
  await expect(unit).toHaveText(name)
}

/** A row of the product list (table view), by the product's name. */
export const productRow = (page: Page, name: string) =>
  page.locator('[data-product-list="true"] tbody tr').filter({ hasText: name })

/** Names of the rows the list shows, top to bottom (the name line, without the code under it). */
export const rowNames = async (page: Page) =>
  page
    .locator('[data-product-list="true"] [data-ui="ft-row-link"]')
    .evaluateAll((links) =>
      links.map((link) => (link.querySelector('[data-ui="text"]')?.textContent ?? '').trim()),
    )

/** Opens a SearchFilter menu (Loại, Trạng thái, Nhóm…) and picks one of its options. */
export const pickFromMenu = async (page: Page, menu: RegExp, option: string) => {
  const search = page.getByRole('search', { name: 'Tìm và lọc sản phẩm' })
  await search.getByRole('button', { name: menu }).click()
  await search.getByRole('button', { name: option, exact: true }).click()
}

/** A quotation's or an order's lines grid on its page (D33b: draft, sent and confirmed alike). */
export const quotationGrid = (page: Page) =>
  page.locator('[data-ui="record-page"]').getByRole('grid', { name: 'Sản phẩm' })

/** A row of the lines grid holding this text; a regex keeps "Cái" from also finding "Lốc 4 cái". */
export const gridLine = (page: Page, text: string | RegExp) =>
  quotationGrid(page).getByRole('row').filter({ hasText: text })

/**
 * Adds a line from the keyboard as a seller would: the product searched on the server (its option
 * reads code then name), then, past the description, the unit if one is given, then the quantity.
 */
export const addGridLine = async (
  page: Page,
  line: { search: string; option: RegExp; unit?: RegExp; quantity?: string },
) => {
  await page.locator('[data-ui="record-page"]').getByRole('button', { name: 'Thêm dòng' }).click()
  await page.keyboard.type(line.search)
  await page.getByRole('option', { name: line.option }).click()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  if (line.unit) {
    await page.keyboard.press('Enter')
    await page.getByRole('listbox', { name: 'Đơn vị tính' }).getByRole('option', { name: line.unit }).click()
  }
  await page.keyboard.press('Tab')
  if (line.quantity) {
    await page.keyboard.type(line.quantity)
    await page.keyboard.press('Enter')
  }
}

/** Saves the grid's lines at once and waits for the page to read them back. */
export const saveGridLines = async (page: Page) => {
  await page.locator('[data-ui="record-page"]').getByRole('button', { name: 'Lưu các dòng' }).click()
  await expect(quotationGrid(page).locator('[data-unsaved="true"]')).toHaveCount(0)
}

/** The product page's variant card (#2144): attribute tags above, one Disclosure per variant. */
export const variantCard = (page: Page) => page.locator('#product-record-variants')

/** A variant of the card, by the values its row is named after (`S`, `30ml`, `Cotton / Xanh`). */
export const variantRow = (page: Page, label: string) =>
  variantCard(page)
    .locator('details[data-ui="disclosure"]')
    .filter({ has: page.locator('[data-ui="disclosure-label"]').getByText(label, { exact: true }) })

/** Opens a variant's row and returns it, with its own price, facts and edit link in view. */
export const openVariant = async (page: Page, label: string) => {
  const row = variantRow(page, label)
  if ((await row.getAttribute('open')) === null) await row.locator('summary').click()
  return row
}

/** The variant card's "Thêm thuộc tính" menu button (P27): the attributes the product does not use yet. */
export const addAttributeButton = (page: Page) =>
  variantCard(page).getByRole('button', { name: 'Thêm thuộc tính', exact: true })

/** Adds an attribute from that menu: choosing its item adds the line at once. */
export const addAttribute = async (page: Page, name: string) => {
  await addAttributeButton(page).click()
  await variantCard(page)
    // An item's name is the attribute's then its first values ("Màu Đỏ, Xanh"); fixture names are plain text.
    .getByRole('menuitem', { name: new RegExp(`^${name}(\\s|$)`) })
    .click()
  await expect(variantCard(page).getByRole('combobox', { name, exact: true })).toBeVisible()
}

/** Chooses a value of an attribute line from its tag picker. */
export const chooseValue = async (page: Page, attribute: string, value: string) => {
  await variantCard(page).getByRole('combobox', { name: attribute, exact: true }).fill(value)
  await page
    .getByRole('listbox', { name: attribute })
    .getByRole('option', { name: value, exact: true })
    .click()
}

/** The page does not scroll sideways: nothing is wider than the viewport. */
export const fitsWidth = async (page: Page) => {
  const { scroll, client } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }))
  expect(scroll, 'the page scrolls sideways').toBeLessThanOrEqual(client)
}

/** Writes a full-page screenshot next to the spec's other evidence (never committed). */
export const evidence = async (page: Page, info: TestInfo, name: string) => {
  const spec =
    info.file
      .split('/')
      .pop()
      ?.replace(/\.spec\.ts$/u, '') ?? 'product'
  const path = join(artifacts, spec, `${name}.png`)
  await mkdir(dirname(path), { recursive: true })
  await page.screenshot({ path, fullPage: true })
}
