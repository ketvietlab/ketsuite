// The addresses and the record kind of the product import group, in one place.

export const IMPORT_PATH = '/admin/product/imports'
export const IMPORT_EXPORT_PATH = `${IMPORT_PATH}/export`
export const IMPORT_KIND = 'product.import'
/** The paged read behind the list; the page and the browser both read it. */
export const IMPORT_READ_FN = 'product_backend.searchImports'
