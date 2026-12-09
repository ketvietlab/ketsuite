import { optionalRead } from '../backend/optional-read.ts'
import { rowListSearch } from '../backend/row-list.ts'
import {
  bomListSearch,
  ORDER_SOURCES,
  productionListSearch,
  varianceListSearch,
  workCenterListSearch,
  workOrderListSearch,
} from './search.ts'
import { encodeListState, parseListState, text } from '@ketvietlab/ketjs'
import type { Route, RouteEntry, ServeContext } from '@ketvietlab/ketjs'
import type { Translator } from '@ketvietlab/ketjs'
import { modalWorkspace } from '../../ui/index.ts'
import type { FormField, Frame } from '../../ui/index.ts'
import { readForm, seeOther } from '../backend/forms.ts'
import { adminPage, choices, inLocale, resultErrors } from '../backend/screen.ts'
import type { AnyRow } from '../backend/screen.ts'
import {
  bomsListScreen,
  orderCreateScreen,
  orderScreen,
  ordersListScreen,
  workCenterFormModal,
  workCentersListScreen,
  workCentersLockedScreen,
  consumptionVarianceScreen,
  workOrderScreen,
  workOrdersListScreen,
} from './screens/index.ts'
import type { WorkCenterFormValues, WorkCenterQueueRow } from './screens/index.ts'
import { operatorSkillsScreen } from './screens/operator-skills.tsx'
import { makeToOrderScreen } from './screens/make-to-order.tsx'
import { qualityTemplateScreen, qualityTemplatesListScreen } from './screens/quality-templates.tsx'
import type { QualityTemplateCriterion, QualityTemplateRecord } from './screens/quality-templates.tsx'
import type { OperatorSkillRow } from './screens/operator-skills.tsx'
import { bomContext } from './record/bom-context.ts'
import { bomRecordCommand } from './record/bom-command.ts'
import { bomNewRoute, bomPageRoute } from './record/bom-routes.ts'
import { formatNumber } from '../../ui/number-format.ts'

const crossSite = (req: Parameters<Route>[1]): boolean => {
  const origin = req.headers.origin as string | undefined
  if (!origin) return false
  try {
    return new URL(origin).host !== String(req.headers.host ?? '')
  } catch {
    return true
  }
}

const options = (rows: AnyRow[], empty = false) => choices(rows, empty)
/** The lines a record of use dropped (`removed`) or added on the order, with their product. */
const changedLines = (report: AnyRow, kind: 'removed' | 'added'): AnyRow[] => {
  const changes = report.changes as AnyRow | null | undefined
  return Array.isArray(changes?.[kind]) ? (changes[kind] as AnyRow[]) : []
}
const optionsKeeping = (rows: AnyRow[], value: string | undefined) => {
  const listed = options(rows)
  return value && !listed.some((option) => option.value === value)
    ? [{ value, label: value }, ...listed]
    : listed
}

const common = async (ctx: ServeContext, url: URL, req: Parameters<Route>[1]) => {
  const [boms, variants, units, locations, workCenters] = await Promise.all([
    ctx.call('manufacturing.listBoms', {}, url, req) as Promise<AnyRow[]>,
    ctx.call('product.listVariants', {}, url, req) as Promise<AnyRow[]>,
    ctx.call('uom.listUnits', {}, url, req) as Promise<AnyRow[]>,
    ctx.call('stock.listLocations', {}, url, req) as Promise<AnyRow[]>,
    ctx.call('manufacturing.listWorkCenters', {}, url, req) as Promise<AnyRow[]>,
  ])
  return { boms, variants, units, locations, workCenters }
}

type CommonData = Awaited<ReturnType<typeof common>>
type ProductionFormValues = Record<string, string>

const productionFields = (
  _: Translator,
  data: CommonData,
  values: ProductionFormValues = {},
): FormField[] => [
  {
    name: 'name',
    label: _('manufacturing_backend.field.name'),
    value: values.name,
    required: true,
  },
  // M11: the product alone is enough. Its BOM in use starts the lines when it has one; without one
  // the order starts empty and its lines are added as it is made.
  {
    name: 'productId',
    label: _('manufacturing_backend.field.product'),
    type: 'select',
    value: values.productId,
    options: [
      { value: '', label: _('manufacturing_backend.orders.productFromBom') },
      ...data.variants
        .filter((row) => row.active !== false)
        .map((row) => ({ value: String(row.id), label: String(row.displayName ?? row.name ?? row.id) })),
    ],
    help: _('manufacturing_backend.orders.productHelp'),
  },
  {
    name: 'bomId',
    label: _('manufacturing_backend.field.bom'),
    type: 'select',
    value: values.bomId,
    // An order is made from the version in use; drafts and versions in review make nothing yet.
    options: [
      { value: '', label: _('manufacturing_backend.orders.bomInUse') },
      ...optionsKeeping(
        data.boms
          .filter((row) => row.state === 'active')
          .map((row) => ({ ...row, code: row.familyCode ?? row.code })),
        values.bomId,
      ),
    ],
  },
  {
    name: 'productQty',
    label: _('manufacturing_backend.field.quantity'),
    type: 'decimal',
    value: values.productQty || 1,
    required: true,
  },
  {
    name: 'productUomId',
    label: _('manufacturing_backend.field.uom'),
    type: 'select',
    value: values.productUomId,
    options: optionsKeeping(data.units, values.productUomId),
    required: true,
  },
  {
    name: 'sourceLocationId',
    label: _('manufacturing_backend.field.source'),
    type: 'select',
    value: values.sourceLocationId,
    options: optionsKeeping(
      data.locations.filter((row) => ['internal', 'transit'].includes(String(row.usage))),
      values.sourceLocationId,
    ),
    required: true,
  },
  {
    name: 'productionLocationId',
    label: _('manufacturing_backend.field.production'),
    type: 'select',
    value: values.productionLocationId,
    options: optionsKeeping(
      data.locations.filter((row) => row.usage === 'production'),
      values.productionLocationId,
    ),
    required: true,
  },
  {
    name: 'destinationLocationId',
    label: _('manufacturing_backend.field.destination'),
    type: 'select',
    value: values.destinationLocationId,
    options: optionsKeeping(
      data.locations.filter((row) => ['internal', 'transit'].includes(String(row.usage))),
      values.destinationLocationId,
    ),
    required: true,
  },
  {
    name: 'scheduledStart',
    label: _('manufacturing_backend.field.scheduledStart'),
    type: 'datetime-local',
    value: values.scheduledStart,
    required: true,
  },
]

const productionValues = (form: ProductionFormValues): ProductionFormValues => ({
  id: form.id ?? '',
  name: form.name ?? '',
  productId: form.productId ?? '',
  bomId: form.bomId ?? '',
  productQty: form.productQty || '1',
  productUomId: form.productUomId ?? '',
  sourceLocationId: form.sourceLocationId ?? '',
  productionLocationId: form.productionLocationId ?? '',
  destinationLocationId: form.destinationLocationId ?? '',
  scheduledStart: form.scheduledStart || new Date().toISOString(),
})

/** Every manufacturing list shares one set of functions; see `search-functions.ts`. */
const manufacturingSearchFunctions = {
  apply: 'manufacturing_backend.applySearchFilter',
  saveFavorite: 'manufacturing_backend.saveSearchFavorite',
  deleteFavorite: 'manufacturing_backend.deleteSearchFavorite',
  setDefaultFavorite: 'manufacturing_backend.setDefaultSearchFavorite',
}

/** A production state, or an archived work center, in the reader's language. */
const manufacturingGroupLabel = (_: Translator, key: string, value: unknown): string => {
  const raw = value == null ? '' : String(value)
  if (key === 'active') return _(`manufacturing_backend.state.${raw === 'false' ? 'archived' : 'active'}`)
  if (!raw) return _('backend.chrome.groupEmpty')
  const message = `manufacturing_backend.state.${raw}`
  if (key === 'state' && _.resolves(message)) return _(message)
  const version = `manufacturing_backend.bomState.${raw}`
  return key === 'state' && _.resolves(version) ? _(version) : raw
}

const bomsPage = async (ctx: ServeContext, url: URL, req: Parameters<Route>[1], data: CommonData) =>
  adminPage(ctx, url, req, {
    title: 'manufacturing_backend.boms.title',
    active: '/admin/manufacturing/boms',
    body: async (_: Translator, frame: Frame) => {
      const productsById = new Map(
        data.variants.map((row) => [String(row.id), String(row.templateName ?? row.name ?? row.id)]),
      )
      const search = await rowListSearch(ctx, url, req, {
        spec: bomListSearch,
        rows: data.boms.map((row) => ({
          id: String(row.id),
          code: String(row.familyCode ?? row.code ?? row.id),
          product: productsById.get(String(row.productId)) ?? String(row.productId),
          quantity: String(row.productQty),
          version: String(row.version ?? 1),
          state: String(row.state ?? 'active'),
          href: inLocale(url, `/admin/manufacturing/boms/${encodeURIComponent(String(row.id))}`),
        })),
        frame,
        name: 'manufacturing-bom-filter',
        bodyId: 'manufacturing-bom-list',
        functions: manufacturingSearchFunctions,
        labels: { searchPlaceholder: _('manufacturing_backend.boms.title') },
        groupLabel: (key, value) => manufacturingGroupLabel(_, key, value),
      })
      // Making one is the BOM page in create mode; only a reader who may save sees the way in.
      const mayCreate = await ctx.allows('manufacturing.saveBom', url, req)
      return bomsListScreen(
        _,
        {
          createHref: mayCreate ? inLocale(url, '/admin/manufacturing/boms/new') : null,
          rows: search.rows,
          ...(search.groups ? { table: { groups: search.groups } } : {}),
        },
        search.frame,
      )
    },
  })

