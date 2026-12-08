import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { channelError, defineChannelRoute, idempotencyKey, routesOf } from '../channel_api/core.ts'

/**
 * The shop floor on a staff phone (#2003, mobile MOB-UI-611–620): orders the floor works, what they
 * use and make, their lot checks, and the operations a worker runs. Every write names the version it
 * read and carries an idempotency key; Manufacturing's own functions check the version and replay a
 * retried key, so an honest retry is never told it conflicted with itself. Permissions are
 * Manufacturing's: a worker runs operations, the foreman plans, checks lots and reads costs.
 */

type Req = Parameters<Route>[1]
type Row = Record<string, unknown>
type Identity = { companyId: string | null; userId: string }

const id = { type: 'string', minLength: 1, maxLength: 200 }
const decimal = { type: 'string', pattern: '^\\d+(?:\\.\\d+)?$' }
const wholeCount = { type: 'string', pattern: '^\\d{1,9}$' }
const version = { type: 'integer', minimum: 0 }
const envelope = (data: unknown) => ({
  type: 'object',
  properties: { data, error: {}, meta: { type: 'object' } },
})
const idParams = {
  type: 'object',
  additionalProperties: false,
  properties: { id },
  required: ['id'],
}
const body = (properties: Row, required: string[] = []) => ({
  type: 'object',
  additionalProperties: false,
  properties: { expectedVersion: version, ...properties },
  required: ['expectedVersion', ...required],
})
const components = {
  type: 'array',
  minItems: 1,
  maxItems: 100,
  items: {
    type: 'object',
    additionalProperties: false,
    properties: { productId: id, quantity: decimal },
    required: ['productId', 'quantity'],
  },
}
const mutationResponses = (data: unknown) => ({
  '200': envelope(data),
  '400': envelope({ type: 'null' }),
  '404': envelope({ type: 'null' }),
  '409': envelope({ type: 'null' }),
  '422': envelope({ type: 'null' }),
})

export const ORDER_SOURCES = ['sale', 'rule', 'manual'] as const
export const DUE_WINDOWS = ['overdue', 'today', 'week', 'none'] as const
const ORDER_STATES = ['draft', 'confirmed', 'in_progress', 'to_close', 'done', 'cancelled'] as const
const WORK_STATES = ['pending', 'ready', 'in_progress', 'paused', 'done', 'cancelled'] as const

const orderSummary = {
  type: 'object',
  properties: {
    id,
    name: { type: 'string' },
    state: { type: 'string', enum: ORDER_STATES },
    productId: id,
    productName: { type: 'string' },
    quantity: decimal,
    produced: decimal,
    uomId: id,
    source: { type: 'string', enum: ORDER_SOURCES },
    deadline: { type: ['string', 'null'], format: 'date-time' },
    scheduledStart: { type: ['string', 'null'], format: 'date-time' },
    priority: { type: 'integer' },
    material: { type: ['string', 'null'], enum: ['ready', 'waiting', 'short', null] },
    version,
  },
}
/** One component line of an order, as the floor reads and reports it (ketviet-app#126). */
const orderComponent = {
  type: 'object',
  properties: {
    productId: id,
    productName: { type: 'string' },
    need: decimal,
    consumed: decimal,
    returned: decimal,
    /** Added on the order rather than asked by its BOM: it needs nothing. */
    extra: { type: 'boolean' },
    /** The pieces last reported for the line where the deployment counts it in pieces, else null. */
    pieces: { type: ['string', 'null'], pattern: '^\\d{1,9}$' },
  },
  required: ['productId', 'productName', 'need', 'consumed', 'returned', 'extra', 'pieces'],
}
const orderDetail = {
  type: 'object',
  properties: {
    ...orderSummary.properties,
    components: { type: 'array', items: orderComponent },
    workOrders: { type: 'array', items: { type: 'object' } },
    qualityChecks: { type: 'array', items: { type: 'object' } },
    cost: { type: ['object', 'null'] },
  },
}
const workSummary = {
  type: 'object',
  properties: {
    id,
    name: { type: 'string' },
    state: { type: 'string', enum: WORK_STATES },
    sequence: { type: 'integer' },
    orderId: id,
    orderName: { type: 'string' },
    workCenterId: id,
    workCenterName: { type: ['string', 'null'] },
    operatorId: { type: ['string', 'null'] },
    operatorName: { type: ['string', 'null'] },
    expectedMinutes: { type: 'integer' },
    actualMinutes: { type: 'integer' },
    version,
  },
}
const workDetail = {
  type: 'object',
  properties: {
    ...workSummary.properties,
    last: { type: 'boolean' },
    operators: { type: 'array', items: { type: 'object' } },
    runs: { type: 'array', items: { type: 'object' } },
  },
}

