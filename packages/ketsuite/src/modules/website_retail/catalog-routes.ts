// The retail storefront's catalogue on the Channel API.
//
// Read-only and open to guests: each route resolves the site the caller is on
// (their own when signed in, the one this host or realm serves otherwise), asks
// the catalogue for it, and shapes the answer. Nothing here takes a price, and no
// site's rows answer for another.

import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { channelError, defineChannelRoute, routesOf } from '../channel_api/core.ts'
import type { ChannelIdentity } from '../channel_api/core.ts'
import { channelRealmContext } from '../channel_api/customer.ts'

type Req = Parameters<Route>[1]
type Issue = { field?: string; code?: string; messageKey?: string }

const envelope = { type: 'object', properties: { data: {}, error: {}, meta: { type: 'object' } } }
const string = { type: 'string' }
const slugParams = { params: { type: 'object', properties: { slug: string }, required: ['slug'] } }
const capability = { key: 'website_retail.catalog', action: 'read' }

const NOT_FOUND = new Set(['invalidSite', 'productUnavailable', 'categoryUnavailable', 'tagUnavailable'])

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
const list = (value: string | null): string[] =>
  (value ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)

const siteOf = async (ctx: ServeContext, url: URL, req: Req, identity: ChannelIdentity | null) => {
  if (identity?.siteId) return identity.siteId
  return (await channelRealmContext(ctx, url, req))?.siteId ?? null
}

const noSite = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 404,
  error: channelError(ctx, url, req, 'website_retail.invalidSite', {
    messageKey: 'website_retail.error.invalidSite',
  }),
})

const failed = (ctx: ServeContext, url: URL, req: Req, result: unknown) => {
  const issues = ((result as { errors?: Issue[] })?.errors ?? []) as Issue[]
  const first = issues[0] ?? {}
  const code = first.code ?? 'invalidRequest'
  return {
    status: NOT_FOUND.has(code) ? 404 : 400,
    error: channelError(ctx, url, req, `website_retail.${code}`, {
      messageKey: first.messageKey ?? 'channel_api.error.internal',
      fieldErrors: Object.fromEntries(
        issues
          .filter((issue) => issue.field)
          .map((issue) => [
            String(issue.field),
            { code: `website_retail.${issue.code ?? code}`, messageKey: issue.messageKey ?? '', params: {} },
          ]),
      ),
    }),
  }
}

type Result = { ok?: boolean; [key: string]: unknown }

// A numbered page asks by `offset`; a "more" button follows `cursor`. One request says one of them.
const productsQuery = {
  type: 'object',
  properties: {
    category: string,
    tags: string,
    q: string,
    sort: string,
    minPrice: string,
    maxPrice: string,
    featured: string,
    limit: string,
    cursor: string,
    offset: { type: 'integer', minimum: 0 },
  },
}

const offsetWithCursor = (ctx: ServeContext, url: URL, req: Req) => ({
  status: 422,
  error: channelError(ctx, url, req, 'channel_api.invalidRequest', {
    messageKey: 'channel_api.error.invalidRequest',
    fieldErrors: {
      offset: {
        code: 'website_retail.offsetWithCursor',
        messageKey: 'website_retail.error.offsetWithCursor',
        params: {},
      },
    },
  }),
})

/** One read: resolve the site, call the catalogue, answer with one field of its result. */
const read =
  (
    fn: string,
    field: string,
    input: (url: URL, params: Record<string, string>) => Record<string, unknown> = () => ({}),
  ) =>
  async (
    ctx: ServeContext,
    url: URL,
    req: Req,
    params: Record<string, string>,
    request: { identity: ChannelIdentity | null },
  ) => {
    const siteId = await siteOf(ctx, url, req, request.identity)
    if (!siteId) return noSite(ctx, url, req)
    const result = (await ctx.callUnchecked(fn, { siteId, ...input(url, params) }, url, req)) as Result
    return result.ok ? { data: result[field] } : failed(ctx, url, req, result)
  }

