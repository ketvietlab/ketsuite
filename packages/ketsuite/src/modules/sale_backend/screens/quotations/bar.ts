import type { Route, ServeContext, Translator } from '@ketvietlab/ketjs'
import type { RowListSearchOptions } from '../../../backend/row-list-read.ts'
import { saleSearchFunctions } from '../search/bar-functions.ts'
import { orderFilterChoices } from '../search/choices.ts'

/** What the quotations bar is called and calls, with the salespeople, teams and customers it names. */
export const quotationBarOptions = async (
  ctx: ServeContext,
  url: URL,
  req: Parameters<Route>[1],
  _: Translator,
): Promise<RowListSearchOptions> => {
  const fieldChoices = await orderFilterChoices(ctx, url, req, _, true)
  return {
    name: 'sale-quotation-filter',
    bodyId: 'sale-quotation-list',
    functions: saleSearchFunctions,
    labels: { searchPlaceholder: _('sale_backend.quotations.title') },
    ...(fieldChoices ? { fieldChoices } : {}),
  }
}
