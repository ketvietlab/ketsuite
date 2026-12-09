// The addresses and the record kind of the units of measure group, in one place.

export const UNIT_PATH = '/admin/product/uoms'
/** Where the unit's record modal saves (command.ts). */
export const UNIT_COMMAND_PATH = '/admin/product/uoms/command'
export const UNIT_KIND = 'product.uom'
/** The paged read behind the list; the page and the browser both read it. */
export const UNIT_READ_FN = 'product_backend.searchUnits'
/** The record modal's one read. */
export const UNIT_CONTEXT_FN = 'product_backend.unitContext'
