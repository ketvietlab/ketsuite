import { searchMessages } from './screens/search/words.ts'
import { filterMessages } from './screens/list/filters/words.ts'
import { bulkMessages } from './screens/list/bulk/words.ts'
import { importMessages } from './screens/imports/words.ts'
import { defineModule } from '@ketvietlab/ketjs'
import './screens/template/presentation.ts'
import { functions } from './functions.ts'
import { islands } from './islands.ts'
import { routes } from './routes.ts'
import { menus } from './menus.ts'
import { moduleMessages } from './words.ts'
import { workspaceMessages } from './screens/template/workspace-words.ts'
import { variantPageMessages } from './screens/variant/page-words.ts'
import { catalogueMessages } from './screens/list/catalogue-words.ts'
import { listMessages } from './screens/list/words.ts'
import { unitMessages } from './screens/units/words.ts'
import { variantMessages } from './screens/variants/words.ts'
import { comboMessages } from './screens/combos/words.ts'
import { tagMessages } from './screens/tags/words.ts'
import { attributeMessages } from './screens/attributes/words.ts'
import { categoryMessages } from './screens/categories/words.ts'

/**
 * The catalogue, in the admin — kept out of `product`.
 *
 * `product` must not depend on `backend`. A catalogue is a catalogue whether or
 * not this deployment ships an admin UI, and requiring one would mean a headless
 * API could not have products. But a screen in the admin genuinely needs both.
 *
 * So it is a bridge selected by deployments that need both sides. A headless
 * deployment selects `product` without this module; an admin deployment selects
 * both and receives the screens.
 *
 * It owns the page as well as the link. A bridge that contributed only a button
 * would be a bridge that ships a link to a 404.
 */
export default defineModule({
  name: 'product_backend',
  version: '0.2.0',
  depends: ['product_media', 'backend'],
  // Authorization reads the user module's grants.
  optional: ['user', 'account', 'pricing'],
  title: 'Sản phẩm trong quản trị',
  summary: 'Màn hình danh mục sản phẩm và lối vào từ thanh điều hướng.',
  category: 'Hệ thống',
  assets: new URL('./client/', import.meta.url),
  styles: ['product.css'],
  islands,
  routes,
  menus,
  functions,
  joints: {
    /** Presentation-only entries owned by modules that add product operations. */
    'catalogue.actions': { props: { locale: 'text?' }, multiple: true },
    'template.actions': { props: { templateId: 'id', locale: 'text?' }, multiple: true },
    /**
     * A tab another module adds to the template record modal. Fill it with one
     * island placement; the island renders the tab's panel with `{ templateId,
     * locale }`. The tab is labelled by the filling module's
     * `<module>.productTemplateTab` message and addressed as `tab=<module>`.
     */
    'template.recordTabs': { props: { templateId: 'id', locale: 'text?' }, multiple: true },
    /** Image tooling under the template page's pictures: one island placement, given `{ templateId }`. */
    'template.media': { props: { templateId: 'id' } },
    'variant.media': { props: { productId: 'id' } },
    // `may` answers the functions a fill names in its condition (ui/fill-needs.ts).
    'template.collaboration': {
      props: { resModel: 'text', resId: 'id', lang: 'text', may: 'json?' },
      multiple: true,
    },
    'variant.collaboration': {
      props: { resModel: 'text', resId: 'id', lang: 'text', may: 'json?' },
      multiple: true,
    },
    'template.page': {
      props: {
        id: 'text',
        tab: 'text?',
        title: 'text',
        loading: 'text',
        back: 'text',
        width: 'text?',
        sourceId: 'text',
      },
    },
    'variant.page': {
      props: {
        id: 'id',
        templateId: 'id',
        lang: 'text',
        tab: 'text',
        title: 'text',
        loading: 'text',
        back: 'text',
        width: 'text?',
      },
    },
  },
  messages: {
    vi: {
      ...moduleMessages.vi,
      ...workspaceMessages.vi,
      ...variantPageMessages.vi,
      ...catalogueMessages.vi,
      ...listMessages.vi,
      ...unitMessages.vi,
      ...categoryMessages.vi,
      ...tagMessages.vi,
      ...attributeMessages.vi,
      ...comboMessages.vi,
      ...importMessages.vi,
      ...searchMessages.vi,
      ...bulkMessages.vi,
      ...filterMessages.vi,
      ...variantMessages.vi,
    },
    en: {
      ...moduleMessages.en,
      ...workspaceMessages.en,
      ...variantPageMessages.en,
      ...catalogueMessages.en,
      ...listMessages.en,
      ...unitMessages.en,
      ...categoryMessages.en,
      ...tagMessages.en,
      ...attributeMessages.en,
      ...comboMessages.en,
      ...importMessages.en,
      ...searchMessages.en,
      ...bulkMessages.en,
      ...filterMessages.en,
      ...variantMessages.en,
    },
  },
  fills: {
    // A template opens on its own page (`/admin/product/templates/{id}`), rendered
    // client side by the KetSuite record runtime in its page presentation.
    'product_backend:template.page': `{% island "product.template-page" %}`,
    'product_backend:variant.page': `{% island "product.variant-page" %}`,
    // Attributes and units of measure open in client-side record modals: closed hosts
    // on every admin page, opened by a link naming `product.attribute` or `product.uom`.
    'backend:runtime': `{% island "product.attribute-modal" %}{% island "product.uom-modal" %}{% island "product.category-modal" %}{% island "product.tag-modal" %}{% island "product.combo-modal" %}{% island "product.import-modal" %}{% island "product.bulk-modal" %}{% island "product.filter-modal" %}`,
  },
})

export { productsScreen } from './screens/index.ts'
export type { ProductListRow } from './screens/list/types.ts'
