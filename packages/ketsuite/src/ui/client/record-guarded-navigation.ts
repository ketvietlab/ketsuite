/** A pending discard question belongs to the record that asked it. */
export async function guardedRecordNavigation<T>(options: {
  current: T
  readCurrent: () => T
  mayDiscard: () => Promise<boolean>
  navigate: () => void
}): Promise<boolean> {
  if (!(await options.mayDiscard()) || options.readCurrent() !== options.current) return false
  options.navigate()
  return true
}
