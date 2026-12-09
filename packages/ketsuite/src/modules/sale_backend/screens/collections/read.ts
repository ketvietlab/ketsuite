// The workspace's one read: the queues and totals for one address, what the reader may do with them
// and the words the island needs.

import type { Route, Row, ServeContext } from '@ketvietlab/ketjs'
import { messagesOf } from '../period/read.ts'
import { collectionActions, type CollectionAction } from './forms.ts'
import { COLLECTION_MESSAGE_PREFIXES } from './paths.ts'
import type { CollectionLinks, CollectionsAnswer } from './types.ts'

type Req = Parameters<Route>[1]

const INHERITED = ['id', 'fundId', 'orderId', 'transactionId'] as const
const HIDDEN = ['orderId', 'company', 'branch'] as const

/** Which actions the reader may open, by the function each one calls. */
export async function actionPermissions(
  ctx: ServeContext,
  url: URL,
  req: Req,
): Promise<Record<CollectionAction, boolean>> {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(collectionActions).map(async ([key, spec]) => [
        key,
        await ctx.allows(spec.fn, url, req),
      ]),
    ),
  ) as Record<CollectionAction, boolean>
}

/** What the links of the address `page` carry. */
export function linksOf(page: URL, data: Row | null): CollectionLinks {
  const pick = (keys: readonly string[]) =>
    Object.fromEntries(
      keys.flatMap((key) => (page.searchParams.get(key) ? [[key, page.searchParams.get(key)!]] : [])),
    )
  const pageHref = (number: number) => {
    const target = new URL(page)
    target.searchParams.set('page', String(number))
    return `${target.pathname}${target.search}`
  }
  const current = Number(data?.page) || 1,
    pages = Number(data?.pages) || 1
  return {
    lang: page.searchParams.get('lang'),
    inherited: pick(INHERITED),
    hidden: pick(HIDDEN),
    filter: { fundId: page.searchParams.get('fundId') ?? '', state: page.searchParams.get('state') ?? '' },
    previous: current > 1 ? pageHref(current - 1) : null,
    next: current < pages ? pageHref(current + 1) : null,
  }
}

/** The workspace for the address `page`; the reader's company and permissions come from `url` and `req`. */
export async function collectionsAnswer(
  ctx: ServeContext,
  url: URL,
  req: Req,
  page: URL,
): Promise<CollectionsAnswer> {
  const lang = ctx.localeOf(url, req) === 'en' ? 'en' : 'vi'
  const query = page.searchParams
  const [data, permissions, attach, upload, messages] = await Promise.all([
    ctx.call(
      'sale.getCollectionWorkspace',
      {
        orderId: query.get('orderId') || undefined,
        fundId: query.get('fundId') || undefined,
        state: query.get('state') || undefined,
        page: Number(query.get('page')) || 1,
      },
      url,
      req,
    ) as Promise<Row>,
    actionPermissions(ctx, url, req),
    ctx.allows('sale.attachCollectionProof', url, req),
    ctx.allows('storage.createAttachment', url, req),
    messagesOf(ctx, req, lang, COLLECTION_MESSAGE_PREFIXES),
  ])
  return { lang, messages, data, permissions, canProof: attach && upload, links: linksOf(page, data) }
}
