// Builds KetSuite's admin browser entries (islands, dialogs, the shell behavior,
// grids) into browser-native ESM with the KetJS client compiler.
//
// Every entry is bundled in one esbuild graph with code splitting, so what
// several entries share (Faifo Design, the icons they draw, Markdown) is written
// once to a `ket-chunk-<hash>.mjs` and downloaded and cached once. Entries import
// chunks from `/_ket/chunk/`, which KetJS serves from any module assets
// directory; ours live in the backend module's `client/` directory, because
// every KetSuite deployment that loads these entries installs `backend`. The view
// runtime stays external: KetJS serves one copy under `/_ket/view/`.

import { existsSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createIslandCompiler, writeCompressed } from '@faifoapp/ketjs-view-tools/island-build'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const UI_CLIENT_DIR = join(ROOT, 'packages/ketsuite/src/ui/client')
const BACKEND_CLIENT_DIR = join(ROOT, 'packages/ketsuite/src/modules/backend/design/client')
const DESIGN_SYSTEM_DIR = join(ROOT, 'node_modules/faifo-design/dist')
const CRM_BACKEND_DIR = join(ROOT, 'packages/ketsuite/src/modules/crm_backend')
const USER_BACKEND_DIR = join(ROOT, 'packages/ketsuite/src/modules/user_backend')
const PRODUCT_BACKEND_DIR = join(ROOT, 'packages/ketsuite/src/modules/product_backend')
const entries = [
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/catalogue/matrix-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-variant-matrix.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/ui/client/sale-catalogue-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-catalogue.mjs'),
  },
  {
    source: join(UI_CLIENT_DIR, 'communication-collections.tsx'),
    output: join(UI_CLIENT_DIR, 'communication-collections-bundle.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_billing/screens/charge-rule-modal.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_billing/client/charge-rule-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/records/desk-booking-page.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/desk-booking-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/records/folio-page.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/folio-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/records/reservation-page.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/reservation-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/records/cleaning-task-page.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/cleaning-task-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/records/service-unit.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/service-unit.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/plan/room-plan.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/room-plan.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/collections/view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/collection.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/collections/reservation-book.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/reservation-book.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/collections/stay-book.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/stay-book.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/collections/folio-book.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/folio-book.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_billing/collections/billing-book.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_billing/client/billing-book.mjs'),
  },

  {
    source: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/records/catalogue-modal.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/hospitality_core/client/catalogue-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/pricing_backend/list/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/pricing_backend/client/pricelist-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/manufacturing_backend/record/bom-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/manufacturing_backend/client/bom-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/pricing_backend/record/view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/pricing_backend/client/pricelist-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/purchase_backend/modal/import-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/purchase_backend/client/supplier-import-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/purchase_backend/modal/bill-grid-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/purchase_backend/client/bill-grid-modal.mjs'),
  },

  {
    source: join(ROOT, 'packages/ketsuite/src/modules/purchase_backend/modal/pricelist-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/purchase_backend/client/vendor-pricelist-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_promotion_backend/record/view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_promotion_backend/client/promotion-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_promotion_backend/list/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_promotion_backend/client/promotion-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_template_backend/record/view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_template_backend/client/template-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_template_backend/list/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_template_backend/client/template-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/expense_backend/record/view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/expense_backend/client/expense-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/expense_backend/record/settings-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/expense_backend/client/expense-settings.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/expense_backend/list/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/expense_backend/client/expense-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/record/customer-warning.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-customer-warning.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/customers/list.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-customer-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/customers/page.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-customer-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/record/warning-preview.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-warning-preview.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/record/configuration-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sales-configuration-page.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/overview/view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-overview.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/collections/view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-collections.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/analysis/view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-analysis.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/analysis/product-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-product-analysis.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/tags/list.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-tag-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/tags/modal.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-tag-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/payment-methods/modal.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-payment-method-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/teams/list.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-team-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/teams/modal.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-team-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/policies/list.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-policy-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/policies/modal.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-policy-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/modal/transfer-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/stock-transfer-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/modal/scrap-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/stock-scrap-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/modal/landed-cost-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/stock-landed-cost.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/modal/shipment-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/stock-shipment.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/modal/delivery-statement-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/stock-delivery-statement.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/modal/count-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/stock-count-session-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/modal/inventory-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/inventory-count-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/modal/configuration-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/stock-configuration-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/purchase_backend/modal/order-modal-view.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/purchase_backend/client/purchase-order-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/purchase_backend/modal/configuration-view.tsx'),
    output: join(
      ROOT,
      'packages/ketsuite/src/modules/purchase_backend/client/purchase-configuration-page.mjs',
    ),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/screens/order/page.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/sale_backend/client/sale-order-modal.mjs'),
  },
  {
    source: join(DESIGN_SYSTEM_DIR, 'interactions/faifo-grid/index.js'),
    output: join(BACKEND_CLIENT_DIR, 'ket-grid.mjs'),
  },
  {
    source: join(DESIGN_SYSTEM_DIR, 'interactions/relation-select/index.js'),
    output: join(BACKEND_CLIENT_DIR, 'relation-select.mjs'),
  },
  {
    source: join(UI_CLIENT_DIR, 'ket-table-view.tsx'),
    output: join(BACKEND_CLIENT_DIR, 'ket-table.mjs'),
  },
  {
    source: join(UI_CLIENT_DIR, 'search-filter-view.tsx'),
    output: join(BACKEND_CLIENT_DIR, 'search-filter.mjs'),
  },
  // A collection's controls, rows and pager: three islands over one paged read.
  {
    source: join(UI_CLIENT_DIR, 'row-list-island.tsx'),
    output: join(BACKEND_CLIENT_DIR, 'row-list.mjs'),
  },
  {
    source: join(DESIGN_SYSTEM_DIR, 'interactions/lightbox/index.js'),
    output: join(BACKEND_CLIENT_DIR, 'lightbox.mjs'),
  },
  {
    source: join(UI_CLIENT_DIR, 'table-selection-view.tsx'),
    output: join(BACKEND_CLIENT_DIR, 'backend-shell.mjs'),
  },
  {
    source: join(UI_CLIENT_DIR, 'mail-entry.mjs'),
    output: join(UI_CLIENT_DIR, 'mail-bundle.mjs'),
  },
  {
    source: join(UI_CLIENT_DIR, 'activity-entry.mjs'),
    output: join(UI_CLIENT_DIR, 'activity-bundle.mjs'),
  },
  // The CRM sales screens: one island draws each of them whole.
  {
    source: join(CRM_BACKEND_DIR, 'sales/client-entry.mjs'),
    output: join(CRM_BACKEND_DIR, 'client/crm-sales-screen.mjs'),
  },
  {
    source: join(CRM_BACKEND_DIR, 'import-island.tsx'),
    output: join(CRM_BACKEND_DIR, 'client/crm-import.mjs'),
  },
  // The user record modal, including the users collection's create action.
  {
    source: join(USER_BACKEND_DIR, 'modal/user-modal-view.tsx'),
    output: join(USER_BACKEND_DIR, 'client/user-modal.mjs'),
  },
  // The role record modal, including the roles collection's create action.
  {
    source: join(USER_BACKEND_DIR, 'modal/role-modal-view.tsx'),
    output: join(USER_BACKEND_DIR, 'client/role-modal.mjs'),
  },
  // The access-rule record modal, including the rules collection's create action.
  {
    source: join(USER_BACKEND_DIR, 'modal/access-policy-modal-view.tsx'),
    output: join(USER_BACKEND_DIR, 'client/access-policy-modal.mjs'),
  },
  // Product detail and creation share the same page runtime.
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/template/page.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/product-template.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/variant/page.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/product-variant.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/attributes/modal.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/attribute-modal.mjs'),
  },
  // The catalogue's list island.
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/list/list.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/product-list.mjs'),
  },
  // The Units of measure list, and a unit's record modal over any admin page.
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/combos/list.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/combo-list.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/search/list.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/catalogue-search.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/imports/list.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/import-list.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/list/filters/modal.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/filter-modal.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/list/bulk/modal.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/bulk-modal.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/imports/modal.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/import-modal.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/combos/modal.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/combo-modal.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/replenishment/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/replenishment-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/forecast/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/forecast-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/valuation/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/valuation-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/reports/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/stock-report-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/scraps/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/scrap-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/landed-costs/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/landed-cost-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/delivery/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/delivery-list.mjs'),
  },
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/counts/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/count-list.mjs'),
  },
  // K55: Search in Stock.
  {
    source: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/search/island.tsx'),
    output: join(ROOT, 'packages/ketsuite/src/modules/stock_backend/client/stock-search.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/attributes/list.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/attribute-list.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/tags/list.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/tag-list.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/tags/modal.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/tag-modal.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/categories/list.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/category-list.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/categories/modal.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/category-modal.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/units/list.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/uom-list.mjs'),
  },
  // The Variants list.
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/variants/list.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/variant-list.mjs'),
  },
  {
    source: join(PRODUCT_BACKEND_DIR, 'screens/units/modal.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/uom-modal.mjs'),
  },
  // Loaded when the template modal opens its Attributes & variants tab.
  {
    source: join(UI_CLIENT_DIR, 'variant-editor-view.tsx'),
    output: join(PRODUCT_BACKEND_DIR, 'client/variant-editor.mjs'),
  },
]

