// Priced, stock-aware sellable-product catalogue for staff chat clients.
//
// `sales/products` stays the price-free directory the order-line picker reads: its
// schemas are closed (`additionalProperties: false`) and it asks for no stock,
// company or media grant. Adding price, availability and images there would both
// change a closed response and make a role that reads the directory today fail on
// the new grants. A separate operation leaves every existing client and role as it
// was, and a chat client that offers products asks for what it needs.

import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { channelError, defineChannelRoute, routesOf } from '../channel_api/core.ts'
import { defaultWarehouseId } from '../stock/default-warehouse.ts'
import { serveAttachment } from '../storage/routes.ts'
import type { Attachment } from '../storage/routes.ts'

type Req = Parameters<Route>[1]
type Row = Record<string, unknown>

const string = { type: 'string' }
const nullableString = { type: ['string', 'null'] }
const decimal = { type: 'string', pattern: '^-?(?:0|[1-9]\\d*)(?:\\.\\d+)?$' }
const thumbnailDescription =
  'Relative to the Staff API base `/api/staff/v1/`: the `staff.sales.catalog.image` operation at its thumbnail size. Null when the product has no image or the caller may not read product images.'
const uom = {
  type: 'object',
  additionalProperties: false,
  properties: { id: string, name: string },
  required: ['id', 'name'],
}
const money = {
  type: 'object',
  additionalProperties: false,
  properties: { currency: string, amount: decimal },
  required: ['currency', 'amount'],
}
const item = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: string,
    name: string,
    kind: { type: 'string', enum: ['stockable', 'consumable', 'service'] },
    sku: nullableString,
    category: nullableString,
    uom,
    salePrice: money,
    availableQuantity: { type: ['string', 'null'], pattern: decimal.pattern },
    thumbnailUrl: { ...nullableString, description: thumbnailDescription },
  },
  required: [
    'id',
    'name',
    'kind',
    'sku',
    'category',
    'uom',
    'salePrice',
    'availableQuantity',
    'thumbnailUrl',
  ],
}
const page = {
  type: 'object',
  additionalProperties: false,
  properties: {
    items: { type: 'array', items: item },
    warehouseId: nullableString,
    nextCursor: nullableString,
  },
  required: ['items', 'warehouseId', 'nextCursor'],
}
const detail = {
  type: 'object',
  additionalProperties: false,
  properties: { item, warehouseId: nullableString },
  required: ['item', 'warehouseId'],
}
const envelope = (data: unknown) => ({
  type: 'object',
  properties: { data, error: {}, meta: { type: 'object' } },
})

const positive = (value: string | null, fallback: number, maximum: number): number => {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? Math.min(number, maximum) : fallback
}
const offsetOf = (cursor: string | null): number => {
  if (!cursor) return 0
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { offset?: unknown }
    return Number.isInteger(parsed.offset) && Number(parsed.offset) >= 0 ? Number(parsed.offset) : 0
  } catch {
    return 0
  }
}
const cursorOf = (offset: number): string => Buffer.from(JSON.stringify({ offset })).toString('base64url')

/**
 * The product's image on this profile (`staff.sales.catalog.image`), at its thumbnail
 * rendition. Relative to the Staff API base `/api/staff/v1/`, so the caller opens it
 * with the same bearer and gateway it reads the catalogue with. It is handed only to
 * a viewer who may read product images, and the route checks that again.
 */
const thumbnailUrl = (productId: string): string =>
  `sales/catalog/${encodeURIComponent(productId)}/image?size=thumb`

type CatalogContext = {
  configs: Map<string, Row>
  units: Map<string, Row>
  categories: Map<string, Row>
  availability: Map<string, string>
  currency: string
  /** Primary image attachment by `product:<id>` or `template:<id>`; empty when images are not readable. */
  images: Map<string, string>
}

