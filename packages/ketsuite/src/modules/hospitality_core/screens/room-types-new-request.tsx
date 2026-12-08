import {
  adminPage,
  defaultRoomTypeValues,
  newRoomTypeScreen,
  operationErrors,
  randomUUID,
  readForm,
  roomTypeFormValues,
  roomTypeInputErrors,
  seeOther,
  text,
} from './request-shared.tsx'
import type { OperationResult, PolicyRow, PropertyRow, Route, ServeContext } from './request-shared.tsx'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { hospitalityCatalogueCreateBack, hospitalityScopedHref } from './scoped-href.ts'

export const hospitalityRequestRoomTypesNew: RouteEntry =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (!(await ctx.allows('hospitality_core.saveRoomType', url, req)))
      return text('Forbidden', { status: 403 })
    const lang = ctx.localeOf(url, req)
    const _ = ctx.translate(lang)
    const [properties, policies] = (await Promise.all([
      ctx.call('hospitality_core.listProperties', {}, url, req),
      ctx.call('hospitality_core.listCancellationPolicies', {}, url, req),
    ])) as [PropertyRow[], PolicyRow[]]
    const requestedProperty = url.searchParams.get('property')?.trim()
    const propertyId = properties.find((row) => row.id === requestedProperty)?.id ?? properties[0]?.id ?? ''
    if (req.method === 'GET') {
      const values = defaultRoomTypeValues(randomUUID(), propertyId)
      return adminPage(ctx, url, req, {
        title: 'hospitality_core.roomType.create.title',
        body: (_, frame) => newRoomTypeScreen(_, values, properties, policies, lang, frame, [], url),
      })
    }
    if (req.method !== 'POST') return text('GET or POST', { status: 405 })
    const form = await readForm(req)
    const values = roomTypeFormValues(form.id?.trim() || randomUUID(), form)
    const inputErrors = roomTypeInputErrors(ctx, url, req, values)
    if (inputErrors.length)
      return adminPage(ctx, url, req, {
        title: 'hospitality_core.roomType.create.title',
        body: (_, frame) => newRoomTypeScreen(_, values, properties, policies, lang, frame, inputErrors, url),
      })
    const result = (await ctx.call('hospitality_core.saveRoomType', values, url, req)) as OperationResult
    if (!result.ok)
      return adminPage(ctx, url, req, {
        title: 'hospitality_core.roomType.create.title',
        body: (_, frame) =>
          newRoomTypeScreen(
            _,
            values,
            properties,
            policies,
            lang,
            frame,
            operationErrors(ctx, url, req, result),
            url,
          ),
      })
    const query = new URLSearchParams({ status: 'created', lang })
    const back = new URL(hospitalityCatalogueCreateBack(url, '/admin/hospitality/room-types'), url)
    back.hash = `row=${encodeURIComponent(values.id)}`
    query.set('returnTo', back.pathname + back.search + back.hash)
    return seeOther(
      hospitalityScopedHref(
        url,
        `/admin/hospitality/room-types/${encodeURIComponent(values.id)}?${query.toString()}`,
      ),
    )
  }
