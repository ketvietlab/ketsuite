import { operationErrors, readForm, renderFloorDetail, seeOther, text } from './request-shared.tsx'
import type { OperationResult, Route, ServeContext } from './request-shared.tsx'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { hospitalityScopedHref } from './scoped-href.ts'

export const hospitalityRequestLevelsIdArchive: RouteEntry =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'POST') return text('POST', { status: 405 })
    if (!(await ctx.allows('hospitality_core.archiveFloor', url, req)))
      return text('Forbidden', { status: 403 })
    const form = await readForm(req)
    const active = form.action === 'restore'
    const result = (await ctx.call(
      'hospitality_core.archiveFloor',
      {
        id: params.id,
        active,
        propertyId: form.propertyId,
        expectedVersion: Number(form.expectedVersion),
        expectedPropertyVersion: Number(form.expectedPropertyVersion),
        requestKey: form.requestKey,
      },
      url,
      req,
    )) as OperationResult
    if (!result.ok) return renderFloorDetail(ctx, url, req, params.id, operationErrors(ctx, url, req, result))
    const query = new URLSearchParams({
      status: active ? 'restored' : 'archived',
      lang: ctx.localeOf(url, req),
    })
    return seeOther(
      hospitalityScopedHref(
        url,
        `/admin/hospitality/levels/${encodeURIComponent(params.id)}?${query.toString()}`,
      ),
    )
  }