const text = (value: unknown): string | null => (value == null || value === '' ? null : String(value))
const sourceOf = (row: Row) =>
  (ORDER_SOURCES as readonly string[]).includes(String(row.orderSource)) ? String(row.orderSource) : 'manual'

/** The UTC day a deadline falls in, against today's: the fixed windows the mobile contract uses. */
export const dueWindow = (deadline: unknown, now: Date): (typeof DUE_WINDOWS)[number] | 'later' => {
  if (!deadline) return 'none'
  const day = (value: Date) => Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate())
  const due = day(new Date(String(deadline)))
  const today = day(now)
  if (due < today) return 'overdue'
  if (due === today) return 'today'
  return due < today + 7 * 86_400_000 ? 'week' : 'later'
}

const names = async (ctx: ServeContext, url: URL, req: Req, ids: unknown[]) => {
  const wanted = [...new Set(ids.map(String).filter(Boolean))]
  if (!wanted.length || !(await ctx.allows('product.listVariants', url, req)))
    return new Map<string, string>()
  const variants = (await ctx.call('product.listVariants', { ids: wanted }, url, req)) as Row[]
  return new Map(
    variants.map((row) => [String(row.id), String(row.displayName ?? row.name ?? row.defaultCode ?? row.id)]),
  )
}

const summary = (row: Row, products: Map<string, string>) => ({
  id: String(row.id),
  name: String(row.name),
  state: String(row.state),
  productId: String(row.productId),
  productName: products.get(String(row.productId)) ?? String(row.productId),
  quantity: String(row.productQty),
  produced: String(row.quantityProduced ?? '0'),
  uomId: String(row.productUomId),
  source: sourceOf(row),
  deadline: text(row.deadline),
  scheduledStart: text(row.scheduledStart),
  priority: Number(row.priority ?? 0),
  material: text(row.material),
  version: Number(row.version),
})

const work = (row: Row) => ({
  id: String(row.id),
  name: String(row.name),
  state: String(row.state),
  sequence: Number(row.sequence),
  orderId: String(row.productionId),
  orderName: String(row.productionName ?? ''),
  workCenterId: String(row.workCenterId),
  workCenterName: text(row.workCenterName),
  operatorId: text(row.operatorId),
  operatorName: text(row.operatorName),
  expectedMinutes: Number(row.durationExpected ?? 0),
  actualMinutes: Number(row.durationActual ?? 0),
  version: Number(row.version),
})

/** A record's lines, whether the store gave them parsed or as text. */
const linesOf = (value: unknown): Row[] => {
  const lines = typeof value === 'string' ? (JSON.parse(value) as unknown) : value
  return Array.isArray(lines) ? (lines as Row[]) : []
}

