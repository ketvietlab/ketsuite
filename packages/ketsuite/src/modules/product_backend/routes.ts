import type { RouteEntry } from '@ketvietlab/ketjs'
import { attributeRoutes } from './screens/attributes/routes.ts'
import { categoryRoutes } from './screens/categories/routes.ts'
import { comboRoutes } from './screens/combos/routes.ts'
import { favoriteRoutes } from './screens/favorite/routes.ts'
import { importRoutes } from './screens/imports/routes.ts'
import { listRoutes } from './screens/list/routes.ts'
import { searchRoutes } from './screens/search/routes.ts'
import { tagRoutes } from './screens/tags/routes.ts'
import { templateRoutes } from './screens/template/routes.ts'
import { unitRoutes } from './screens/units/routes.ts'
import { variantRecordRoutes } from './screens/variant/routes.ts'
import { variantRoutes } from './screens/variants/routes.ts'

/** Every screen declares its own routes; this only joins them. Routes are closed by default. */
export const routes: Record<string, RouteEntry> = {
  ...listRoutes,
  ...favoriteRoutes,
  ...templateRoutes,
  ...variantRecordRoutes,
  ...variantRoutes,
  ...unitRoutes,
  ...categoryRoutes,
  ...tagRoutes,
  ...attributeRoutes,
  ...comboRoutes,
  ...importRoutes,
  ...searchRoutes,
}