const workCenterValues = (values: Record<string, unknown> = {}): WorkCenterFormValues => ({
  id: values.id == null ? undefined : String(values.id),
  code: String(values.code ?? ''),
  name: String(values.name ?? ''),
  skill: String(values.skill ?? ''),
  capacity: String(values.capacity || '1'),
  timeEfficiency: String(values.timeEfficiency || '100'),
  costPerHour: String(values.costPerHour || '0'),
})

const workCenterListPath = (url: URL): string => inLocale(url, '/admin/manufacturing/work-centers')

const workCenterModalPath = (url: URL, edit?: string): string =>
  inLocale(
    url,
    edit
      ? `/admin/manufacturing/work-centers?edit=${encodeURIComponent(edit)}`
      : '/admin/manufacturing/work-centers?create=1',
  )

const saveWorkCenter = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  values: WorkCenterFormValues,
) =>
  ctx.call(
    'manufacturing.saveWorkCenter',
    {
      id: values.id || crypto.randomUUID(),
      code: values.code ?? '',
      name: values.name ?? '',
      skill: values.skill ?? '',
      capacity: values.capacity || '1',
      timeEfficiency: values.timeEfficiency || '100',
      costPerHour: values.costPerHour || '0',
    },
    url,
    req,
  )

const workCentersPage = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  rows: AnyRow[],
  values?: WorkCenterFormValues,
  errors: readonly string[] = [],
  editing = false,
  forceModal = false,
) => {
  const configure = await ctx.allows('manufacturing.saveWorkCenter', url, req)
  const queue =
    editing && values?.id
      ? (((await ctx.call('manufacturing.getWorkCenter', { id: values.id }, url, req)) as AnyRow | null)
          ?.queue as WorkCenterQueueRow[] | undefined)
      : undefined
  return adminPage(ctx, url, req, {
    title: 'manufacturing_backend.workCenters.title',
    active: '/admin/manufacturing/work-centers',
    body: async (_, frame) => {
      const collection = workCenterListPath(url)
      const search = await rowListSearch(ctx, url, req, {
        spec: workCenterListSearch,
        rows: rows.map((row) => ({
          id: String(row.id),
          code: String(row.code),
          name: String(row.name),
          skill: String(row.skill ?? ''),
          capacity: String(row.capacity),
          timeEfficiency: String(row.timeEfficiency),
          costPerHour: String(row.costPerHour),
          active: row.active !== false,
          editHref: workCenterModalPath(url, String(row.id)),
        })),
        frame,
        name: 'manufacturing-work-center-filter',
        bodyId: 'manufacturing-work-center-list',
        functions: manufacturingSearchFunctions,
        labels: { searchPlaceholder: _('manufacturing_backend.workCenters.title') },
        groupLabel: (key, value) => manufacturingGroupLabel(_, key, value),
      })
      const list = workCentersListScreen(
        _,
        {
          action: configure ? collection : null,
          createHref: configure ? workCenterModalPath(url) : null,
          rows: search.rows,
          ...(search.groups ? { table: { groups: search.groups } } : {}),
        },
        search.frame,
      )
      if (!forceModal && url.searchParams.get('create') !== '1' && !url.searchParams.get('edit')) return list
      return modalWorkspace(
        list,
        workCenterFormModal(_, {
          action: editing && values?.id ? workCenterModalPath(url, values.id) : workCenterModalPath(url),
          cancelHref: collection,
          editing,
          errors,
          values,
          queue,
          readOnly: !configure,
        }),
      )
    },
  })
}

const saveProduction = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  values: ProductionFormValues,
) =>
  ctx.call(
    'manufacturing.saveProduction',
    {
      ...values,
      // Blank means the product's BOM in use, if any; the server never reads '' as a BOM.
      bomId: values.bomId || undefined,
      productId: values.productId || undefined,
      id: values.id || crypto.randomUUID(),
    },
    url,
    req,
  )

const productionCreatePage = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  action: string,
  values: ProductionFormValues = {},
  errors: readonly string[] = [],
) => {
  const _ = ctx.translate(ctx.localeOf(url, req))
  const data = await common(ctx, url, req)
  return adminPage(ctx, url, req, {
    title: 'manufacturing_backend.orders.create',
    body: (_, frame) =>
      orderCreateScreen(
        _,
        {
          fields: productionFields(_, data, values),
          action,
          cancelHref: inLocale(url, '/admin/manufacturing'),
          errors,
        },
        frame,
      ),
  })
}

/** Deployment-owned choices for the order page; domain capabilities and permissions are unchanged. */
export type ManufacturingOrderOptions = {
  /**
   * A function that tells, per component, whether it is counted in pieces and how many pieces its
   * recorded use makes: `{lines: [{id, productId, counted}]}` to `[{id, enabled, pieces}]`, the
   * contract of the stock count's. The use grid then shows a Pieces column, editable only where
   * enabled; the deployment's `manufacturing.consumeProduction` turns posted pieces into the total.
   */
  countPieces?: string
}

/** A reading in the reader's own decimals, with its unit. */
const shownReading = (_: Translator, value: unknown, unit: unknown) => {
  const number = Number(value)
  const shown = Number.isFinite(number) ? formatNumber(_.locale, number, 6) : String(value ?? '')
  return unit ? `${shown} ${String(unit)}` : shown
}

/** A template check as the order page reads it: its criteria worded while pending, its results once checked. */
const qualityTemplateView = (_: Translator, check: AnyRow) => ({
  criteria: ((check.criteria as AnyRow[] | undefined) ?? []).map((criterion) => {
    const range = criterion.kind !== 'passFail'
    const unit = criterion.unit ? ` ${String(criterion.unit)}` : ''
    const requirement = !range
      ? _('manufacturing_backend.quality.requirementPass')
      : criterion.min != null && criterion.max != null
        ? `${shownReading(_, criterion.min, null)}–${shownReading(_, criterion.max, null)}${unit}`
        : criterion.min != null
          ? `≥ ${shownReading(_, criterion.min, null)}${unit}`
          : `≤ ${shownReading(_, criterion.max, null)}${unit}`
    return {
      id: String(criterion.id),
      name: String(criterion.name),
      requirement,
      range,
      required: criterion.required !== false,
    }
  }),
  results: ((check.results as AnyRow[] | undefined) ?? [])
    .filter((result) => result.value != null)
    .map((result) => ({
      name: String(result.name),
      value:
        result.kind === 'passFail'
          ? _(`manufacturing_backend.quality.sensory.${String(result.value) === 'pass' ? 'pass' : 'fail'}`)
          : shownReading(_, result.value, result.unit),
      passed: result.passed == null ? null : result.passed === true,
    })),
})

const templatesPath = (url: URL, id?: string) =>
  inLocale(
    url,
    id
      ? `/admin/manufacturing/quality-templates/${encodeURIComponent(id)}`
      : '/admin/manufacturing/quality-templates',
  )

