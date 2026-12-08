// The read behind the variant page: `/admin/product/templates/{id}/variants/{variantId}/context`.
// One answer carries the record, the choices its form offers, its pictures and the islands
// other modules place on the page, each already decided for this viewer.

import { json, text, type Route, type ServeContext } from '@ketvietlab/ketjs'
import { mayFor, recordIslandsFor } from '../../../../ui/fill-needs.ts'
import { formIssueMessages } from '../../../backend/forms.ts'
import { mayCall, optionalRead } from '../../../backend/optional-read.ts'
import type { MediaRow } from '../../route-support.ts'
import { uomControlConfig } from '../../relation-control.ts'
import type { VariantPageData, VariantRecord } from './types.ts'
import { VARIANT_MESSAGE_KEYS } from './words.ts'

const MEDIA = 'product_backend:variant.media'
const COLLABORATION = 'product_backend:variant.collaboration'

type UnitRow = { id: string; name: string; parentPath?: string | null }
/**
 * The root of the unit tree a unit belongs to. A variant's unit is refused unless it
 * shares the template's root, so the picker is given the root and offers nothing else.
 */
const unitRootOf = (unit: UnitRow | undefined) => unit?.parentPath?.split('/').find(Boolean) ?? null

export const getVariant = (ctx: ServeContext, url: URL, req: Parameters<Route>[1], variantId: string) =>
  ctx.call('product.getVariant', { id: variantId }, url, req) as Promise<VariantRecord | null>

export const variantContext =
  (ctx: ServeContext): Route =>
  async (url, req, { id, variantId }) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    const record = await getVariant(ctx, url, req, variantId)
    if (!record || record.templateId !== id) return text('Variant not found', { status: 404 })

    const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
    const _ = ctx.translate(lang)
    const manifest = await ctx.live(req)
    const may = mayCall(ctx, manifest, url, req)
    const all = async (...fns: string[]) => (await Promise.all(fns.map(may))).every(Boolean)
    // Pictures are product_media's: a viewer who may not see them gets the page without
    // its Media tab, and only the picture commands they may run.
    const [seesMedia, mayUpload, mayRemove, mayReorder] = await Promise.all([
      all('product_media.listMedia', 'product_media.getMediaAttachment'),
      all('storage.createAttachment', 'product_media.attachMedia'),
      may('product_media.removeMedia'),
      may('product_media.reorderMedia'),
    ])
    // Units are their own module's read: a role reading products without it still gets
    // the page, with no unit choices.
    const [template, units, images] = await Promise.all([
      ctx.call('product.getTemplate', { id }, url, req) as Promise<{ name: string; uomId?: string } | null>,
      optionalRead(ctx, 'uom.listUnits', {}, url, req, []) as Promise<UnitRow[]>,
      seesMedia
        ? (ctx.call('product_media.listMedia', { productId: variantId }, url, req) as Promise<MediaRow[]>)
        : Promise.resolve([]),
    ])
    if (!template) return text('Variant not found', { status: 404 })
    const root = unitRootOf(units.find((unit) => unit.id === template.uomId))
    const choices = root ? units.filter((unit) => unitRootOf(unit) === root) : units
    // A client page cannot render a joint, so the context names the islands filled into it;
    // a fill whose condition names a function this viewer may not call is left out.
    const placed = async (joint: string) => {
      const may = await mayFor(manifest.fills, joint, (fn) => ctx.allows(fn, url, req))
      return recordIslandsFor({ manifest }, joint, (fn) => {
        const [module = '', name = ''] = fn.split('.')
        return may[module]?.[name] === true
      })
    }
    const [mediaExtension, collaboration] = await Promise.all([placed(MEDIA), placed(COLLABORATION)])
    const data: VariantPageData = {
      record,
      templateName: template.name,
      lang,
      unitPicker: uomControlConfig(_, {
        value: record.uoms?.[0]?.uomId,
        units: choices.map((unit) => ({ value: unit.id, label: unit.name })),
        rootId: root,
      }),
      mediaExtension,
      collaboration,
      media: seesMedia
        ? {
            images: images.map((image) => ({
              mediaId: image.id,
              attachmentId: image.attachmentId,
              alt: image.alt || image.attachment?.name || null,
              primary: image.primary,
            })),
            adds: mayUpload,
            removes: mayRemove,
            reorders: mayReorder,
          }
        : null,
    }
    return json({
      data,
      messages: {
        // The words a refusal of the page's form schema is read in (form.ts).
        ...formIssueMessages(manifest, lang),
        ...Object.fromEntries(VARIANT_MESSAGE_KEYS.map((key) => [key, _(key)])),
      },
    })
  }
