import { FAIFO_GRID_NO_CHANGES } from 'faifo-design'

/**
 * What the grid sends when it carries more than quantity edits. The function takes `json` input, so a boolean
 * would fail input validation as a type error; an object that is no list reaches the function, which answers
 * with the quantities field's own refusal.
 */
export const REFUSED_INVOICE_GRID = { refused: true }

/** Read only quantity edits. The sale function checks every ID and amount against the current order. */
export function invoiceGridQuantities(raw: string) {
  try {
    const changes = JSON.parse(raw || FAIFO_GRID_NO_CHANGES)
    if (!Array.isArray(changes?.updated) || changes.added?.length || changes.removed?.length)
      return REFUSED_INVOICE_GRID
    return changes.updated.map((row: { id: unknown; values: { quantity: unknown } }) => ({
      id: row.id,
      quantity: String(row.values.quantity ?? ''),
    }))
  } catch {
    return REFUSED_INVOICE_GRID
  }
}
