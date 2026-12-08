import { productListIslands } from './screens/list/islands.ts'
import { templateIslands } from './screens/template/islands.ts'
import { variantPageIslands } from './screens/variant/islands.ts'
import { variantIslands } from './screens/variants/islands.ts'
import { unitIslands } from './screens/units/islands.ts'
import { comboIslands } from './screens/combos/islands.ts'
import { tagIslands } from './screens/tags/islands.ts'
import { attributeIslands } from './screens/attributes/islands.ts'
import { categoryIslands } from './screens/categories/islands.ts'
import { importIslands } from './screens/imports/islands.ts'
import { searchIslands } from './screens/search/islands.ts'

export const islands = {
  ...productListIslands,
  ...templateIslands,
  ...variantPageIslands,
  ...variantIslands,
  ...categoryIslands,
  ...tagIslands,
  ...attributeIslands,
  ...comboIslands,
  ...importIslands,
  ...unitIslands,
  ...searchIslands,
}
