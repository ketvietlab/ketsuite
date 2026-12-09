// The variant page's routes: the document, its context read, its save and its pictures.
// Declarations and adapters only; the screen is ../page-shell.tsx (server) and page.tsx (client).

import { json, text, type Route, type RouteEntry, type ServeContext } from '@ketvietlab/ketjs'
import { backendPage } from '../../../../ui/index.ts'
import { formRefusal, formRefusalIssues, readForm } from '../../../backend/forms.ts'
import { frameOf, inLocale } from '../../../backend/screen.ts'
import { refusePost } from '../../route-support.ts'
import { getVariant, variantContext } from './context.ts'
import { variantForm, type VariantFormValues } from './form.ts'
import { variantTabOf } from './paths.ts'
import { variantPageScreen } from '../page-shell.tsx'
import type { VariantRecord } from './types.ts'

type Req = Parameters<Route>[1]
type WriteResult = {
  ok?: boolean
  errors?: Array<{ field?: string; code?: string; message?: string }>
}

/**
 * One save of the General form. The three writes belong to three functions, so each
 * runs only after the one before it succeeded and the first refusal is the answer.
 */
const saveVariant = async (
  ctx: ServeContext,
  url: URL,
  req: Req,
  templateId: string,
  saved: VariantRecord,
  form: VariantFormValues,
): Promise<WriteResult> => {
  const variantId = saved.id
  const write = (name: string, input: Record<string, unknown>) =>
    ctx.call(name, input, url, req) as Promise<WriteResult>
  const variant = await write('product.saveVariant', {
    id: variantId,
    templateId,
    defaultCode: form.defaultCode || null,
    barcode: form.barcode || null,
    weight: form.weight || '0',
    volume: form.volume || '0',
  })
  if (!variant.ok) return variant
  // The cost field renders only for `product.cost`. A form without it leaves the cost
  // alone instead of writing zero over it.
  if (form.standardPrice !== undefined) {
    const cost = await write('product.setCost', {
      productId: variantId,
      standardPrice: form.standardPrice || '0',
    })
    if (!cost.ok) return cost
  }
  // The form's unit is one select, so the submission replaces what the variant has and
  // an empty selection clears it. The same unit and barcode are not written again:
  // `setProductUom` drops the variant's other units (its packaging barcodes) and, with no
  // unit, claims the template's revision, so an unchanged form would cost both.
  const unit = { uomId: form.uomId || null, barcode: form.uomBarcode || null }
  const current = saved.uoms?.[0]
  if (unit.uomId === (current?.uomId ?? null) && unit.barcode === (current?.barcode ?? null)) return variant
  return write('product.setProductUom', { productId: variantId, ...unit })
}

const variantRecord =
  (ctx: ServeContext): Route =>
  async (url, req, { id, variantId }) => {
    const record = await getVariant(ctx, url, req, variantId)
    if (!record || record.templateId !== id) return text('Variant not found', { status: 404 })
    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const _ = ctx.translate(lang)
    if (req.method === 'POST') {
      const denied = refusePost(req)
      if (denied) return denied
      const message = _('product_backend.error.invalid')
      const refusal = formRefusal(_)
      const form = refusal.check(variantForm, await readForm(req))
      if (!form)
        return json({ ok: false, message, errors: formRefusalIssues(refusal, variantForm) }, { status: 422 })
      const result = await saveVariant(ctx, url, req, id, record, form)
      if (result.ok) return json({ ok: true, value: { id: variantId } })
      const errors = (result.errors ?? []).map((issue) => ({
        ...issue,
        message: issue.message || (issue.code ? _(issue.code) : message),
      }))
      return json({ ok: false, message, errors }, { status: 422 })
    }
    if (req.method !== 'GET') return text('GET or POST', { status: 405 })
    const title = record.name || record.defaultCode || record.id
    const [island, frame] = await Promise.all([
      ctx.joint(url, req, 'product_backend:variant.page', {
        id: variantId,
        templateId: id,
        lang,
        title,
        tab: variantTabOf(url),
        loading: _('backend.relation.loading'),
        back: inLocale(url, `/admin/product/templates/${encodeURIComponent(id)}?tab=variants`),
        width: 'wide',
      }),
      frameOf(ctx, url, req),
    ])
    return backendPage(ctx, req, { lang, title, body: variantPageScreen(_, title, island, frame, lang) })
  }

export const variantRecordRoutes: Record<string, RouteEntry> = {
  '/admin/product/templates/{id}/variants/{variantId}/context': variantContext,
  '/admin/product/templates/{id}/variants/{variantId}': variantRecord,
}