const mayReadImages = async (ctx: ServeContext, url: URL, req: Req): Promise<boolean> =>
  (await ctx.allows('product_media.listPrimaryMedia', url, req)) &&
  (await ctx.allows('product_media.getMediaAttachment', url, req))

const contextOf = async (
  ctx: ServeContext,
  rows: Row[],
  companyId: string,
  warehouseId: string | null,
  url: URL,
  req: Req,
): Promise<CatalogContext> => {
  const templates = rows.map((row) => row.template as Row)
  const templateIds = [...new Set(templates.map((template) => String(template.id)))]
  const uomIds = [...new Set(templates.flatMap((t) => (t.uomId == null ? [] : [String(t.uomId)])))]
  const categoryIds = [
    ...new Set(templates.flatMap((t) => (t.categoryId == null ? [] : [String(t.categoryId)]))),
  ]
  const configs = (await ctx.call('stock.listProductConfigs', { templateIds }, url, req)) as Row[]
  const stocked = new Set(
    configs.filter((row) => row.isStorable === true).map((row) => String(row.templateId)),
  )
  // Availability is asked only for what keeps stock; a service or consumable has none to report.
  const productIds = [
    ...new Set(
      rows.flatMap((row) => {
        const template = row.template as Row
        return template.type !== 'service' && stocked.has(String(template.id)) ? [String(row.id)] : []
      }),
    ),
  ]
  const [units, categories, availability, company, media] = (await Promise.all([
    ctx.call('uom.listUnits', { ids: uomIds }, url, req),
    ctx.call('product.listCategories', { ids: categoryIds }, url, req),
    productIds.length
      ? ctx.call(
          'stock.listProductAvailability',
          { productIds, ...(warehouseId ? { warehouseId } : {}) },
          url,
          req,
        )
      : [],
    ctx.call('company.getCompany', { id: companyId }, url, req),
    rows.length && (await mayReadImages(ctx, url, req))
      ? ctx.call(
          'product_media.listPrimaryMedia',
          { templateIds, productIds: rows.map((row) => String(row.id)) },
          url,
          req,
        )
      : [],
  ])) as [Row[], Row[], Row[], Row | null, Row[]]
  const images = new Map<string, string>()
  for (const row of media) {
    const key =
      row.productId != null ? `product:${String(row.productId)}` : `template:${String(row.templateId)}`
    if (!images.has(key)) images.set(key, String(row.attachmentId))
  }
  return {
    configs: new Map(configs.map((row) => [String(row.templateId), row])),
    units: new Map(units.map((row) => [String(row.id), row])),
    categories: new Map(categories.map((row) => [String(row.id), row])),
    availability: new Map(availability.map((row) => [String(row.productId), String(row.available)])),
    currency: String(company?.currency ?? ''),
    images,
  }
}

const productName = (row: Row): string => {
  const template = row.template as Row
  const variant = row.name == null ? '' : String(row.name).trim()
  return variant ? `${String(template.name)} · ${variant}` : String(template.name)
}
const productKind = (row: Row, context: CatalogContext): 'stockable' | 'consumable' | 'service' => {
  const template = row.template as Row
  if (template.type === 'service') return 'service'
  return context.configs.get(String(template.id))?.isStorable === true ? 'stockable' : 'consumable'
}
/** What the variant sells for before a customer's pricelist (P3/P28): its own price, else the product's. */
const salePriceOf = (row: Row): string => {
  const own = row.listPriceOverride
  if (own != null && String(own).trim() !== '') return String(own)
  return String((row.template as Row).listPrice ?? '0')
}
const project = (row: Row, context: CatalogContext) => {
  const template = row.template as Row
  const unit = context.units.get(String(template.uomId))
  if (!unit || !context.currency) return null
  const category = template.categoryId == null ? null : context.categories.get(String(template.categoryId))
  const kind = productKind(row, context)
  const attachment =
    context.images.get(`product:${String(row.id)}`) ?? context.images.get(`template:${String(template.id)}`)
  return {
    id: String(row.id),
    name: productName(row),
    kind,
    sku: row.defaultCode == null ? null : String(row.defaultCode),
    category: category == null ? null : String(category.path ?? category.name),
    uom: { id: String(unit.id), name: String(unit.name) },
    salePrice: { currency: context.currency, amount: salePriceOf(row) },
    availableQuantity: kind === 'stockable' ? (context.availability.get(String(row.id)) ?? '0') : null,
    thumbnailUrl: attachment == null ? null : thumbnailUrl(String(row.id)),
  }
}
const isSellable = (row: Row): boolean => {
  const template = row.template as Row | undefined
  return Boolean(
    row.active !== false &&
      template &&
      template.active !== false &&
      template.saleOk === true &&
      template.uomId != null,
  )
}