/** The directory, inside the backend module's assets, that holds the shared chunks. */
export const CHUNK_DIR = BACKEND_CLIENT_DIR

// Generated files sit beside typed sources that `tsc` checks with `checkJs`.
const BANNER = '// @ts-nocheck Generated by tools/build-backend-client.mjs — do not edit.\n'

/**
 * A client entry's name: its output path, which is unique, in the compiler's alphabet.
 * @param {string} output
 */
const entryName = (output) => relative(ROOT, output).replaceAll('/', ':')

// The compiler writes its own copies here, inside its working directory. The
// outputs are written by this script, banner first, so the build watcher never
// sees an output without the banner that marks it generated.
const STAGE = '.ket-client-build/backend'
const RETIRED = /^ket-chunk-[A-Z0-9]{8,}\.mjs(?:\.br|\.gz)?$/

/**
 * Builds every backend browser entry and the chunks they share.
 *
 * Each output is written with the banner and its brotli and gzip copies, which
 * KetJS sends in place of compressing on request. Chunks the build no longer
 * produces are removed, with the source maps of the per-entry builds this
 * replaced.
 *
 * @returns {Promise<{ entries: number, chunks: number }>}
 */
export async function buildBackendClients() {
  const available = entries.filter(({ source }) => existsSync(source))
  const outputs = new Map(available.map(({ output }) => [entryName(output), output]))
  const compiler = await createIslandCompiler(
    ROOT,
    {
      clients: Object.fromEntries(
        available.map(({ source, output }) => [
          entryName(output),
          { entry: relative(ROOT, source), output: join(STAGE, relative(ROOT, output)) },
        ]),
      ),
      chunks: join(STAGE, 'chunks'),
      compress: false,
    },
    { production: true },
  )
  try {
    const built = await compiler.build(new Set(available.map(({ source }) => source)), true)
    const chunks = compiler.chunks()
    const banner = new TextEncoder().encode(BANNER)
    /** @param {Uint8Array} bytes */
    const stamped = (bytes) => Buffer.concat([banner, bytes])
    /** @param {string} name */
    const outputOf = (name) => {
      const output = outputs.get(name)
      if (!output) throw new Error(`The client compiler built an undeclared entry: ${name}`)
      return output
    }
    await mkdir(CHUNK_DIR, { recursive: true })
    await Promise.all([
      ...[...built].map(([name, bytes]) => writeCompressed(outputOf(name), stamped(bytes))),
      ...[...chunks].map(([file, bytes]) => writeCompressed(join(CHUNK_DIR, file), stamped(bytes))),
    ])
    const retired = (await readdir(CHUNK_DIR)).filter(
      (file) => RETIRED.test(file) && !chunks.has(file.replace(/\.(?:br|gz)$/, '')),
    )
    await Promise.all([
      ...retired.map((file) => rm(join(CHUNK_DIR, file), { force: true })),
      ...available.map(({ output }) => rm(`${output}.map`, { force: true })),
    ])
    return { entries: built.size, chunks: chunks.size }
  } finally {
    await compiler.close()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { entries: built, chunks } = await buildBackendClients()
  console.log(
    `bundled ${built} backend client entr${built === 1 ? 'y' : 'ies'} and ${chunks} shared chunk${chunks === 1 ? '' : 's'}`,
  )
}
