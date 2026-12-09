import { json, text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { readForm } from '../../../backend/forms.ts'
import { productPageLink } from '../../../backend/product-page.ts'
import { pageUrlOf } from '../period/read.ts'
import { ANALYSIS_PATH } from './paths.ts'
import { analysisAnswer } from './read.ts'
import { productAnalysisAnswer } from './product-read.ts'
import { analysisShell } from './shell.tsx'
import { productAnalysisShell } from './product-shell.tsx'

/** Without a product the screen is the analysis of the company's sales (D19); with one, that product's (P32). */
const templateOf = (page: URL) => page.searchParams.get('templateId') || null
const readFn = (templateId: string | null) => (templateId ? 'sale.productSales' : 'sale.analyzeSales')

export const analysisPage =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const templateId = templateOf(url)
    if (!(await ctx.allows(readFn(templateId), url, req))) return text('Forbidden', { status: 403 })
    if (!templateId)
      return adminPage(ctx, url, req, {
        title: 'sale_backend.report.analysis',
        active: ANALYSIS_PATH,
        body: (_, frame) => analysisShell(_, frame, url),
      })
    const productHref = (await productPageLink(ctx, url, req))(templateId)
    return adminPage(ctx, url, req, {
      title: 'sale_backend.analysis.title',
      active: '/admin/sales/orders',
      body: (_, frame) => productAnalysisShell(_, frame, url, productHref),
    })
  }

export const analysisRead =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'POST') return text('POST', { status: 405 })
    const input = await readForm(req)
    const page = pageUrlOf(url, input.href)
    const templateId = templateOf(page)
    if (!(await ctx.allows(readFn(templateId), url, req))) return text('Forbidden', { status: 403 })
    return json({
      ok: true,
      value: templateId
        ? await productAnalysisAnswer(ctx, url, req, page, templateId)
        : await analysisAnswer(ctx, url, req, page),
    })
  }
