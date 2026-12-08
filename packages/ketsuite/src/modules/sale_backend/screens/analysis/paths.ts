// The addresses and names of the sales analysis, in one place. Isomorphic.

export const ANALYSIS_PATH = '/admin/sales/analysis'

/** The reads behind the screens: POST `{ href }`, answered `{ ok, value }`. */
export const ANALYSIS_READ_PATH = '/admin/sales/analysis/read'
export const ANALYSIS_ISLAND = 'sale.analysis'
export const PRODUCT_ANALYSIS_ISLAND = 'sale.product-analysis'
/** The analysis window of one product's sales, the same as the product page's Sold card. */
export const PRODUCT_ANALYSIS_DAYS = 30
export const ANALYSIS_MEASURES = ['revenue', 'orders', 'margin'] as const
export type AnalysisMeasure = (typeof ANALYSIS_MEASURES)[number]
/** The messages each island translates with: the server sends them with the answer. */
export const ANALYSIS_MESSAGE_PREFIXES = ['sale_backend.report.', 'backend.table.'] as const
export const PRODUCT_ANALYSIS_MESSAGE_PREFIXES = ['sale_backend.analysis.', 'backend.table.'] as const
