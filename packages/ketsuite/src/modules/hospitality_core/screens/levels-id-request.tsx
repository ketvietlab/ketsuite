import {
  floorFormValues,
  operationErrors,
  readForm,
  renderFloorDetail,
  seeOther,
  text,
} from './request-shared.tsx'
import type { FloorDetail, OperationResult, Route, ServeContext } from './request-shared.tsx'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { hospitalityScopedHref } from './scoped-href.ts'

export const hospitalityRequestLevelsId: RouteEntry =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method === 'GET') return renderFloorDetail(ctx, url, req, params.id)
    if (req.method !== 'POST') return text('GET or POST', { status: 405 })
    if (!(await ctx.allows('hospitality_core.saveFloor', url, req))) return text('Forbidden', { status: 403 })
    const current = (await ctx.call(
      'hospitality_core.getFloor',
      { id: params.id },
      url,
      req,
    )) as FloorDetail | null
    if (!current) return text('Not found', { status: 404 })
    const values = floorFormValues(params.id, await readForm(req), current)
    const result = (await ctx.call('hospitality_core.saveFloor', values, url, req)) as OperationResult
    if (!result.ok)
      return renderFloorDetail(ctx, url, req, params.id, operationErrors(ctx, url, req, result), values)
    const query = new URLSearchParams({ status: 'saved', lang: ctx.localeOf(url, req) })
    return seeOther(hospitalityScopedHref(url, `${url.pathname}?${query.toString()}`))
  }