/** The finished products a template can check: those some BOM makes, by their names. */
const templateProducts = async (ctx: ServeContext, url: URL, req: Parameters<Route>[1]) => {
  const boms = (await ctx.call('manufacturing.listBoms', {}, url, req)) as AnyRow[]
  const ids = [...new Set(boms.map((bom) => String(bom.productId)))]
  if (!ids.length) return []
  const variants = (await ctx.call('product.listVariants', { ids }, url, req)) as AnyRow[]
  return ids
    .map((id) => ({ value: id, label: String(variants.find((row) => row.id === id)?.displayName ?? id) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'vi'))
}

const criterionOf = (row: AnyRow): QualityTemplateCriterion => ({
  name: String(row.name ?? ''),
  kind: row.kind === 'passFail' ? 'passFail' : 'range',
  min: row.min == null || row.min === '' ? null : String(row.min),
  max: row.max == null || row.max === '' ? null : String(row.max),
  unit: row.unit == null || row.unit === '' ? null : String(row.unit),
  required: row.required !== false && row.required !== 'false',
})

/** The criteria grid's changes applied to what the page showed: rows are numbered from 1. */
const postedCriteria = (shown: QualityTemplateCriterion[], raw: unknown) => {
  let posted: {
    added?: Array<{ id: string; index: number; values: AnyRow }>
    updated?: Array<{ id: string; values: AnyRow }>
    removed?: string[]
    order?: string[] | null
  } = {}
  try {
    posted = JSON.parse(String(raw || '{}'))
  } catch {}
  const rows = shown
    .map((criterion, index) => ({ key: String(index + 1), row: criterion as unknown as AnyRow }))
    .filter((entry) => !(posted.removed ?? []).map(String).includes(entry.key))
  for (const change of posted.updated ?? []) {
    const entry = rows.find((row) => row.key === String(change.id))
    if (entry) entry.row = { ...entry.row, ...change.values }
  }
  for (const change of [...(posted.added ?? [])].sort((a, b) => a.index - b.index))
    rows.splice(Math.min(Math.max(0, Number(change.index)), rows.length), 0, {
      key: String(change.id),
      row: { kind: 'range', required: true, ...change.values },
    })
  if (Array.isArray(posted.order)) {
    const at = new Map(posted.order.map((key, index) => [String(key), index]))
    rows.sort((a, b) => (at.get(a.key) ?? rows.length) - (at.get(b.key) ?? rows.length))
  }
  return rows.map((entry) => criterionOf(entry.row))
}

const qualityTemplateRoute =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (crossSite(req)) return text('Forbidden', { status: 403 })
    if (req.method !== 'GET' && req.method !== 'POST') return text('GET or POST', { status: 405 })
    const creating = !params.id || params.id === 'new'
    const configure = await ctx.allows('manufacturing.saveQualityTemplate', url, req)
    const held = creating
      ? null
      : ((await ctx.call('manufacturing.getQualityTemplate', { id: params.id }, url, req)) as AnyRow | null)
    if (!creating && !held) return text('not found', { status: 404 })
    let record: QualityTemplateRecord = held
      ? {
          id: String(held.id),
          name: String(held.name),
          productId: held.productId == null ? null : String(held.productId),
          active: held.active !== false,
          version: Number(held.version),
          criteria: ((held.criteria as AnyRow[]) ?? []).map(criterionOf),
        }
      : { id: '', name: '', productId: null, active: true, version: null, criteria: [] }
    let result: unknown = { ok: true }
    if (req.method === 'POST') {
      if (!configure) return text('Forbidden', { status: 403 })
      const form = await readForm(req)
      const id = record.id || crypto.randomUUID()
      // A checkbox posts its value only when ticked.
      const active = form.active !== undefined && form.active !== '' && form.active !== 'false'
      record = {
        ...record,
        name: String(form.name ?? ''),
        productId: form.productId ? String(form.productId) : null,
        active,
        criteria: postedCriteria(record.criteria, form.criteria),
      }
      result = await ctx.call(
        'manufacturing.saveQualityTemplate',
        {
          id,
          name: record.name,
          productId: record.productId,
          active,
          version: record.version ?? undefined,
          criteria: record.criteria,
        },
        url,
        req,
      )
      if ((result as AnyRow).ok === true) {
        const here = templatesPath(url, id)
        return seeOther(`${here}${here.includes('?') ? '&' : '?'}saved=1`)
      }
      for (const error of ((result as AnyRow).errors as AnyRow[] | undefined) ?? [])
        if (error.field === 'criteria') delete error.field
    }
    const products = configure ? await templateProducts(ctx, url, req) : []
    if (record.productId && !products.some((option) => option.value === record.productId))
      products.push({ value: record.productId, label: record.productId })
    return adminPage(ctx, url, req, {
      title: creating ? 'manufacturing_backend.qualityTemplates.create' : record.name,
      translate: creating,
      active: '/admin/manufacturing/quality-templates',
      body: (_, frame) =>
        qualityTemplateScreen(_, frame, record, {
          action: templatesPath(url, creating ? 'new' : record.id),
          products,
          configure,
          errors: resultErrors(result, _, 'manufacturing_backend.error.invalid'),
          saved: req.method === 'GET' && url.searchParams.get('saved') === '1',
        }),
    })
  }

const typed = (value: unknown) => value != null && value !== ''

/**
 * A draft's materials as its grid leaves them (M11), or null when the grid changed nothing: its rows
 * with their changes, the rows added after them, in the order shown. A row keeps its unit while it
 * keeps its product; one given another product is in that product's own unit.
 */
const postedPlan = (value: unknown, rows: AnyRow[]): AnyRow[] | null => {
  let posted: {
    added?: Array<{ id: string; index: number; values: AnyRow }>
    updated?: Array<{ id: string; values: AnyRow }>
    removed?: string[]
    order?: string[] | null
  }
  try {
    posted = JSON.parse(String(value || '{}'))
  } catch {
    return null
  }
  const added = [...(posted.added ?? [])].sort((a, b) => a.index - b.index)
  const removed = new Set((posted.removed ?? []).map(String))
  const changes = new Map((posted.updated ?? []).map((change) => [String(change.id), change.values]))
  if (!added.length && !changes.size && !removed.size && !posted.order?.length) return null
  const lines = [
    ...rows
      .filter((row) => !removed.has(String(row.id)))
      .map((row) => {
        const change = changes.get(String(row.id)) ?? {}
        const productId = typed(change.productId) ? String(change.productId) : String(row.productId)
        return {
          id: String(row.id),
          productId,
          quantity: change.quantity !== undefined ? change.quantity : row.quantity,
          ...(productId === String(row.productId) && row.uomId ? { uomId: String(row.uomId) } : {}),
        }
      }),
    ...added
      .filter((row) => !removed.has(String(row.id)))
      .map((row) => ({ id: String(row.id), productId: row.values.productId, quantity: row.values.quantity })),
  ]
  const order = posted.order
  if (order?.length) lines.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
  return lines.map(({ id: _id, ...line }) => ({
    ...line,
    productId: typed(line.productId) ? String(line.productId) : '',
    quantity: line.quantity == null ? '' : String(line.quantity),
  }))
}

/** A component's pieces as the use grid takes them: editable only where it is counted in pieces. */
const piecesOf = (fact: AnyRow | undefined) => ({
  enabled: fact?.enabled === true,
  value: fact?.enabled === true && fact.pieces != null ? String(fact.pieces) : null,
})

/** The admin page a link asked to return to, or null for anything else (another site, a script). */
const returnPath = (url: URL): string | null => {
  const raw = url.searchParams.get('returnTo')
  if (!raw?.startsWith('/admin/') || raw.startsWith('//') || raw.includes('\\')) return null
  // Checked again once resolved: dot segments (also percent-encoded ones) must not climb out of the admin.
  const target = new URL(raw, 'http://ket.local')
  return target.origin === 'http://ket.local' && target.pathname.startsWith('/admin/')
    ? `${target.pathname}${target.search}`
    : null
}