const loadOrder = async (ctx: ServeContext, url: URL, req: Req, orderId: string) => {
  const row = (await ctx.call('manufacturing.getProduction', { id: orderId }, url, req)) as Row | null
  if (!row) return null
  const [consumption, checks, reports] = await Promise.all([
    ctx.call('manufacturing.getConsumption', { id: orderId }, url, req) as Promise<Row>,
    (await ctx.allows('manufacturing.listQualityChecks', url, req))
      ? (ctx.call('manufacturing.listQualityChecks', { productionId: orderId }, url, req) as Promise<Row[]>)
      : Promise.resolve([] as Row[]),
    (await ctx.allows('manufacturing.listConsumptionReports', url, req))
      ? (ctx.call('manufacturing.listConsumptionReports', { productionId: orderId }, url, req) as Promise<
          Row[]
        >)
      : Promise.resolve([] as Row[]),
  ])
  // Reports come latest first, and pieces are what the line used so far: the first one found is current.
  const pieces = new Map<string, string>()
  for (const report of reports ?? [])
    for (const line of linesOf(report.lines))
      if (line?.pieces != null && line.pieces !== '' && !pieces.has(String(line.productId)))
        pieces.set(String(line.productId), String(line.pieces))
  const parts = (consumption.components as Row[]) ?? []
  const products = await names(ctx, url, req, [row.productId, ...parts.map((part) => part.productId)])
  // Prices are the foreman's: a worker's phone never carries them.
  const cost = (await ctx.allows('manufacturing.getProductionCost', url, req))
    ? ((await ctx.call('manufacturing.getProductionCost', { id: orderId }, url, req)) as Row | null)
    : null
  return {
    schemaVersion: 1,
    ...summary(row, products),
    components: parts.map((part) => ({
      productId: String(part.productId),
      productName: products.get(String(part.productId)) ?? String(part.productId),
      need: String(part.need ?? '0'),
      consumed: String(part.consumed ?? '0'),
      returned: String(part.returned ?? '0'),
      extra: part.extra === true,
      pieces: pieces.get(String(part.productId)) ?? null,
    })),
    workOrders: ((row.workOrders as Row[]) ?? []).map((entry) =>
      work({ ...entry, productionName: row.name }),
    ),
    qualityChecks: checks.map((check) => ({
      id: String(check.id),
      lotId: String(check.lotId),
      lotName: text(check.lotName),
      state: String(check.state),
      criteria: ((check.criteria as Row[]) ?? []).map((criterion) => ({
        id: String(criterion.id),
        name: String(criterion.name ?? criterion.id),
        kind: String(criterion.kind ?? 'range'),
        min: text(criterion.min),
        max: text(criterion.max),
        unit: text(criterion.unit),
        required: criterion.required !== false,
      })),
    })),
    cost: cost
      ? {
          currency: String(cost.currency),
          provisional: String(cost.provisional),
          issued: String(cost.issued),
          actual: text(cost.actual),
        }
      : null,
  }
}

const loadWork = async (ctx: ServeContext, url: URL, req: Req, workId: string) => {
  const row = (await ctx.call('manufacturing.getWorkOrder', { id: workId }, url, req)) as Row | null
  if (!row) return null
  return {
    schemaVersion: 1,
    ...work(row),
    last: row.last === true,
    operators: ((row.operators as Row[]) ?? []).map((operator) => ({
      id: String(operator.id),
      name: String(operator.name),
      level: operator.level == null ? null : Number(operator.level),
    })),
    runs: ((row.runs as Row[]) ?? []).map((run) => ({
      id: String(run.id),
      operatorId: text(run.operatorId),
      operatorName: text(run.operatorName),
      startedAt: text(run.startedAt),
      endedAt: text(run.endedAt),
      minutes: run.minutes == null ? null : Number(run.minutes),
    })),
  }
}

const notFound = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 404,
  error: channelError(ctx, url, req, 'manufacturing_staff_channel.notFound', {
    messageKey: 'manufacturing_staff_channel.error.notFound',
  }),
})
const versionConflict = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 409,
  error: channelError(ctx, url, req, 'manufacturing_staff_channel.versionConflict', {
    messageKey: 'manufacturing_staff_channel.error.versionConflict',
    retryable: false,
  }),
})
/**
 * Manufacturing's refusal, as the phone shows it beside the field: the `manufacturing.error.*` code
 * and its message, with the product or line it names. A stale version is a 409 to reload on.
 */
