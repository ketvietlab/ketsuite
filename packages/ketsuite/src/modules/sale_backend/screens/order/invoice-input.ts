import { FAIFO_GRID_NO_CHANGES } from 'faifo-design'

/** Read only quantity edits. The sale function checks every ID and amount against the current order. */
export function invoiceGridQuantities(raw: string) {
  try {
    const changes = JSON.parse(raw || FAIFO_GRID_NO_CHANGES)
    if (!Array.isArray(changes?.updated) || changes.added?.length || changes.removed?.length) return false
    return changes.updated.map((row: { id: unknown; values: { quantity: unknown } }) => ({
      id: row.id,
      quantity: String(row.values.quantity ?? ''),
    }))
  } catch {
    return false
  }
}