export const orderRoute =
  (options: ManufacturingOrderOptions = {}) =>
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (crossSite(req)) return text('Forbidden', { status: 403 })
    const _ = ctx.translate(ctx.localeOf(url, req))
    let result: unknown = { ok: true }
    // A refused draft keeps what its materials grid held, to be corrected rather than typed again.
    let planCarry: unknown = null
    let row = (await ctx.call('manufacturing.getProduction', { id: params.id }, url, req)) as AnyRow | null
    if (!row) return text('not found', { status: 404 })
    // Opened from another page, such as the sale that opened it (M11): its Back returns there, and
    // the order's own forms keep it. Only a path on this site's admin is followed.
    const back = returnPath(url)
    const own = new URL(
      inLocale(url, `/admin/manufacturing/orders/${encodeURIComponent(String(row.id))}`),
      'http://ket.local',
    )
    if (back) own.searchParams.set('returnTo', back)
    const self = `${own.pathname}${own.search}`
    if (req.method === 'POST') {
      const form = await readForm(req)
      const workOrderId = url.searchParams.get('workOrderId')
      const workOrderVersion = Number(url.searchParams.get('workOrderVersion'))
      // A draft's own form saves when submitted without a button; confirming is a button's choice.
      const plan =
        row.state === 'draft' ? postedPlan(form.plan, (row.plan as AnyRow[] | undefined) ?? []) : null
      if (form.action === 'confirm')
        result = await ctx.call(
          'manufacturing.confirmProduction',
          {
            id: row.id,
            version: Number(row.version),
            // What the order is made of, when its grid changed it (M11).
            ...(plan ? { plan } : {}),
            updateBom: Boolean(form.updateBom) && form.updateBom !== 'false',
          },
          url,
          req,
        )
      else if (form.action === 'plan' || (form.action === undefined && form.planForm))
        result = plan
          ? await ctx.call(
              'manufacturing.saveProduction',
              {
                id: row.id,
                version: Number(row.version),
                name: row.name,
                bomId: row.bomId ?? null,
                productId: row.productId,
                productQty: row.productQty,
                productUomId: row.productUomId,
                sourceLocationId: row.sourceLocationId,
                productionLocationId: row.productionLocationId,
                destinationLocationId: row.destinationLocationId,
                scheduledStart: row.scheduledStart,
                scheduledFinish: row.scheduledFinish ?? null,
                origin: row.origin ?? null,
                plan,
              },
              url,
              req,
            )
          : { ok: true }
      else if (form.action === 'start')
        result = await ctx.call(
          'manufacturing.startProduction',
          { id: row.id, version: Number(row.version) },
          url,
          req,
        )
      else if (form.action === 'complete')
        result = await ctx.call(
          'manufacturing.completeProduction',
          { id: row.id, version: Number(row.version) },
          url,
          req,
        )
      else if (form.action === 'cancel')
        result = String(form.reason ?? '').trim()
          ? await ctx.call(
              'manufacturing.cancelProduction',
              { id: row.id, version: Number(row.version), reason: form.reason },
              url,
              req,
            )
          : { ok: false, errors: [{ field: 'reason', code: 'manufacturing.error.reasonRequired' }] }
      else if (form.action === 'output')
        result = await ctx.call(
          'manufacturing.recordOutput',
          {
            id: row.id,
            quantity: form.quantity,
            lotName: form.lotName || null,
            weight: form.weight || null,
          },
          url,
          req,
        )
      else if (form.action === 'return')
        result = await ctx.call(
          'manufacturing.returnComponents',
          { id: row.id, components: [{ productId: form.productId, quantity: form.quantity }] },
          url,
          req,
        )
      else if (form.action === 'scrap')
        result = await ctx.call(
          'manufacturing.scrapProduction',
          {
            id: row.id,
            productId: form.productId,
            quantity: String(form.quantity ?? ''),
            reason: form.reason,
          },
          url,
          req,
        )
      else if (form.action === 'quality') {
        // A template check posts its criteria grid; each row is a criterion's reading or verdict.
        let posted: { updated?: Array<{ id: string; values: AnyRow }> } | null = null
        if (form.results !== undefined)
          try {
            posted = JSON.parse(String(form.results || '{}'))
          } catch {
            posted = {}
          }
        result = await ctx.call(
          'manufacturing.checkQuality',
          posted
            ? {
                id: form.checkId,
                results: (posted.updated ?? []).map((change) => ({
                  criterionId: change.id,
                  value: String(change.values.value ?? change.values.verdict ?? ''),
                })),
                note: form.note || null,
              }
            : {
                id: form.checkId,
                ph: String(form.ph ?? ''),
                sensory: String(form.sensory ?? ''),
                note: form.note || null,
              },
          url,
          req,
        )
        // A refusal names its criterion in its own words.
        for (const error of ((result as AnyRow).errors as AnyRow[] | undefined) ?? [])
          if (error.field === 'results') delete error.field
      } else if (form.action === 'close')
        result = await ctx.call(
          'manufacturing.completeProduction',
          { id: row.id, version: Number(row.version), rest: form.rest },
          url,
          req,
        )
      else if (form.action === 'consume') {
        // The grid posts its changes; each changed row is a component's new total. A row is a
        // component by its product, so a row given another product drops the old line for the new one.
        let posted: {
          added?: Array<{ id: string; values: AnyRow }>
          updated?: Array<{ id: string; values: AnyRow }>
          removed?: string[]
        } = {}
        try {
          posted = JSON.parse(String(form.components || '{}'))
        } catch {}
        const removed = (posted.removed ?? []).map(String)
        // Pieces typed on a component counted in pieces travel beside it for the server to convert.
        const use = (values: AnyRow) => ({
          ...(values.consumed !== undefined && values.consumed !== null
            ? { consumed: String(values.consumed) }
            : {}),
          ...(typed(values.pieces) ? { pieces: String(values.pieces) } : {}),
        })
        const components: AnyRow[] = []
        // Before anything is recorded on an order whose lines are free, the page shows what the BOM
        // asks as each line's use (M12): a line left as shown is recorded as shown.
        const lines = (await ctx.allows('manufacturing.getConsumption', url, req))
          ? ((await ctx.call('manufacturing.getConsumption', { id: row.id }, url, req)) as AnyRow)
          : null
        // The grid posts only the fields a row changed, so a prefilled row whose product or note
        // changed but whose figure did not still uses the figure it shows: its line's BOM need.
        const shown = new Map<string, string>()
        if (lines?.prefill === true) {
          const touched = new Set([...removed, ...(posted.updated ?? []).map((change) => change.id)])
          for (const line of (lines.components as AnyRow[] | undefined) ?? [])
            if (Number(line.need) > 0) {
              shown.set(String(line.productId), String(line.need))
              if (!touched.has(String(line.productId)))
                components.push({ productId: String(line.productId), consumed: String(line.need) })
            }
        }
        const figure = (values: AnyRow) =>
          (values.consumed !== undefined && values.consumed !== null) || typed(values.pieces)
        const usage = (id: string, values: AnyRow) =>
          figure(values) ? use(values) : shown.has(id) ? { consumed: shown.get(id) } : null
        for (const change of posted.updated ?? []) {
          const swapped = typed(change.values.productId) && String(change.values.productId) !== change.id
          const used = usage(change.id, change.values)
          if (swapped) {
            removed.push(change.id)
            components.push({ productId: String(change.values.productId), ...(used ?? {}) })
          } else if (used) components.push({ productId: change.id, ...used })
        }
        for (const change of posted.added ?? [])
          if (typed(change.values.productId))
            components.push({ productId: String(change.values.productId), ...use(change.values) })
        result = await ctx.call(
          'manufacturing.consumeProduction',
          {
            id: row.id,
            components,
            ...(removed.length ? { removed } : {}),
            confirmOveruse: Boolean(form.confirmOveruse) && form.confirmOveruse !== 'false',
            // Who on the floor reported the figures; sales must say (M11).
            ...(typed(form.reportedBy) ? { reportedBy: String(form.reportedBy) } : {}),
          },
          url,
          req,
        )
        // A refusal names its component in its own words; the grid field name adds nothing.
        for (const error of ((result as AnyRow).errors as AnyRow[] | undefined) ?? [])
          if (error.field === 'components') delete error.field
      } else if (form.action === 'start-work' && workOrderId)
        result = await ctx.call(
          'manufacturing.startWorkOrder',
          { id: workOrderId, version: workOrderVersion },
          url,
          req,
        )
      else if (form.action === 'pause-work' && workOrderId)
        result = await ctx.call(
          'manufacturing.pauseWorkOrder',
          { id: workOrderId, version: workOrderVersion },
          url,
          req,
        )
      else if (form.action === 'finish-work' && workOrderId)
        result = await ctx.call(
          'manufacturing.finishWorkOrder',
          { id: workOrderId, version: workOrderVersion },
          url,
          req,
        )
      else return text('unknown action', { status: 400 })
      if ((result as AnyRow).ok) return seeOther(self)
      if (plan)
        try {
          planCarry = JSON.parse(String(form.plan))
        } catch {}
      // These refusals say what is wrong in words; the posted field name adds nothing.
      for (const error of ((result as AnyRow).errors as AnyRow[] | undefined) ?? [])
        if (
          ['components', 'weight', 'reason', 'quantity', 'ph', 'sensory', 'updateBom'].includes(
            String(error.field),
          ) ||
          String(error.field ?? '').startsWith('plan.')
        )
          delete error.field
      row = (await ctx.call('manufacturing.getProduction', { id: params.id }, url, req)) as AnyRow
    } else if (req.method !== 'GET') return text('GET or POST', { status: 405 })
    // The queue decides what an open order is short of, against every order ahead of it.
    const queued = ['draft', 'confirmed', 'in_progress', 'to_close'].includes(String(row.state))
      ? (((await ctx.call('manufacturing.productionQueue', {}, url, req)) as AnyRow[]).find(
          (entry) => entry.id === row!.id,
        ) ?? null)
      : null
    const shortages = (queued?.shortages as AnyRow[] | undefined) ?? []
    const names = shortages.length
      ? new Map(
          (
            (await ctx.call(
              'product.listVariants',
              { ids: shortages.map((entry) => entry.productId) },
              url,
              req,
            )) as AnyRow[]
          ).map((variant) => [String(variant.id), String(variant.displayName ?? variant.name)]),
        )
      : new Map<string, string>()
    // The server says whether this reader records this order's use, and for sales or as the floor:
    // a salesperson records on the orders of their own sales only (M11).
    const recordingOptions =
      ['confirmed', 'in_progress'].includes(String(row.state)) &&
      (await ctx.allows('manufacturing.consumeProduction', url, req)) &&
      (await ctx.allows('manufacturing.recordingOptions', url, req))
        ? ((await ctx.call('manufacturing.recordingOptions', { id: row.id }, url, req)) as AnyRow)
        : null
    const recording = recordingOptions?.record === true
    const reports = (await ctx.allows('manufacturing.listConsumptionReports', url, req))
      ? ((await ctx.call(
          'manufacturing.listConsumptionReports',
          { productionId: row.id },
          url,
          req,
        )) as AnyRow[])
      : []
    const workLinks = await ctx.allows('manufacturing.getWorkOrder', url, req)
    // Sales reading the order it records for may not run it: only what the reader holds is offered.
    const may = {
      confirm: await ctx.allows('manufacturing.confirmProduction', url, req),
      start: await ctx.allows('manufacturing.startProduction', url, req),
      complete: await ctx.allows('manufacturing.completeProduction', url, req),
      cancel: await ctx.allows('manufacturing.cancelProduction', url, req),
      work: await ctx.allows('manufacturing.startWorkOrder', url, req),
    }
    // The order's lines, whether they are fixed (Q18) and whether its page starts them from the BOM
    // (M12): read with the lines, so a reader who records use needs no BOM of their own (Q20).
    const lineRead = recording
      ? ((await ctx.call('manufacturing.getConsumption', { id: row.id }, url, req)) as AnyRow)
      : null
    const consumption = (lineRead?.components as AnyRow[] | undefined) ?? []
    const searchProducts = recording && (await ctx.allows('product.listVariants', url, req))
    // A line added to an order may be counted in pieces too, so the column shows on an empty order.
    const countsPieces = Boolean(
      recording && options.countPieces && (await ctx.allows(options.countPieces, url, req)),
    )
    // Pieces are a way of entering use, never a stored figure of the grid's own.
    const pieceFacts =
      consumption.length && options.countPieces && (await ctx.allows(options.countPieces, url, req))
        ? new Map(
            (
              await optionalRead<AnyRow[]>(
                ctx,
                options.countPieces,
                {
                  lines: consumption.map((entry) => ({
                    id: entry.productId,
                    productId: entry.productId,
                    counted: entry.consumed ?? null,
                  })),
                },
                url,
                req,
                [],
              )
            ).map((entry) => [String(entry.id), entry]),
          )
        : null
    const cost =
      row.state !== 'draft' && (await ctx.allows('manufacturing.getProductionCost', url, req))
        ? ((await ctx.call('manufacturing.getProductionCost', { id: row.id }, url, req)) as AnyRow)
        : null
    const open = ['confirmed', 'in_progress'].includes(String(row.state))
    // BOMs stay with those who read them: sales recording use reads the policy with the lines (Q20).
    const bom =
      open && row.bomId && (await ctx.allows('manufacturing.getBom', url, req))
        ? ((await ctx.call('manufacturing.getBom', { id: row.bomId }, url, req)) as AnyRow | null)
        : null
    const floorManage = open && (await ctx.allows('manufacturing.scrapProduction', url, req))
    const checks = (
      (await ctx.allows('manufacturing.listQualityChecks', url, req))
        ? await ctx.call('manufacturing.listQualityChecks', { productionId: row.id }, url, req)
        : []
    ) as AnyRow[]
    const mayCheck = checks.length > 0 && (await ctx.allows('manufacturing.checkQuality', url, req))
    // P12: the sale or rule an order was drafted from opens for a reader who may read it.
    const kind = ['sale', 'rule'].includes(String(row.orderSource)) ? String(row.orderSource) : 'manual'
    const sourceDocument =
      kind === 'sale' && row.saleOrderId
        ? {
            label: String(row.origin ?? row.saleOrderId),
            href: (await ctx.allows('sale.getOrder', url, req))
              ? inLocale(url, `/admin/sales/orders/${encodeURIComponent(String(row.saleOrderId))}`)
              : null,
          }
        : kind === 'rule' && row.orderpointId
          ? {
              label: ctx.translate(ctx.localeOf(url, req))('manufacturing_backend.source.openRule'),
              href: (await ctx.allows('stock.getOrderpointSupply', url, req))
                ? inLocale(url, `/admin/stock/replenishment/${encodeURIComponent(String(row.orderpointId))}`)
                : null,
            }
          : null
    const productName = floorManage
      ? (((await ctx.call('product.listVariants', { ids: [row.productId] }, url, req)) as AnyRow[])[0]
          ?.displayName ?? null)
      : null
    const output = {
      record: open && (await ctx.allows('manufacturing.recordOutput', url, req)),
      close: open && (await ctx.allows('manufacturing.completeProduction', url, req)),
    }
    // A draft's materials, for a reader who may save or confirm it (M11).
    const draft = row.state === 'draft'
    const savesPlan = draft && (await ctx.allows('manufacturing.saveProduction', url, req))
    const planRows = draft && (may.confirm || savesPlan) ? ((row.plan as AnyRow[] | undefined) ?? []) : null
    // What the order makes is read in the reader's words where they may read products and units (Q23).
    const readsProducts = await ctx.allows('product.listVariants', url, req)
    const readsUnits = await ctx.allows('uom.listUnits', url, req)
    const [componentNames, unitNames] =
      readsProducts ||
      readsUnits ||
      consumption.length ||
      reports.length ||
      output.record ||
      output.close ||
      row.closedShort ||
      cost
        ? await Promise.all([
            readsProducts || consumption.length || reports.length
              ? (ctx.call(
                  'product.listVariants',
                  {
                    ids: [
                      ...new Set([
                        ...(readsProducts ? [String(row.productId)] : []),
                        ...(planRows ?? []).map((line) => String(line.productId)),
                        ...consumption.map((entry) => String(entry.productId)),
                        ...reports.flatMap((report) =>
                          [
                            ...((report.lines as AnyRow[] | undefined) ?? []),
                            ...changedLines(report, 'removed'),
                            ...changedLines(report, 'added'),
                          ].map((line) => String(line.productId)),
                        ),
                      ]),
                    ],
                  },
                  url,
                  req,
                ) as Promise<AnyRow[]>)
              : Promise.resolve([] as AnyRow[]),
            readsUnits ||
            consumption.length ||
            reports.length ||
            output.record ||
            output.close ||
            row.closedShort ||
            cost
              ? (ctx.call('uom.listUnits', {}, url, req) as Promise<AnyRow[]>)
              : Promise.resolve([] as AnyRow[]),
          ])
        : [[], []]
    const updatesBom =
      planRows !== null &&
      Boolean(row.bomId) &&
      may.confirm &&
      (await ctx.allows('manufacturing.saveBom', url, req))
    const searchesPlan = planRows !== null && readsProducts
    const nameOf = (rows: AnyRow[], id: unknown, field = 'name') =>
      String(rows.find((entry) => entry.id === id)?.[field] ?? id)
    return adminPage(ctx, url, req, {
      title: String(row.name),
      translate: false,
      active: '/admin/manufacturing',
      body: (_, frame) =>
        orderScreen(
          _,
          frame,
          row!,
          resultErrors(result, _, 'manufacturing_backend.error.invalid'),
          self,
          shortages.map((entry) =>
            _('manufacturing_backend.orders.shortItem', {
              product: names.get(String(entry.productId)) ?? String(entry.productId),
              need: String(entry.need),
              available: String(entry.available),
              incoming: String(entry.incoming),
            }),
          ),
          consumption.map((entry) => ({
            productId: String(entry.productId),
            product: nameOf(componentNames, entry.productId, 'displayName'),
            unit: nameOf(unitNames, entry.uomId),
            need: String(entry.need),
            consumed: String(entry.consumed),
            returned: String(entry.returned ?? '0'),
            extra: entry.extra === true,
            used:
              entry.recorded === true ||
              [entry.consumed, entry.returned, entry.scrapped].some((value) => Number(value ?? 0) > 1e-9),
            short: String(entry.short ?? '0'),
            ...(pieceFacts ? { pieces: piecesOf(pieceFacts.get(String(entry.productId))) } : {}),
          })),
          { ...output, unit: nameOf(unitNames, row!.productUomId) },
          cost
            ? {
                provisional: String(cost.provisional),
                issued: String(cost.issued),
                actual: cost.actual == null ? null : String(cost.actual),
                currency: String(cost.currency),
                labour: cost.labour == null ? null : String(cost.labour),
                varianceHeld: cost.varianceHeld == null ? null : String(cost.varianceHeld),
                varianceSold: cost.varianceSold == null ? null : String(cost.varianceSold),
              }
            : null,
          {
            what: {
              product: nameOf(componentNames, row!.productId, 'displayName'),
              unit: nameOf(unitNames, row!.productUomId),
              scheduled: row!.scheduledStart ? String(row!.scheduledStart) : null,
            },
            ...(planRows
              ? {
                  plan: {
                    rows: planRows.map((line) => ({
                      id: String(line.id),
                      productId: String(line.productId),
                      product: nameOf(componentNames, line.productId, 'displayName'),
                      quantity: String(line.quantity),
                      unit: nameOf(unitNames, line.uomId),
                    })),
                    saved: row!.planSaved === true,
                    bom: Boolean(row!.bomId),
                    updateBom: updatesBom,
                    searchProducts: searchesPlan,
                    save: savesPlan,
                    carry: planCarry,
                  },
                }
              : {}),
            warning: (lineRead ? lineRead.policy : bom?.consumption) === 'warning',
            fixedLines: lineRead?.fixed === true,
            prefill: lineRead?.prefill === true,
            weigh:
              Number(bom?.unitWeight ?? 0) > 0
                ? { unitWeight: String(bom!.unitWeight), tolerance: String(bom!.weightTolerance ?? 0) }
                : null,
            product: { id: String(row!.productId), name: String(productName ?? row!.productId) },
            manage: floorManage,
            recordUse: recording,
            searchProducts,
            countPieces: countsPieces,
            forSale: recordingOptions?.forSale === true,
            reporters: ((recordingOptions?.reporters as AnyRow[] | undefined) ?? []).map((person) => ({
              id: String(person.id),
              name: String(person.name),
            })),
            workLinks,
            may,
            back,
            reports: reports.map((report) => ({
              id: String(report.id),
              pickingId: report.pickingId == null ? null : String(report.pickingId),
              recordedAt: String(report.recordedAt),
              recordedBy: (report.recordedBy as AnyRow | null)?.name
                ? String((report.recordedBy as AnyRow).name)
                : '',
              reportedBy: (report.reportedBy as AnyRow | null)?.name
                ? String((report.reportedBy as AnyRow).name)
                : '',
              forSale: report.forSale === true,
              lines: ((report.lines as AnyRow[] | undefined) ?? []).map((line) => ({
                product: nameOf(componentNames, line.productId, 'displayName'),
                quantity: String(line.quantity),
                unit: nameOf(unitNames, line.uomId),
                pieces: line.pieces == null ? null : String(line.pieces),
              })),
              removed: changedLines(report, 'removed').map((line) =>
                nameOf(componentNames, line.productId, 'displayName'),
              ),
              added: changedLines(report, 'added').map((line) =>
                nameOf(componentNames, line.productId, 'displayName'),
              ),
            })),
          },
          {
            check: mayCheck,
            checks: checks.map((check) => ({
              id: String(check.id),
              lotName: String(check.lotName ?? check.lotId),
              state: String(check.state),
              ph: check.ph == null ? null : String(check.ph),
              sensory: check.sensory == null ? null : String(check.sensory),
              note: check.note == null ? null : String(check.note),
              range: `${String(check.phMin ?? '—')}–${String(check.phMax ?? '—')}`,
              ...(check.templateId ? { template: qualityTemplateView(_, check) } : {}),
            })),
          },
          {
            kind: kind as 'sale' | 'rule' | 'manual',
            document: sourceDocument,
            deadline: row!.deadline ? String(row!.deadline) : null,
            notice: row!.saleNotice === 'cancelled' || row!.saleNotice === 'changed' ? row!.saleNotice : null,
          },
        ),
    })
  }

