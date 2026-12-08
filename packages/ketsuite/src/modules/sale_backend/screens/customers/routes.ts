import { randomUUID } from 'node:crypto'
import { text } from '@ketvietlab/ketjs'
import type { Route, ServeContext } from '@ketvietlab/ketjs'
import { adminPage } from '../../../backend/screen.ts'
import { customerContext } from './context.ts'
import {
  CUSTOMER_CONTEXT_ROUTE,
  CUSTOMER_GET_FN,
  CUSTOMER_LIST_FN,
  CUSTOMER_READ_PATH,
  CUSTOMER_ROUTE,
  CUSTOMER_SAVE_FN,
  LIST_PATH,
  customerPath,
} from './paths.ts'
import { queryFromUrl, recordBack } from './query.ts'
import { customerRead } from './read.ts'
import { scoped } from './scope.ts'
import { listLabels, searchConfig } from './search.ts'
import { customerRecordScreen, customersScreen } from './shell.tsx'

export const customerRecord =
  (ctx: ServeContext): Route =>
  async (url, req, params) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(params.id === 'new' ? CUSTOMER_SAVE_FN : CUSTOMER_GET_FN, url, req)))
      return text('Forbidden', { status: 403 })
    return adminPage(ctx, url, req, {
      title: 'sale_backend.customers.title',
      active: LIST_PATH,
      body: (_, frame) =>
        customerRecordScreen(_, frame, {
          id: params.id!,
          title: _('sale_backend.customers.title'),
          loading: _('backend.relation.loading'),
          back: recordBack(url),
        }),
    })
  }

export const customerList =
  (ctx: ServeContext): Route =>
  async (url, req) => {
    if (req.method !== 'GET') return text('GET', { status: 405 })
    if (!(await ctx.allows(CUSTOMER_LIST_FN, url, req))) return text('Forbidden', { status: 403 })
    const save = await ctx.allows(CUSTOMER_SAVE_FN, url, req)
    return adminPage(ctx, url, req, {
      title: 'sale_backend.customers.title',
      active: LIST_PATH,
      body: (_, frame) =>
        customersScreen(_, frame, {
          createHref: save ? scoped(url, customerPath('new')) : null,
          props: {
            key: randomUUID(),
            source: scoped(url, CUSTOMER_READ_PATH),
            query: queryFromUrl(url),
            search: searchConfig(url, _),
            labels: listLabels(_),
          },
        }),
    })
  }

export const customerRoutes = {
  [LIST_PATH]: customerList,
  [CUSTOMER_READ_PATH]: customerRead,
  [CUSTOMER_ROUTE]: customerRecord,
  [CUSTOMER_CONTEXT_ROUTE]: customerContext,
}