const notFound = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 404,
  error: channelError(ctx, url, req, 'sale_staff_channel.productNotFound', {
    messageKey: 'sale_staff_channel.error.productNotFound',
  }),
})
const unknownWarehouse = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 422,
  error: channelError(ctx, url, req, 'sale_staff_channel.invalidRequest', {
    messageKey: 'sale_staff_channel.error.invalidRequest',
    fieldErrors: {
      warehouseId: {
        code: 'sale_staff_channel.invalidField',
        messageKey: 'sale_staff_channel.error.invalidField',
        params: {},
      },
    },
  }),
})

/**
 * The warehouse availability is counted in: the one asked for, which must be the
 * caller's, or the one a new draft would start in (K15). Without either, the
 * company's whole internal stock is counted and `warehouseId` answers null.
 */
const warehouseOf = async (
  ctx: ServeContext,
  url: URL,
  req: Req,
): Promise<{ ok: true; warehouseId: string | null } | { ok: false }> => {
  const requested = url.searchParams.get('warehouseId')?.trim() || null
  const warehouses = (await ctx.call('stock.listWarehouses', {}, url, req)) as Row[]
  if (requested == null) return { ok: true, warehouseId: defaultWarehouseId(warehouses) }
  return warehouses.some((row) => String(row.id) === requested)
    ? { ok: true, warehouseId: requested }
    : { ok: false }
}

const warehouseQuery = { type: 'string', minLength: 1 }