export const routes: Record<string, RouteEntry> = {
  '/admin/manufacturing':
    (ctx: ServeContext): Route =>
    async (url, req) => {
      if (req.method === 'POST') {
        if (crossSite(req)) return text('Forbidden', { status: 403 })
        const form = await readForm(req)
        const values = productionValues(form)
        const result = await saveProduction(ctx, url, req, values)
        if ((result as AnyRow).ok) return seeOther(inLocale(url, '/admin/manufacturing'))
        const _ = ctx.translate(ctx.localeOf(url, req))
        return productionCreatePage(
          ctx,
          url,
          req,
          inLocale(url, '/admin/manufacturing'),
          values,
          resultErrors(result, _, 'manufacturing_backend.error.invalid'),
        )
      }
      if (req.method !== 'GET') return text('GET or POST', { status: 405 })
      // `?orderSource=sale` is a link a sale or a rule can hand out: it becomes the list's own filter.
      const wantedSource = url.searchParams.get('orderSource')
      if (wantedSource !== null) {
        const base = new URL(url)
        base.searchParams.delete('orderSource')
        if (!(ORDER_SOURCES as readonly string[]).includes(wantedSource))
          return seeOther(`${base.pathname}${base.search}`)
        const { state } = parseListState(productionListSearch, base)
        const filters = [
          ...state.filters.filter((filter) => !('field' in filter) || filter.field !== 'orderSource'),
          { kind: 'rule' as const, field: 'orderSource', operator: 'equals' as const, value: wantedSource },
        ]
        return seeOther(encodeListState({ ...state, filters }, base))
      }
      // Sales reads the list too (Q20): only what names the orders' products is read, not the BOMs,
      // work centers and locations that planning an order needs.
      const [variants, rows, plans] = await Promise.all([
        optionalRead<AnyRow[]>(ctx, 'product.listVariants', {}, url, req, []),
        ctx.call('manufacturing.productionQueue', {}, url, req) as Promise<AnyRow[]>,
        ctx.allows('manufacturing.saveProduction', url, req),
      ])
      const productsById = new Map(
        variants.map((row) => [String(row.id), String(row.templateName ?? row.name ?? row.id)]),
      )
      return adminPage(ctx, url, req, {
        title: 'manufacturing_backend.orders.title',
        body: async (_, frame) => {
          const search = await rowListSearch(ctx, url, req, {
            spec: productionListSearch,
            rows: rows.map((row, index) => ({
              id: String(row.id),
              name: String(row.name),
              product: productsById.get(String(row.productId)) ?? String(row.productId),
              quantity: String(row.productQty),
              state: String(row.state),
              material: row.material ? String(row.material) : '',
              orderSource: String(row.orderSource ?? 'manual'),
              queue: index,
              href: inLocale(url, `/admin/manufacturing/orders/${encodeURIComponent(String(row.id))}`),
            })),
            frame,
            name: 'manufacturing-order-filter',
            bodyId: 'manufacturing-order-list',
            functions: manufacturingSearchFunctions,
            labels: { searchPlaceholder: _('manufacturing_backend.orders.title') },
            fieldChoices: {
              orderSource: ORDER_SOURCES.map((value) => ({
                value,
                label: _(`manufacturing_backend.orderSource.${value}`),
              })),
            },
            groupLabel: (key, value) =>
              key === 'orderSource'
                ? _(`manufacturing_backend.orderSource.${String(value || 'manual')}`)
                : manufacturingGroupLabel(_, key, value),
          })
          return ordersListScreen(
            _,
            {
              rows: search.rows,
              ...(search.groups ? { table: { groups: search.groups } } : {}),
              createHref: plans ? inLocale(url, '/admin/manufacturing/new') : null,
            },
            search.frame,
          )
        },
      })
    },

  '/admin/manufacturing/new':
    (ctx: ServeContext): Route =>
    async (url, req) => {
      const here = inLocale(url, '/admin/manufacturing/new')
      if (req.method === 'POST') {
        if (crossSite(req)) return text('Forbidden', { status: 403 })
        const form = await readForm(req)
        const values = productionValues(form)
        const result = await saveProduction(ctx, url, req, values)
        if ((result as AnyRow).ok) return seeOther(inLocale(url, '/admin/manufacturing'))
        const _ = ctx.translate(ctx.localeOf(url, req))
        return productionCreatePage(
          ctx,
          url,
          req,
          here,
          values,
          resultErrors(result, _, 'manufacturing_backend.error.invalid'),
        )
      }
      if (req.method !== 'GET') return text('GET or POST', { status: 405 })
      return productionCreatePage(ctx, url, req, here)
    },

  '/admin/manufacturing/orders/{id}': orderRoute(),

  // M11: the products a sale drafts an order for without a BOM, behind the settings gear.
  '/admin/manufacturing/make-to-order':
    (ctx: ServeContext): Route =>
    async (url, req) => {
      if (crossSite(req)) return text('Forbidden', { status: 403 })
      if (req.method !== 'GET' && req.method !== 'POST') return text('GET or POST', { status: 405 })
      const here = inLocale(url, '/admin/manufacturing/make-to-order')
      const configure = await ctx.allows('manufacturing.saveMakeToOrder', url, req)
      let result: unknown = { ok: true }
      if (req.method === 'POST') {
        if (!configure) return text('Forbidden', { status: 403 })
        const form = await readForm(req)
        // The grid posts its changes: a row is its product, so only added and removed rows count.
        let posted: { added?: Array<{ values: AnyRow }>; removed?: string[] } = {}
        try {
          posted = JSON.parse(String(form.products || '{}'))
        } catch {}
        result = await ctx.call(
          'manufacturing.saveMakeToOrder',
          {
            added: (posted.added ?? [])
              .map((change) => String(change.values.productId ?? ''))
              .filter(Boolean),
            removed: (posted.removed ?? []).map(String),
          },
          url,
          req,
        )
        if ((result as AnyRow).ok === true) return seeOther(`${here}${here.includes('?') ? '&' : '?'}saved=1`)
        for (const error of ((result as AnyRow).errors as AnyRow[] | undefined) ?? [])
          if (error.field === 'added' || error.field === 'removed') delete error.field
      }
      const listed = (await ctx.call('manufacturing.listMakeToOrder', {}, url, req)) as AnyRow[]
      const names = listed.length
        ? new Map(
            (
              (await ctx.call(
                'product.listVariants',
                { ids: listed.map((row) => row.productId) },
                url,
                req,
              )) as AnyRow[]
            ).map((variant) => [String(variant.id), String(variant.displayName ?? variant.name)]),
          )
        : new Map<string, string>()
      const searchProducts = configure && (await ctx.allows('product.listVariants', url, req))
      return adminPage(ctx, url, req, {
        title: 'manufacturing_backend.makeToOrder.title',
        active: '/admin/manufacturing/make-to-order',
        body: (_, frame) =>
          makeToOrderScreen(
            _,
            frame,
            {
              rows: listed
                .map((row) => ({
                  productId: String(row.productId),
                  product: names.get(String(row.productId)) ?? String(row.productId),
                }))
                .sort((a, b) => a.product.localeCompare(b.product)),
              configure,
              searchProducts,
            },
            here,
            resultErrors(result, _, 'manufacturing_backend.error.invalid'),
            url.searchParams.get('saved') === '1',
          ),
      })
    },

  '/admin/manufacturing/skills':
    (ctx: ServeContext): Route =>
    async (url, req) => {
      if (crossSite(req)) return text('Forbidden', { status: 403 })
      if (req.method !== 'GET' && req.method !== 'POST') return text('GET or POST', { status: 405 })
      const here = inLocale(url, '/admin/manufacturing/skills')
      const configure = await ctx.allows('manufacturing.saveOperatorSkills', url, req)
      const read = async () =>
        ((await ctx.call('manufacturing.listOperatorSkills', {}, url, req)) as AnyRow[])
          .map(
            (row): OperatorSkillRow => ({
              id: String(row.id),
              userId: String(row.userId),
              skill: String(row.skill),
              level: Number(row.level),
              lead: row.lead === true,
            }),
          )
          .sort((a, b) => a.skill.localeCompare(b.skill) || a.userId.localeCompare(b.userId))
      let result: unknown = { ok: true }
      if (req.method === 'POST') {
        if (!configure) return text('Forbidden', { status: 403 })
        const form = await readForm(req)
        // The grid posts its changes; the whole grid is saved at once, saved rows with their edits.
        let posted: {
          added?: Array<{ values: AnyRow }>
          updated?: Array<{ id: string; values: AnyRow }>
          removed?: string[]
        } = {}
        try {
          posted = JSON.parse(String(form.skills || '{}'))
        } catch {}
        const removed = (posted.removed ?? []).map(String)
        const edits = new Map((posted.updated ?? []).map((change) => [String(change.id), change.values]))
        const rows = [
          ...(await read())
            .filter((row) => !removed.includes(row.id))
            .map((row) => ({ ...row, ...(edits.get(row.id) ?? {}), userId: row.userId, skill: row.skill })),
          ...(posted.added ?? []).map((change) => change.values),
        ].map((row) => ({ userId: row.userId, skill: row.skill, level: row.level, lead: row.lead === true }))
        result = await ctx.call('manufacturing.saveOperatorSkills', { rows, removed }, url, req)
        if ((result as AnyRow).ok === true) return seeOther(`${here}${here.includes('?') ? '&' : '?'}saved=1`)
        // A refusal names its row in its own words; the field name adds nothing.
        for (const error of ((result as AnyRow).errors as AnyRow[] | undefined) ?? [])
          if (error.field === 'rows' || error.field === 'removed') delete error.field
      }
      const [rows, centers, people] = await Promise.all([
        read(),
        ctx.call('manufacturing.listWorkCenters', {}, url, req) as Promise<AnyRow[]>,
        configure
          ? (ctx.call('manufacturing.listOperatorCandidates', {}, url, req) as Promise<AnyRow[]>)
          : Promise.resolve([] as AnyRow[]),
      ])
      const skills = new Map<string, string[]>()
      for (const center of centers)
        if (center.active !== false && String(center.skill ?? '').trim())
          skills.set(String(center.skill).trim(), [
            ...(skills.get(String(center.skill).trim()) ?? []),
            String(center.name),
          ])
      // Without the configure grant the names come from the saved rows.
      const names = configure
        ? people.map((person) => ({ id: String(person.id), name: String(person.name) }))
        : [
            ...new Map(
              ((await ctx.call('manufacturing.listOperatorSkills', {}, url, req)) as AnyRow[]).map((row) => [
                String(row.userId),
                { id: String(row.userId), name: String(row.name) },
              ]),
            ).values(),
          ]
      return adminPage(ctx, url, req, {
        title: 'manufacturing_backend.skills.title',
        active: '/admin/manufacturing/skills',
        body: (_, frame) =>
          operatorSkillsScreen(
            _,
            frame,
            {
              rows,
              people: names,
              skills: [...skills].map(([skill, list]) => ({ skill, centers: list })),
              configure,
            },
            here,
            resultErrors(result, _, 'manufacturing_backend.error.invalid'),
            req.method === 'GET' && url.searchParams.get('saved') === '1',
          ),
      })
    },

  '/admin/manufacturing/quality-templates':
    (ctx: ServeContext): Route =>
    async (url, req) => {
      if (req.method !== 'GET') return text('GET', { status: 405 })
      const rows = (await ctx.call(
        'manufacturing.listQualityTemplates',
        { includeArchived: true },
        url,
        req,
      )) as AnyRow[]
      const ids = [
        ...new Set(
          rows
            .map((row) => row.productId)
            .filter((id) => id != null)
            .map(String),
        ),
      ]
      const variants = ids.length
        ? ((await ctx.call('product.listVariants', { ids }, url, req)) as AnyRow[])
        : []
      const configure = await ctx.allows('manufacturing.saveQualityTemplate', url, req)
      return adminPage(ctx, url, req, {
        title: 'manufacturing_backend.qualityTemplates.title',
        active: '/admin/manufacturing/quality-templates',
        body: (_, frame) =>
          qualityTemplatesListScreen(
            _,
            {
              rows: rows.map((row) => ({
                id: String(row.id),
                name: String(row.name),
                product: row.productId
                  ? String(
                      variants.find((variant) => variant.id === row.productId)?.displayName ?? row.productId,
                    )
                  : '—',
                criteria: ((row.criteria as AnyRow[]) ?? []).length,
                active: row.active !== false,
                href: templatesPath(url, String(row.id)),
              })),
              createHref: configure ? templatesPath(url, 'new') : null,
            },
            frame,
          ),
      })
    },

  '/admin/manufacturing/quality-templates/new': qualityTemplateRoute,

  '/admin/manufacturing/quality-templates/{id}': qualityTemplateRoute,

  '/admin/manufacturing/consumption':
    (ctx: ServeContext): Route =>
    async (url, req) => {
      if (req.method !== 'GET') return text('GET', { status: 405 })
      const rows = (await ctx.call('manufacturing.consumptionVariance', {}, url, req)) as AnyRow[]
      const [variants, units] = rows.length
        ? await Promise.all([
            ctx.call(
              'product.listVariants',
              { ids: [...new Set(rows.map((row) => row.productId))] },
              url,
              req,
            ) as Promise<AnyRow[]>,
            ctx.call('uom.listUnits', {}, url, req) as Promise<AnyRow[]>,
          ])
        : [[], []]
      const nameOf = (list: AnyRow[], id: unknown, field = 'name') =>
        String(list.find((entry) => entry.id === id)?.[field] ?? id)
      return adminPage(ctx, url, req, {
        title: 'manufacturing_backend.variance.title',
        active: '/admin/manufacturing/consumption',
        body: async (_, frame) => {
          const search = await rowListSearch(ctx, url, req, {
            spec: varianceListSearch,
            rows: rows.map((row, index) => {
              const difference = Number(row.difference)
              return {
                id: `${String(row.productionId)}:${String(row.productId)}`,
                order: String(row.productionName),
                component: nameOf(variants, row.productId, 'displayName'),
                unit: nameOf(units, row.uomId),
                expected: Number(row.expected),
                used: Number(row.used),
                difference,
                percent: row.percent == null ? null : Number(row.percent),
                standing: difference > 1e-9 ? 'over' : difference < -1e-9 ? 'under' : 'within',
                rank: index,
                href: inLocale(
                  url,
                  `/admin/manufacturing/orders/${encodeURIComponent(String(row.productionId))}`,
                ),
              }
            }),
            frame,
            name: 'manufacturing-variance-filter',
            bodyId: 'manufacturing-variance-list',
            functions: manufacturingSearchFunctions,
            labels: { searchPlaceholder: _('manufacturing_backend.variance.title') },
            groupLabel: (key, value) =>
              key === 'standing' && _.resolves(`manufacturing_backend.variance.${String(value)}`)
                ? _(`manufacturing_backend.variance.${String(value)}`)
                : manufacturingGroupLabel(_, key, value),
          })
          return consumptionVarianceScreen(
            _,
            { rows: search.rows, ...(search.groups ? { table: { groups: search.groups } } : {}) },
            search.frame,
          )
        },
      })
    },

  '/admin/manufacturing/work':
    (ctx: ServeContext): Route =>
    async (url, req) => {
      if (req.method !== 'GET') return text('GET', { status: 405 })
      const rows = (await ctx.call('manufacturing.listWorkOrders', {}, url, req)) as AnyRow[]
      // `?workcenter=<id>` is a link a work center can hand out: it becomes the list's own filter
      // on that work center, which the bar counts and clears like any other.
      const centerId = url.searchParams.get('workcenter')
      if (centerId) {
        const name =
          rows.find((row) => String(row.workCenterId) === centerId)?.workCenterName ??
          ((await ctx.call('manufacturing.listWorkCenters', {}, url, req)) as AnyRow[]).find(
            (center) => String(center.id) === centerId,
          )?.name
        const base = new URL(url)
        base.searchParams.delete('workcenter')
        if (!name) return seeOther(`${base.pathname}${base.search}`)
        const { state } = parseListState(workOrderListSearch, base)
        const filters = [
          ...state.filters,
          { kind: 'rule' as const, field: 'workCenter', operator: 'equals' as const, value: String(name) },
        ]
        return seeOther(encodeListState({ ...state, filters }, base))
      }
      return adminPage(ctx, url, req, {
        title: 'manufacturing_backend.work.title',
        active: '/admin/manufacturing/work',
        body: async (_, frame) => {
          const search = await rowListSearch(ctx, url, req, {
            spec: workOrderListSearch,
            rows: rows.map((row, index) => ({
              id: String(row.id),
              order: String(row.productionName),
              name: String(row.name),
              workCenter: String(row.workCenterName ?? ''),
              operator: String(row.operatorName ?? ''),
              minutes: Number(row.durationExpected),
              state: String(row.state),
              queue: index,
              href: inLocale(url, `/admin/manufacturing/work/${encodeURIComponent(String(row.id))}`),
            })),
            frame,
            name: 'manufacturing-work-filter',
            bodyId: 'manufacturing-work-list',
            functions: manufacturingSearchFunctions,
            labels: { searchPlaceholder: _('manufacturing_backend.work.title') },
            groupLabel: (key, value) =>
              key === 'state' && _.resolves(`manufacturing_backend.workState.${String(value)}`)
                ? _(`manufacturing_backend.workState.${String(value)}`)
                : manufacturingGroupLabel(_, key, value),
          })
          return workOrdersListScreen(
            _,
            { rows: search.rows, ...(search.groups ? { table: { groups: search.groups } } : {}) },
            search.frame,
          )
        },
      })
    },

  '/admin/manufacturing/work/{id}':
    (ctx: ServeContext): Route =>
    async (url, req, params) => {
      if (crossSite(req)) return text('Forbidden', { status: 403 })
      if (req.method !== 'GET' && req.method !== 'POST') return text('GET or POST', { status: 405 })
      const read = async () =>
        (await ctx.call('manufacturing.getWorkOrder', { id: params.id }, url, req)) as AnyRow | null
      const row = await read()
      if (!row) return text('not found', { status: 404 })
      const path = inLocale(url, `/admin/manufacturing/work/${encodeURIComponent(String(row.id))}`)
      let result: unknown = { ok: true }
      let values: Record<string, string> | undefined
      if (req.method === 'POST') {
        const form = await readForm(req)
        const version = Number(row.version)
        // A run ends with the minutes it took: the page always asks, so empty is refused here.
        const minutesOf = (value: unknown) => (String(value ?? '').trim() ? String(value) : 'missing')
        if (form.action === 'start')
          result = await ctx.call('manufacturing.startWorkOrder', { id: row.id, version }, url, req)
        else if (form.action === 'pause') {
          values = { pauseMinutes: String(form.pauseMinutes ?? '') }
          result = await ctx.call(
            'manufacturing.pauseWorkOrder',
            { id: row.id, version, minutes: minutesOf(form.pauseMinutes) },
            url,
            req,
          )
        } else if (form.action === 'take') {
          values = { minutes: String(form.minutes ?? '') }
          result = await ctx.call(
            'manufacturing.takeWorkOrder',
            { id: row.id, version, minutes: row.state === 'in_progress' ? minutesOf(form.minutes) : null },
            url,
            req,
          )
        } else if (form.action === 'output')
          result = await ctx.call(
            'manufacturing.recordOutput',
            {
              id: row.productionId,
              quantity: form.quantity,
              lotName: form.lotName || null,
              weight: form.weight || null,
            },
            url,
            req,
          )
        else if (form.action === 'finish') {
          // The page asks for the minutes; an empty field must not fall back to the clock.
          values = {
            actualMinutes: String(form.actualMinutes ?? ''),
            note: String(form.note ?? ''),
            loss: String(form.loss ?? ''),
          }
          result = values.actualMinutes.trim()
            ? await ctx.call(
                'manufacturing.finishWorkOrder',
                {
                  id: row.id,
                  version,
                  actualMinutes: values.actualMinutes,
                  note: values.note,
                  loss: values.loss,
                },
                url,
                req,
              )
            : { ok: false, errors: [{ field: 'actualMinutes', code: 'manufacturing.error.minutesInvalid' }] }
        } else if (form.action === 'assign') {
          values = {
            operatorId: String(form.operatorId ?? ''),
            assignMinutes: String(form.assignMinutes ?? ''),
          }
          result = await ctx.call(
            'manufacturing.assignWorkOrder',
            {
              id: row.id,
              version,
              operatorId: values.operatorId || null,
              minutes: row.state === 'in_progress' ? minutesOf(form.assignMinutes) : null,
            },
            url,
            req,
          )
        } else return text('unknown action', { status: 400 })
        if ((result as AnyRow).ok) return seeOther(path)
        // Each refusal names its own field in words; the posted field name adds nothing.
        for (const error of ((result as AnyRow).errors as AnyRow[] | undefined) ?? [])
          if (
            ['actualMinutes', 'operatorId', 'minutes', 'loss', 'weight', 'quantity'].includes(
              String(error.field),
            )
          )
            delete error.field
      }
      const me = (await ctx.requestIdentityOf(url, req))?.userId
      const may = {
        work: await ctx.allows('manufacturing.startWorkOrder', url, req),
        assign: await ctx.allows('manufacturing.assignWorkOrder', url, req),
        take:
          Boolean(me) && row.operatorId !== me && (await ctx.allows('manufacturing.takeWorkOrder', url, req)),
        output: Boolean(row.last) && (await ctx.allows('manufacturing.recordOutput', url, req)),
      }
      const order = (await ctx.allows('manufacturing.getProduction', url, req))
        ? ((await ctx.call(
            'manufacturing.getProduction',
            { id: row.productionId },
            url,
            req,
          )) as AnyRow | null)
        : null
      const bom =
        order && may.output && order.bomId
          ? ((await ctx.call('manufacturing.getBom', { id: order.bomId }, url, req)) as AnyRow | null)
          : null
      const unit =
        order && (await ctx.allows('uom.listUnits', url, req))
          ? String(
              ((await ctx.call('uom.listUnits', {}, url, req)) as AnyRow[]).find(
                (entry) => entry.id === order.productUomId,
              )?.name ?? order.productUomId,
            )
          : ''
      return adminPage(ctx, url, req, {
        title: `${String(row.productionName)} · ${String(row.name)}`,
        translate: false,
        active: '/admin/manufacturing/work',
        body: (_, frame) =>
          workOrderScreen(_, frame, {
            row,
            action: path,
            orderHref: inLocale(
              url,
              `/admin/manufacturing/orders/${encodeURIComponent(String(row.productionId))}`,
            ),
            errors: resultErrors(result, _, 'manufacturing_backend.error.invalid'),
            may,
            unit,
            weigh:
              Number(bom?.unitWeight ?? 0) > 0
                ? { unitWeight: String(bom!.unitWeight), tolerance: String(bom!.weightTolerance ?? 0) }
                : null,
            ...(values ? { values } : {}),
          }),
      })
    },

  '/admin/manufacturing/boms':
    (ctx: ServeContext): Route =>
    async (url, req) => {
      if (req.method !== 'GET') return text('GET', { status: 405 })
      return bomsPage(ctx, url, req, await common(ctx, url, req))
    },

  '/admin/manufacturing/boms/record-command': bomRecordCommand,
  '/admin/manufacturing/boms/{id}/context': bomContext,
  '/admin/manufacturing/boms/{id}': bomPageRoute,

  '/admin/manufacturing/boms/new': bomNewRoute,

  '/admin/manufacturing/work-centers':
    (ctx: ServeContext): Route =>
    async (url, req) => {
      if (crossSite(req)) return text('Forbidden', { status: 403 })
      if (req.method !== 'GET' && req.method !== 'POST') return text('GET or POST', { status: 405 })
      if (!(await ctx.allows('manufacturing.listWorkCenters', url, req)))
        return adminPage(ctx, url, req, {
          title: 'manufacturing_backend.workCenters.title',
          status: 403,
          body: (_, frame) => workCentersLockedScreen(_, frame),
        })
      const rows = (await ctx.call(
        'manufacturing.listWorkCenters',
        { includeArchived: true },
        url,
        req,
      )) as AnyRow[]
      const editId = url.searchParams.get('edit') ?? ''
      const editingRow = editId ? (rows.find((row) => String(row.id) === editId) ?? null) : null
      if (editId && !editingRow) return text('not found', { status: 404 })
      if (req.method === 'POST') {
        const form = await readForm(req)
        const command = form.action ?? ''
        if (command === 'archive' || command === 'restore') {
          const target = rows.find((row) => String(row.id) === String(form.id ?? ''))
          if (!target) return text('not found', { status: 404 })
          const values = workCenterValues(target)
          const result = await ctx.call(
            command === 'archive' ? 'manufacturing.archiveWorkCenter' : 'manufacturing.restoreWorkCenter',
            { id: values.id },
            url,
            req,
          )
          if ((result as AnyRow).ok) return seeOther(workCenterListPath(url))
          const _ = ctx.translate(ctx.localeOf(url, req))
          return workCentersPage(
            ctx,
            url,
            req,
            rows,
            values,
            resultErrors(result, _, 'manufacturing_backend.error.invalid'),
            true,
            true,
          )
        }

        const legacyId = form.id ?? ''
        const legacyRow = legacyId ? (rows.find((row) => String(row.id) === String(legacyId)) ?? null) : null
        const current = editingRow ?? legacyRow
        const values = workCenterValues({ ...form, id: editId || legacyId || undefined })
        const result = await saveWorkCenter(ctx, url, req, values)
        if ((result as AnyRow).ok) return seeOther(workCenterListPath(url))
        const _ = ctx.translate(ctx.localeOf(url, req))
        return workCentersPage(
          ctx,
          url,
          req,
          rows,
          values,
          resultErrors(result, _, 'manufacturing_backend.error.invalid'),
          Boolean(current),
          true,
        )
      }
      return workCentersPage(
        ctx,
        url,
        req,
        rows,
        editingRow ? workCenterValues(editingRow) : undefined,
        [],
        Boolean(editingRow),
      )
    },
}