const domainFailure = (ctx: ServeContext, url: URL, req: Req, result: Row) => {
  const errors = Array.isArray(result.errors) ? (result.errors as Row[]) : []
  if (errors.some((entry) => String(entry.field) === 'version')) return versionConflict(ctx, url, req)
  const locale = ctx.translate(ctx.localeOf(url, req))
  const fieldErrors: Record<string, { code: string; messageKey: string; params: Record<string, unknown> }> =
    {}
  for (const entry of errors) {
    const field = String(entry.field ?? 'request')
    if (fieldErrors[field]) continue
    const params = (entry.params as Record<string, unknown>) ?? {}
    fieldErrors[field] = { code: String(entry.code), messageKey: String(entry.code), params }
  }
  const first = errors[0]
  return {
    status: 422,
    error: channelError(ctx, url, req, 'manufacturing_staff_channel.invalid', {
      messageKey: 'manufacturing_staff_channel.error.invalid',
      fieldErrors,
      details: first
        ? { message: locale(String(first.code), (first.params as Record<string, unknown>) ?? {}) }
        : {},
    }),
  }
}
const callOptions = (identity: Identity, fn: string, key: string) => ({
  idempotencyKey: key,
  idempotencyNamespace: `staff:${String(identity.companyId)}:${identity.userId}:${fn}`,
})
/** `If-Match`, when sent, must name the same version as the body. */
const matches = (req: Req, expected: unknown): boolean => {
  const header = String(req.headers['if-match'] ?? '')
    .trim()
    .replace(/^W\//, '')
    .replace(/^"|"$/g, '')
  return !header || header === String(expected)
}

type Command = {
  path: string
  operationId: string
  summary: string
  fn: string
  capability: { key: string; action: string }
  kind: 'order' | 'work'
  request: Row
  /** The domain input from the route's id, the body and the verified actor. */
  input: (id: string, body: Row, identity: Identity) => Row
  /** Rules on the body the request schema cannot state, as domain errors; none means it may go on. */
  check?: (body: Row) => Row[]
}

const command = (spec: Command) =>
  defineChannelRoute({
    profile: 'staff',
    method: 'POST',
    path: spec.path,
    operationId: spec.operationId,
    summary: spec.summary,
    auth: 'required',
    capability: spec.capability,
    request: { params: idParams, body: spec.request },
    responses: mutationResponses(spec.kind === 'order' ? orderDetail : workDetail),
    idempotent: true,
    rateLimit: { action: spec.operationId, limit: 120, windowMs: 60_000 },
    handler: async (ctx, url, req, params, request) => {
      const key = idempotencyKey(ctx, url, req)
      if (typeof key !== 'string') return key
      const input = request.body as Row
      if (!matches(req, input.expectedVersion)) return versionConflict(ctx, url, req)
      const refused = spec.check?.(input) ?? []
      if (refused.length) return domainFailure(ctx, url, req, { errors: refused })
      const identity = request.identity! as Identity
      const result = (await ctx.call(
        spec.fn,
        { ...spec.input(params.id, input, identity), version: input.expectedVersion },
        url,
        req,
        callOptions(identity, spec.fn, key),
      )) as Row | null
      if (result?.ok !== true) {
        const errors = (result?.errors as Row[]) ?? []
        if (errors.some((entry) => String(entry.field) === 'id' && String(entry.code).endsWith('.missing')))
          return notFound(ctx, url, req)
        return domainFailure(ctx, url, req, result ?? {})
      }
      const after =
        spec.kind === 'order'
          ? await loadOrder(ctx, url, req, params.id)
          : await loadWork(ctx, url, req, params.id)
      if (!after) return notFound(ctx, url, req)
      return { data: after, headers: { etag: `"${after.version}"` } }
    },
  })

const orderCommand = (
  spec: Omit<Command, 'kind' | 'capability' | 'path' | 'operationId'> & { name: string; action: string },
) =>
  command({
    ...spec,
    kind: 'order',
    path: `shop-floor/orders/{id}/${spec.name}`,
    operationId: `staff.shopFloor.orders.${spec.name}`,
    capability: { key: 'manufacturing.orders', action: spec.action },
  })
const workCommand = (
  spec: Omit<Command, 'kind' | 'capability' | 'path' | 'operationId' | 'request'> & {
    name: string
    action: string
    request?: Row
  },
) =>
  command({
    ...spec,
    kind: 'work',
    request: spec.request ?? body({}),
    path: `shop-floor/work-orders/{id}/${spec.name}`,
    operationId: `staff.shopFloor.workOrders.${spec.name}`,
    capability: { key: 'manufacturing.work', action: spec.action },
  })

const listQuery = {
  type: 'object',
  additionalProperties: false,
  properties: {
    state: { type: 'string', enum: ORDER_STATES },
    source: { type: 'string', enum: ORDER_SOURCES },
    due: { type: 'string', enum: DUE_WINDOWS },
    limit: { type: 'string', pattern: '^(?:[1-9]|[1-9]\\d|100)$' },
    cursor: { type: 'string', pattern: '^\\d{1,6}$' },
  },
}
const workQuery = {
  type: 'object',
  additionalProperties: false,
  properties: {
    state: { type: 'string', enum: WORK_STATES },
    workCenterId: id,
    mine: { type: 'string', enum: ['true', 'false'] },
  },
}
/** The query the facade validated, without the empty values it counts as absent. */
const queryOf = (url: URL): Row =>
  Object.fromEntries([...url.searchParams].filter(([, value]) => value !== ''))
const page = (rows: unknown[], query: Row) => {
  const limit = Number(query.limit ?? 50)
  const offset = Number(query.cursor ?? 0)
  const items = rows.slice(offset, offset + limit)
  return {
    items,
    nextCursor: offset + limit < rows.length ? String(offset + limit) : null,
    total: rows.length,
  }
}

export const channelRoutes = routesOf(
  defineChannelRoute({
    profile: 'staff',
    method: 'GET',
    path: 'shop-floor/orders',
    operationId: 'staff.shopFloor.orders.list',
    summary: 'List manufacturing orders in floor order, filtered by state, source and due window.',
    auth: 'required',
    capability: { key: 'manufacturing.orders', action: 'read' },
    request: { query: listQuery },
    responses: {
      '200': envelope({
        type: 'object',
        properties: {
          items: { type: 'array', items: orderSummary },
          nextCursor: { type: ['string', 'null'] },
          total: { type: 'integer' },
        },
      }),
    },
    handler: async (ctx, url, req, _params, _request) => {
      const query = queryOf(url)
      const now = new Date()
      const rows = ((await ctx.call('manufacturing.productionQueue', {}, url, req)) as Row[]).filter(
        (row) =>
          (!query.state || row.state === query.state) &&
          (!query.source || sourceOf(row) === query.source) &&
          (!query.due || dueWindow(row.deadline, now) === query.due),
      )
      const listed = page(rows, query)
      const products = await names(
        ctx,
        url,
        req,
        (listed.items as Row[]).map((row) => row.productId),
      )
      return { data: { ...listed, items: (listed.items as Row[]).map((row) => summary(row, products)) } }
    },
  }),
  defineChannelRoute({
    profile: 'staff',
    method: 'GET',
    path: 'shop-floor/orders/{id}',
    operationId: 'staff.shopFloor.orders.get',
    summary:
      'Read one manufacturing order: components used and returned, operations, lot checks and, for the foreman, cost.',
    auth: 'required',
    capability: { key: 'manufacturing.orders', action: 'read' },
    request: { params: idParams },
    responses: { '200': envelope(orderDetail), '404': envelope({ type: 'null' }) },
    handler: async (ctx, url, req, params) => {
      const data = await loadOrder(ctx, url, req, params.id)
      if (!data) return notFound(ctx, url, req)
      return { data, headers: { etag: `"${data.version}"` } }
    },
  }),
  orderCommand({
    name: 'consume',
    action: 'consume',
    summary:
      'Record the totals of components used so far, each as a quantity or, for a component counted in pieces, as the pieces used so far; confirming overuse when the recipe warns.',
    fn: 'manufacturing.consumeProduction',
    request: body(
      {
        components: {
          ...components,
          items: {
            ...components.items,
            properties: { productId: id, consumed: decimal, pieces: wholeCount },
            required: ['productId'],
          },
        },
        confirmOveruse: { type: 'boolean' },
      },
      ['components'],
    ),
    // Pieces are converted to the total on the server, in the same record, and leave the line's
    // planned need as it was (T-18): the app no longer resizes demand before it reports use.
    // The channel's validator does not read `pattern`, so the whole count is checked here too.
    check: (input) => {
      const lines = input.components as Row[]
      if (lines.some((line) => (line.consumed == null) === (line.pieces == null)))
        return [{ field: 'components', code: 'manufacturing_staff_channel.error.consumedOrPieces' }]
      if (lines.some((line) => line.pieces != null && !/^\d{1,9}$/.test(String(line.pieces))))
        return [{ field: 'components', code: 'manufacturing_staff_channel.error.wholePieces' }]
      return []
    },
    input: (orderId, input) => ({
      id: orderId,
      components: input.components,
      confirmOveruse: input.confirmOveruse === true,
    }),
  }),
  orderCommand({
    name: 'return',
    action: 'consume',
    summary: 'Give back components the floor did not use.',
    fn: 'manufacturing.returnComponents',
    request: body({ components }, ['components']),
    input: (orderId, input) => ({ id: orderId, components: input.components }),
  }),
  orderCommand({
    name: 'outputs',
    action: 'output',
    summary: 'Record finished goods made, into a lot when the product is tracked.',
    fn: 'manufacturing.recordOutput',
    request: body({ quantity: decimal, lotName: { type: 'string', maxLength: 80 }, weight: decimal }, [
      'quantity',
    ]),
    input: (orderId, input) => ({
      id: orderId,
      quantity: input.quantity,
      ...(input.lotName ? { lotName: input.lotName } : {}),
      ...(input.weight ? { weight: input.weight } : {}),
    }),
  }),
  orderCommand({
    name: 'scrap',
    action: 'output',
    summary: 'Scrap a component or finished goods that spoiled, with the reason.',
    fn: 'manufacturing.scrapProduction',
    request: body(
      { productId: id, quantity: decimal, reason: { type: 'string', minLength: 1, maxLength: 500 } },
      ['productId', 'quantity', 'reason'],
    ),
    input: (orderId, input) => ({
      id: orderId,
      productId: input.productId,
      quantity: input.quantity,
      reason: input.reason,
    }),
  }),
  orderCommand({
    name: 'complete',
    action: 'complete',
    summary:
      'Close the order: what nobody recorded is taken by the recipe; the rest is a backorder or closed short.',
    fn: 'manufacturing.completeProduction',
    request: body({ rest: { type: 'string', enum: ['backorder', 'close'] } }),
    input: (orderId, input) => ({ id: orderId, ...(input.rest ? { rest: input.rest } : {}) }),
  }),
  orderCommand({
    name: 'quality',
    action: 'check',
    summary: "Record one lot's check against its criteria; a passing lot leaves quarantine.",
    fn: 'manufacturing.checkQuality',
    request: body(
      {
        checkId: id,
        results: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            additionalProperties: false,
            properties: { criterionId: id, value: { type: 'string', maxLength: 200 } },
            required: ['criterionId', 'value'],
          },
        },
        note: { type: 'string', maxLength: 500 },
      },
      ['checkId', 'results'],
    ),
    input: (_orderId, input) => {
      // The default check reads pH and sensory as its own fields.
      const results = (input.results as Row[]) ?? []
      const named = (name: string) => results.find((entry) => entry.criterionId === name)?.value
      return {
        id: input.checkId,
        results,
        ...(named('ph') != null ? { ph: named('ph') } : {}),
        ...(named('sensory') != null ? { sensory: named('sensory') } : {}),
        ...(input.note ? { note: input.note } : {}),
      }
    },
  }),
  defineChannelRoute({
    profile: 'staff',
    method: 'GET',
    path: 'shop-floor/work-orders',
    operationId: 'staff.shopFloor.workOrders.list',
    summary: "List operations in floor order, by work centre, state, or the caller's own.",
    auth: 'required',
    capability: { key: 'manufacturing.work', action: 'read' },
    request: { query: workQuery },
    responses: {
      '200': envelope({ type: 'object', properties: { items: { type: 'array', items: workSummary } } }),
    },
    handler: async (ctx, url, req, _params, request) => {
      const query = queryOf(url)
      const rows = (await ctx.call(
        'manufacturing.listWorkOrders',
        {
          ...(query.state ? { state: query.state } : {}),
          ...(query.workCenterId ? { workCenterId: query.workCenterId } : {}),
          ...(query.mine === 'true' ? { operatorId: request.identity!.userId } : {}),
        },
        url,
        req,
      )) as Row[]
      return { data: { items: rows.map(work) } }
    },
  }),
  defineChannelRoute({
    profile: 'staff',
    method: 'GET',
    path: 'shop-floor/work-orders/{id}',
    operationId: 'staff.shopFloor.workOrders.get',
    summary: 'Read one operation with its runs and who is skilled enough to take it.',
    auth: 'required',
    capability: { key: 'manufacturing.work', action: 'read' },
    request: { params: idParams },
    responses: { '200': envelope(workDetail), '404': envelope({ type: 'null' }) },
    handler: async (ctx, url, req, params) => {
      const data = await loadWork(ctx, url, req, params.id)
      if (!data) return notFound(ctx, url, req)
      return { data, headers: { etag: `"${data.version}"` } }
    },
  }),
  workCommand({
    name: 'start',
    action: 'run',
    summary: 'Start or resume an operation; its run opens for the caller.',
    fn: 'manufacturing.startWorkOrder',
    input: (workId) => ({ id: workId }),
  }),
  workCommand({
    name: 'pause',
    action: 'run',
    summary: 'Pause an operation; its run closes with the minutes given or the clock.',
    fn: 'manufacturing.pauseWorkOrder',
    request: body({ minutes: decimal }),
    input: (workId, input) => ({ id: workId, ...(input.minutes ? { minutes: input.minutes } : {}) }),
  }),
  workCommand({
    name: 'take',
    action: 'run',
    summary: 'Take an operation over from whoever had it (switch operator).',
    fn: 'manufacturing.takeWorkOrder',
    request: body({ minutes: decimal }),
    input: (workId, input) => ({ id: workId, ...(input.minutes ? { minutes: input.minutes } : {}) }),
  }),
  workCommand({
    name: 'finish',
    action: 'run',
    summary: 'Finish an operation with its actual minutes, note and loss.',
    fn: 'manufacturing.finishWorkOrder',
    request: body({
      actualMinutes: decimal,
      note: { type: 'string', maxLength: 1000 },
      loss: decimal,
    }),
    input: (workId, input) => ({
      id: workId,
      ...(input.actualMinutes ? { actualMinutes: input.actualMinutes } : {}),
      ...(input.note ? { note: input.note } : {}),
      ...(input.loss ? { loss: input.loss } : {}),
    }),
  }),
  workCommand({
    name: 'assign',
    action: 'assign',
    summary: 'Give an operation to someone skilled enough, or take it back (no operator).',
    fn: 'manufacturing.assignWorkOrder',
    request: body({ operatorId: { type: ['string', 'null'], maxLength: 200 }, minutes: decimal }),
    input: (workId, input) => ({
      id: workId,
      operatorId: input.operatorId ?? null,
      ...(input.minutes ? { minutes: input.minutes } : {}),
    }),
  }),
)