export const catalogRoutes = routesOf(
  defineChannelRoute({
    profile: 'staff',
    method: 'GET',
    path: 'sales/catalog',
    operationId: 'staff.sales.catalog.list',
    summary:
      'List or search sellable products of the session company with sale price, available stock and thumbnail.',
    auth: 'required',
    capability: { key: 'sales.products', action: 'read' },
    request: {
      query: {
        type: 'object',
        properties: {
          query: { type: 'string', minLength: 2 },
          warehouseId: warehouseQuery,
          cursor: string,
          limit: { type: 'integer', minimum: 1, maximum: 50 },
        },
      },
    },
    responses: { '200': envelope(page), '422': envelope({ type: 'null' }) },
    handler: async (ctx, url, req, _params, request) => {
      const companyId = String(request.identity!.companyId)
      const warehouse = await warehouseOf(ctx, url, req)
      if (!warehouse.ok) return unknownWarehouse(ctx, url, req)
      const limit = positive(url.searchParams.get('limit'), 20, 50)
      const offset = offsetOf(url.searchParams.get('cursor'))
      // Search folds accents and matches name, SKU and barcode (product.listVariants). The
      // staff session holds one company, so the catalogue read is that company's alone.
      const rows = (await ctx.call(
        'product.listVariants',
        {
          search: url.searchParams.get('query') || undefined,
          active: true,
          saleOk: true,
          requireUom: true,
          limit: limit + 1,
          offset,
        },
        url,
        req,
      )) as Row[]
      const hasMore = rows.length > limit
      const pageRows = rows.slice(0, limit)
      const context = await contextOf(ctx, pageRows, companyId, warehouse.warehouseId, url, req)
      return {
        data: {
          items: pageRows.flatMap((row) => {
            const value = project(row, context)
            return value ? [value] : []
          }),
          warehouseId: warehouse.warehouseId,
          nextCursor: hasMore ? cursorOf(offset + limit) : null,
        },
      }
    },
  }),
  defineChannelRoute({
    profile: 'staff',
    method: 'GET',
    path: 'sales/catalog/{id}',
    operationId: 'staff.sales.catalog.get',
    summary:
      'Read one sellable product of the session company with sale price, available stock and thumbnail.',
    auth: 'required',
    capability: { key: 'sales.products', action: 'read' },
    request: {
      params: {
        type: 'object',
        additionalProperties: false,
        properties: { id: string },
        required: ['id'],
      },
      query: { type: 'object', properties: { warehouseId: warehouseQuery } },
    },
    responses: {
      '200': envelope(detail),
      '404': envelope({ type: 'null' }),
      '422': envelope({ type: 'null' }),
    },
    handler: async (ctx, url, req, params, request) => {
      const companyId = String(request.identity!.companyId)
      const warehouse = await warehouseOf(ctx, url, req)
      if (!warehouse.ok) return unknownWarehouse(ctx, url, req)
      const row = (await ctx.call('product.getVariantSummary', { id: params.id }, url, req)) as Row | null
      if (!row || !isSellable(row)) return notFound(ctx, url, req)
      const context = await contextOf(ctx, [row], companyId, warehouse.warehouseId, url, req)
      const value = project(row, context)
      return value ? { data: { item: value, warehouseId: warehouse.warehouseId } } : notFound(ctx, url, req)
    },
  }),
  defineChannelRoute({
    profile: 'staff',
    method: 'GET',
    path: 'sales/catalog/{id}/image',
    operationId: 'staff.sales.catalog.image',
    summary:
      'Read the primary image of one sellable product of the session company: the thumbnail rendition or the original.',
    auth: 'required',
    capability: { key: 'sales.products', action: 'read' },
    request: {
      params: {
        type: 'object',
        additionalProperties: false,
        properties: { id: string },
        required: ['id'],
      },
      query: { type: 'object', properties: { size: { type: 'string', enum: ['thumb', 'full'] } } },
    },
    responses: {
      '200': { type: 'string', format: 'binary', contentMediaType: 'image/*' },
      '404': envelope({ type: 'null' }),
    },
    handler: async (ctx, url, req, params) => {
      // The same product the catalogue offers, read in the session company, and an image
      // only for a caller who may read product images: the catalogue hands this URL to
      // no one else, and asking for it directly answers the same 404 as a missing product.
      const row = (await ctx.call('product.getVariantSummary', { id: params.id }, url, req)) as Row | null
      if (!row || !isSellable(row) || !(await mayReadImages(ctx, url, req))) return notFound(ctx, url, req)
      const template = row.template as Row
      const media = (await ctx.call(
        'product_media.listPrimaryMedia',
        { templateIds: [String(template.id)], productIds: [String(row.id)] },
        url,
        req,
      )) as Row[]
      const primary =
        media.find((image) => image.productId != null && String(image.productId) === String(row.id)) ??
        media.find((image) => image.productId == null)
      if (!primary) return notFound(ctx, url, req)
      const { attachment } = (await ctx.call(
        'product_media.getMediaAttachment',
        { attachmentId: primary.attachmentId },
        url,
        req,
      )) as { attachment: Attachment | null }
      if (!attachment || (attachment.kind !== 'url' && !attachment.storeKey)) return notFound(ctx, url, req)
      // `thumb` is the stored WebP rendition once the job made it, the original until then;
      // `full` (or no size) is the original. A linked image answers a redirect to its URL.
      return { file: await serveAttachment(ctx, url, req, attachment) }
    },
  }),
)
