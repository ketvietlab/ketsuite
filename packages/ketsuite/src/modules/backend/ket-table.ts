import type { Route, ServeContext } from '@faifoapp/ketjs'
import type { JSXChild } from '@faifoapp/ketjs-view'
import type { FaifoTableConfig } from 'faifo-design'

export type {
  FaifoTableCellFormat,
  FaifoTableColumn,
  FaifoTableConfig,
  FaifoTableGroup,
  FaifoTableManager,
  FaifoTableSelection,
} from 'faifo-design'

type Req = Parameters<Route>[1]

export const tableGrid = (
  ctx: ServeContext,
  url: URL,
  req: Req,
  id: string,
  config: FaifoTableConfig,
): Promise<JSXChild> => ctx.joint(url, req, 'backend:table.grid', { id, config })
