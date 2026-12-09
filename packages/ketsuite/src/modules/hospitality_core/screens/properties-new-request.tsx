import { propertyFormRefusal } from './property-form-refusal.ts'
import { propertyFormControls } from './property-form-controls.ts'
import {
  adminPage,
  defaultPropertyValues,
  newPropertyScreen,
  operationErrors,
  propertyFormValues,
  propertySaveInput,
  randomUUID,
  readForm,
  seeOther,
  text,
} from './request-shared.tsx'
import type {
  BranchChoice,
  OperationResult,
  PolicyRow,
  PropertyFormValues,
  Route,
  ServeContext,
} from './request-shared.tsx'
import type { RouteEntry } from '@ketvietlab/ketjs'
import { hospitalityCatalogueCreateBack, hospitalityScopedHref } from './scoped-href.ts'

export const hospitalityRequestPropertiesNew: RouteEntry =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (!(await ctx.allows('hospitality_core.saveProperty', url, req)))
      return text('Forbidden', { status: 403 })
    const lang = ctx.localeOf(url, req)
    const _ = ctx.translate(lang)
    const policies = (await ctx.call(
      'hospitality_core.listCancellationPolicies',
      {},
      url,
      req,
    )) as PolicyRow[]
    const branches = (await ctx.call(
      'hospitality_core.lookupPropertyBranches',
      {},
      url,
      req,
    )) as BranchChoice[]
    const addressOptions = (await ctx.call(
      'hospitality_core.getPropertyAddressOptions',
      { countryCode: 'VN' },
      url,
      req,
    )) as { divisions: Array<{ id: string; officialName: string }>; installed: boolean }
    const render = async (values: PropertyFormValues, errors: readonly string[] = []) => {
      const formAddress = {
        ...addressOptions,
        controls: await propertyFormControls(ctx, url, req, values, policies, branches, true, addressOptions),
      }
      return adminPage(ctx, url, req, {
        title: 'hospitality_core.property.create.title',
        body: (_, frame) =>
          newPropertyScreen(_, values, policies, branches, lang, frame, url, errors, formAddress),
      })
    }
    if (req.method === 'GET') {
      const values = defaultPropertyValues(randomUUID())
      values.branchId =
        branches.find((branch) => branch.id === url.searchParams.get('branch'))?.id ??
        branches.find((branch) => branch.central)?.id ??
        (branches.length === 1 ? branches[0]!.id : null)
      return render(values)
    }
    if (req.method !== 'POST') return text('GET or POST', { status: 405 })
    const form = await readForm(req)
    const values = propertyFormValues(form.id?.trim() || randomUUID(), form)
    const shape = propertyFormRefusal(_, form, values)
    if (shape.refused) return render(values, shape.sentences)
    const result = (await ctx.call(
      'hospitality_core.saveProperty',
      propertySaveInput(values),
      url,
      req,
    )) as OperationResult
    if (!result.ok) {
      propertyFormRefusal(_, form, values, result.errors)
      return render(values, operationErrors(ctx, url, req, result))
    }
    const query = new URLSearchParams({ status: 'created', lang })
    const back = new URL(hospitalityCatalogueCreateBack(url, '/admin/hospitality/properties'), url)
    back.hash = `row=${encodeURIComponent(values.id)}`
    query.set('returnTo', back.pathname + back.search + back.hash)
    return seeOther(
      hospitalityScopedHref(
        url,
        `/admin/hospitality/properties/${encodeURIComponent(values.id)}?${query.toString()}`,
      ),
    )
  }
