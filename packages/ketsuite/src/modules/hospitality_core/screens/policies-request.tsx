import { collectionPages, renderHospitalityCollection } from './collection-page.tsx'
import {
  adminPage,
  hospitalityGroupLabel,
  hospitalitySearchFunctions,
  integer,
  modalAction,
  modalErrors,
  modalHref,
  modalResultRedirect,
  modalValues,
  policiesScreen,
  policyListSearch,
  readForm,
  rowListSearch,
  text,
} from './request-shared.tsx'
import type { PolicyRow, Route, ServeContext } from './request-shared.tsx'
import type { RouteEntry } from '@ketvietlab/ketjs'

export const hospitalityRequestPolicies: RouteEntry =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (
      req.method === 'GET' &&
      !['create', 'edit', 'filter', 'group', 'groups', 'favorite', 'preview'].some((name) =>
        url.searchParams.has(name),
      )
    ) {
      return renderHospitalityCollection(
        ctx,
        url,
        req,
        collectionPages.find((page) => page.id === 'policies')!,
      )
    }
    if (req.method === 'POST') {
      if (!(await ctx.allows('hospitality_core.saveCancellationPolicy', url, req)))
        return text('Forbidden', { status: 403 })
      const form = await readForm(req)
      if (!form.id?.trim() || !form.requestKey?.trim())
        return text(ctx.translate(ctx.localeOf(url, req))('hospitality_core.validation.request_key'), {
          status: 400,
        })
      if (form.operation !== 'save-policy') return text('unknown action', { status: 400 })
      const result = (await ctx.call(
        'hospitality_core.saveCancellationPolicy',
        {
          id: form.id.trim(),
          requestKey: form.requestKey,
          expectedVersion: Number(form.expectedVersion ?? 0),
          code: form.code ?? '',
          name: form.name ?? '',
          type: form.type ?? 'flexible',
          description: form.description || undefined,
          freeCancellationHours: integer(form.freeCancellationHours),
          penaltyPercent: form.penaltyPercent ?? '0',
        },
        url,
        req,
      )) as { ok?: boolean }
      const values = {
        id: form.id,
        requestKey: form.requestKey,
        expectedVersion: form.expectedVersion,
        code: form.code,
        name: form.name,
        type: form.type,
        description: form.description,
        freeCancellationHours: form.freeCancellationHours,
        penaltyPercent: form.penaltyPercent,
      }
      return modalResultRedirect(url, Boolean(result.ok), 'saved', values, Object.keys(values))
    }
    if (req.method !== 'GET') return text('GET or POST', { status: 405 })
    const canCreate = await ctx.allows('hospitality_core.saveCancellationPolicy', url, req)
    if (url.searchParams.get('create') === '1' && !canCreate) return text('Forbidden', { status: 403 })
    const rows = (await ctx.call('hospitality_core.listCancellationPolicies', {}, url, req)) as PolicyRow[]
    return adminPage(ctx, url, req, {
      title: 'hospitality_core.screen.policies.title',
      body: async (_, frame) => {
        const search = await rowListSearch(ctx, url, req, {
          spec: policyListSearch,
          rows,
          frame,
          name: 'hospitality-policy-filter',
          bodyId: 'hospitality-policy-list',
          functions: hospitalitySearchFunctions,
          labels: { searchPlaceholder: _('hospitality_core.screen.policies.title') },
          groupLabel: (key, value) => hospitalityGroupLabel(_, key, value),
        })
        return policiesScreen(
          _,
          search.rows,
          search.frame,
          url.searchParams.get('status'),
          {
            open: url.searchParams.get('create') === '1',
            canCreate,
            createHref: modalHref(url, true, [
              'id',
              'requestKey',
              'expectedVersion',
              'code',
              'name',
              'type',
              'description',
              'freeCancellationHours',
              'penaltyPercent',
            ]),
            closeHref: modalHref(url, false, [
              'id',
              'requestKey',
              'expectedVersion',
              'code',
              'name',
              'type',
              'description',
              'freeCancellationHours',
              'penaltyPercent',
            ]),
            action: modalAction(url),
            errors: modalErrors(url, _),
            values: modalValues(url, [
              'id',
              'requestKey',
              'expectedVersion',
              'code',
              'name',
              'type',
              'description',
              'freeCancellationHours',
              'penaltyPercent',
            ]),
          },
          search.groups ? { groups: search.groups } : undefined,
        )
      },
    })
  }
