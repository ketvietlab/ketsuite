import type { Route, ServeContext, Translator } from '@ketvietlab/ketjs'
import type { RowListSearchOptions } from '../../../backend/row-list-read.ts'
import { saleSearchFunctions } from '../search/bar-functions.ts'
import { orderFilterChoices } from '../search/choices.ts'

/** What the orders bar is called and calls, with the salespeople, teams, customers and products it names. */
export const orderBarOptions = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  _: Translator,
): Promise<RowListSearchOptions> => {
  const fieldChoices = await orderFilterChoices(ctx, url, req, _, false)
  return {
    name: 'sale-order-filter',
    bodyId: 'sale-order-list',
    functions: saleSearchFunctions,
    labels: { searchPlaceholder: _('sale_backend.orders.title') },
    ...(fieldChoices ? { fieldChoices } : {}),
  }
}
