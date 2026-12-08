import type { Context, WarehouseRow } from './types.ts'

export const warehouseOf = (c: Context): WarehouseRow | undefined =>
  c.data.stock?.warehouses.find((row) => row.id === c.dialog?.params.id)

/** The variants a warehouse's stock levels are set for: the product itself, or each variant. */
export const levelProducts = (c: Context): Array<{ id: string; label: string }> => {
  if (!c.data.hasVariants)
    return c.data.record.defaultVariantId
      ? [{ id: c.data.record.defaultVariantId, label: c.data.record.name }]
      : []
  const ruled = new Set(warehouseOf(c)?.orderpoints.map((rule) => rule.productId) ?? [])
  return (c.data.variants ?? []).filter((row) => row.active || ruled.has(row.id))
}
