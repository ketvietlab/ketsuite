/** Native fragments return keyboard focus to the actual matrix cell or the page command. */
export const inventoryCellId = (roomType: string, date: string) => `inventory-cell-${roomType}-${date}`
export function inventoryReturnHash(current: URL) {
  const roomType = current.searchParams.get('roomType')
  const date = current.searchParams.get('date')
  const target =
    roomType && roomType.length <= 200 && /^\d{4}-\d{2}-\d{2}$/.test(date ?? '')
      ? inventoryCellId(roomType, date!)
      : 'inventory-change'
  return `#${encodeURIComponent(target)}`
}