export const catalogRoutes = routesOf(
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'retail/catalog/site',
    operationId: 'customer.retail.catalog.site',
    summary: 'The store behind this site: name, contact lines, the phone to ring now, and links.',
    auth: 'optional-customer',
    capability,
    responses: { '200': envelope },
    handler: read('website_retail.catalogSite', 'site'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'retail/catalog/categories',
    operationId: 'customer.retail.catalog.categories.list',
    summary: 'The site’s aisles as a tree.',
    auth: 'optional-customer',
    capability,
    responses: { '200': envelope },
    handler: read('website_retail.catalogCategories', 'items'),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'retail/catalog/categories/{slug}',
    operationId: 'customer.retail.catalog.categories.get',
    summary: 'One aisle by slug, with its trail, children and the tags its products carry.',
    auth: 'optional-customer',
    capability,
    request: slugParams,
    responses: { '200': envelope },
    handler: read('website_retail.catalogCategory', 'category', (_url, params) => ({ slug: params.slug })),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'retail/catalog/tags',
    operationId: 'customer.retail.catalog.tags.list',
    summary: 'The tags the site shows; `shop=true` keeps those offered as shop-page filters.',
    auth: 'optional-customer',
    capability,
    responses: { '200': envelope },
    handler: read('website_retail.catalogTags', 'items', (url) => ({
      shop: url.searchParams.get('shop') === 'true',
    })),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'retail/catalog/tags/{slug}',
    operationId: 'customer.retail.catalog.tags.get',
    auth: 'optional-customer',
    capability,
    request: slugParams,
    responses: { '200': envelope },
    handler: read('website_retail.catalogTag', 'tag', (_url, params) => ({ slug: params.slug })),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'retail/catalog/products',
    operationId: 'customer.retail.catalog.products.list',
    summary:
      'Products of the site, filtered by `category`, `tags` (comma list, all must match), `q`, `featured`, `minPrice`/`maxPrice`, ordered by `sort` and paged by `limit` with either `cursor` or the `offset` of a numbered page; `meta.total` counts every match.',
    auth: 'optional-customer',
    capability,
    request: { query: productsQuery },
    responses: { '200': envelope },
    handler: async (ctx, url, req, _params, request) => {
      const siteId = await siteOf(ctx, url, req, request.identity)
      if (!siteId) return noSite(ctx, url, req)
      const query = url.searchParams
      if (query.get('offset') && query.get('cursor')) return offsetWithCursor(ctx, url, req)
      const limit = positive(query.get('limit'), 24, 100)
      const offset = query.get('offset') ? Number(query.get('offset')) : offsetOf(query.get('cursor'))
      const result = (await ctx.callUnchecked(
        'website_retail.catalogProducts',
        {
          siteId,
          category: query.get('category') || null,
          tags: list(query.get('tags')),
          q: (query.get('q') ?? '').slice(0, 120) || null,
          sort: query.get('sort') || null,
          minPrice: query.get('minPrice') || null,
          maxPrice: query.get('maxPrice') || null,
          featured: query.get('featured') === 'true' ? true : null,
          limit,
          offset,
        },
        url,
        req,
      )) as Result
      if (!result.ok) return failed(ctx, url, req, result)
      return {
        data: { items: result.items, total: result.total },
        nextCursor: result.hasMore ? cursorOf(offset + limit) : null,
        meta: { total: result.total },
      }
    },
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'retail/catalog/products/{slug}',
    operationId: 'customer.retail.catalog.products.get',
    summary:
      'One product by slug: variants with list and site price, images, unit and the code the site prints.',
    auth: 'optional-customer',
    capability,
    request: slugParams,
    responses: { '200': envelope },
    handler: read('website_retail.catalogProduct', 'product', (_url, params) => ({ slug: params.slug })),
  }),
  defineChannelRoute({
    profile: 'customer',
    method: 'GET',
    path: 'retail/catalog/slugs',
    operationId: 'customer.retail.catalog.slugs',
    summary: 'Every product, category and tag slug the site serves, in pages of up to 5,000, for a sitemap.',
    auth: 'optional-customer',
    capability,
    responses: { '200': envelope },
    handler: async (ctx, url, req, _params, request) => {
      const siteId = await siteOf(ctx, url, req, request.identity)
      if (!siteId) return noSite(ctx, url, req)
      const limit = positive(url.searchParams.get('limit'), 1000, 5000)
      const offset = offsetOf(url.searchParams.get('cursor'))
      const result = (await ctx.callUnchecked(
        'website_retail.catalogSlugs',
        { siteId, limit, offset },
        url,
        req,
      )) as Result
      if (!result.ok) return failed(ctx, url, req, result)
      return {
        data: { items: result.items, total: result.total },
        nextCursor: result.hasMore ? cursorOf(offset + limit) : null,
      }
    },
  }),
)
