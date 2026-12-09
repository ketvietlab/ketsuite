import { heldLineValues } from './transfer-grid-draft.ts'
import { postedTransferMoves } from './transfer-moves-draft.ts'

type Row = Record<string, unknown>
const object = (value: unknown): Row | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : null
/** A cell value as the line functions read it: an empty cell is empty text, never zero. */
const figure = (value: unknown) => (value == null ? '' : String(value))
const LINE_FIELDS = ['quantity', 'lotId', 'name', 'expirationDate', 'picked'] as const

/** The lines a move holds, as the transfer's context reads them. */
export const moveLines = (move: Row): Row[] => (move.lines as Row[] | undefined) ?? []

/**
 * The line a product row of the transfer edits in place: its one line, or none yet. A move picked from
 * several lines (one per lot) is edited in the picking detail, not in its product row.
 */
export const rowLine = (move: Row): Row | null | undefined => {
  const lines = moveLines(move)
  return lines.length > 1 ? undefined : (lines[0] ?? null)
}

/**
 * Reads the transfer's one products grid (`{added, updated, removed, order}`): a new row is a product
 * the transfer adds (`addMoves`), a changed saved row is what was picked of its product (`savePickingLines`).
 * A row edits its move's one line, or makes the first one under `newId('line:<move id>')`, picked as the
 * row shows it: only when the reader ticked Picked. A row of a move with several lines, a removed row, an unknown move or a
 * malformed change sends nothing (null): the server refuses that by name. Only structure is checked here.
 */
export function postedTransferProducts(
  moves: readonly Row[],
  products: readonly Row[],
  raw: string,
  newId: (gridId: string) => string,
): { moves: Row[]; lines: Row[] } | null {
  if (!raw) return { moves: [], lines: [] }
  try {
    const changes = object(JSON.parse(raw))
    if (!changes) return null
    const list = (key: string): unknown[] => {
      if (changes[key] == null) return []
      if (!Array.isArray(changes[key])) throw new Error('Invalid grid change')
      return changes[key] as unknown[]
    }
    if (list('removed').length) return null
    const added = postedTransferMoves(products, JSON.stringify({ added: list('added') }), newId)
    if (!added) return null
    const held = new Map(moves.map((move) => [String(move.id), move]))
    const lines: Row[] = []
    for (const value of list('updated')) {
      const change = object(value)
      const values = object(change?.values)
      const move = held.get(typeof change?.id === 'string' ? change.id : '')
      if (!move || !values) return null
      const line = rowLine(move)
      if (line === undefined) return null
      const row: Row = {
        id: line ? String(line.id) : newId(`line:${String(move.id)}`),
        moveId: String(move.id),
      }
      if (LINE_FIELDS.some((key) => Object.hasOwn(values, key))) {
        const merged: Row = { ...(line ? heldLineValues(line) : { picked: false }), ...values }
        Object.assign(row, {
          quantity: figure(merged.quantity),
          lotId: merged.lotId ? String(merged.lotId) : null,
          name: String(merged.name ?? ''),
          expirationDate: merged.expirationDate ? String(merged.expirationDate) : '',
          picked: merged.picked === true,
          ...(line?.receiptRevision ? { expectedRevision: String(line.receiptRevision) } : {}),
        })
      }
      // A price only for a line already there; a blank one leaves the average, as before.
      if (Object.hasOwn(values, 'unitCost') && line) row.unitCost = figure(values.unitCost)
      if (Object.keys(row).length > 2) lines.push(row)
    }
    return { moves: added, lines }
  } catch {
    return null
  }
}
