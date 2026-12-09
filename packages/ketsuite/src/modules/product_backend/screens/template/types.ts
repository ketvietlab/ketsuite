import type { FieldOption, RelationOption } from 'faifo-design'
import type { RecordContext } from '../../../../ui/client/record-runtime.tsx'
import type { VariantEditorSetup } from '../../../../ui/client/variant-editor-view.tsx'
import type { ProductPicture } from '../picture-grid.tsx'
import type { PackagingGridData } from './packaging-grid.tsx'
import type { ProductSuppliers } from './supplier-grid.tsx'
import type { ProductCountSetup, VariantManufacturing } from './variant-facts.ts'
export type TemplateRecord = {
  revisionId?: string
  id: string
  name: string
  type: string
  tagIds?: string[]
  comboIds?: string[]
  categoryId: string | null
  brandId: string | null
  uomId: string | null
  origin: string | null
  description: string | null
  listPrice: string
  compareAtPrice?: string | null
  hsCode?: string | null
  saleVariantMode?: string | null
  saleOk: boolean
  purchaseOk: boolean
  saleWarning?: string | null
  saleDelay?: number | null
  defaultCode: string | null
  barcode: string | null
  weight?: string | null
  volume?: string | null
  costPrice?: string | null
  defaultVariantId?: string | null
  updatedAt?: string | null
  active: boolean
  stockLocked?: boolean
  isStorable: boolean
  tracking: string
  shelfLifeMonths?: number | null
  bestBeforeDays?: number | null
  removalDays?: number | null
  alertDays?: number | null
}

/** A saved picture of the product or one of its variants, as the picture grid draws it. */
export type TemplateImage = ProductPicture

export type WorkspaceVariant = {
  id: string
  label: string
  defaultCode: string | null
  barcode: string | null
  weight: string | null
  volume: string | null
  active: boolean
  price: string
  /** Template price plus the variant's extras, what an empty own price sells at. */
  basePrice?: string
  /** The variant's own sale price; null follows `basePrice`. */
  listPriceOverride?: string | null
  hsCode?: string | null
  costPrice: string | null
  image: string | null
  /** The variant's own pictures, primary first; empty for a reader who may not see images. */
  images?: TemplateImage[]
  available?: number | null
  /** The variant's barcode in each packaging, by unit id, for the active company. */
  packagingBarcodes?: Record<string, string>
}

export type Figures = {
  onHand: number
  reserved: number
  available: number
  incoming: number
  outgoing: number
  forecasted: number
}
export type StockRule = {
  id: string
  productId: string
  minQuantity: number
  maxQuantity: number
  available: number
}
export type WarehouseRow = Figures & { id: string; name: string; code: string; orderpoints: StockRule[] }
export type StockFacts = {
  tracked: boolean
  tracking: string
  warehouses: WarehouseRow[]
  totals: Figures
  inUse: boolean
}
export type SalesFacts = {
  days: number
  quantity: number
  revenue: number | null
  orders: number
  lastAt: string | null
}
export type VendorRow = {
  id: string
  vendor: string
  vendorCode: string | null
  price: string | null
  minQty: number
  delay: number
  dateEnd: string | null
}
export type WorkspaceIssue = {
  code: string
  tone: 'critical' | 'warning' | 'info'
  params?: Record<string, unknown>
}

export type TemplateModalData = {
  saleWarningsOn?: boolean
  inventoryTracking?: 'combined'
  duplicateSourceId?: string
  record: TemplateRecord
  /** When duplicating: the source's attribute lines, configured on the copy once it is created. */
  duplicateLines?: Array<{ attributeId: string; values: Array<{ valueId: string; priceExtra: string }> }>
  /** How many variants those lines make. */
  duplicateCount?: number
  /** Primary first; the gallery's first image is the cover. */
  imports?: Array<{ id: string; name: string }>
  bulkEdits?: Array<{
    id: string
    name: string
    actor: string
    field: string
    fieldKey?: string
    value: string
    valueLabel?: string
    /** This product's own old → new value, where the history names it (taxes). */
    changeLabel?: string
    productCount: number
    changedCount: number
  }>
  importHistoryHref?: string
  lifecycle?: Array<{
    id: string
    active: boolean
    reason: string | null
    actor: string | null
    /** The actor's name; null for a system change or a person no longer readable. */
    actorName?: string | null
    occurredAt: string
  }>
  images: TemplateImage[]
  hasVariants: boolean
  variantSetup: VariantEditorSetup | null
  types: string[]
  tags?: FieldOption[]
  combos?: FieldOption[]
  categories: FieldOption[]
  /** Labelled by name; a derived unit's description says what it counts (6 Chai). */
  uoms: RelationOption[]
  uomName?: string | null
  brands: FieldOption[]
  stockEnabled: boolean
  permissions: Record<string, boolean>
  lang: 'vi' | 'en'
  /** Cards other modules add through `product_backend:template.recordTabs`. */
  extensionTabs?: Array<{ id: string; label: string; island: string }>
  /** Islands filling `product_backend:template.collaboration` (chatter, activities). */
  collaboration?: Array<{ id: string; island: string }>
  /** Islands filling `product_backend:template.media`, placed under the pictures with `{ templateId }`. */
  mediaExtension?: Array<{ id: string; island: string }>
  /** Units linked to the product besides its own (`product.TemplateUom`), counted in its unit. */
  packagings?: Array<{
    id: string
    name: string
    quantity: number
    active?: boolean
    barcode?: string | null
  }>
  /** Units of the product's tree it may still take as a packaging. */
  packagingChoices?: FieldOption[]
  packagingGrid?: PackagingGridData | null
  /** Each variant's bill of materials and made-to-order flag; null without manufacturing or its read. */
  variantManufacturing?: VariantManufacturing | null
  /** Each variant's count ratio, typed on its line and saved with the page; null without it. */
  countSetup?: ProductCountSetup | null
  variants?: WorkspaceVariant[]
  /** Null when stock is not installed or the viewer may not read it. */
  stock?: StockFacts | null
  accounts?: {
    incomeAccountId: string | null
    expenseAccountId: string | null
    income: { id: string | null; label: string | null; from: string | null }
    purchase: { id: string | null; label: string | null; from: string | null }
    incomeOptions: FieldOption[]
    purchaseOptions: FieldOption[]
  } | null
  /** Null when Account is absent or the viewer may not read a product's tax. */
  tax?: { taxId: string | null; organisationTaxId: string | null; options: FieldOption[] } | null
  /** Saved policy only; null when Sale or its read grant is unavailable. */
  invoicePolicy?: string | null
  sales?: SalesFacts | null
  vendors?: VendorRow[] | null
  suppliers?: ProductSuppliers | null
  margin?: { profit: number; percent: number } | null
  uomLocked?: boolean
  issues?: WorkspaceIssue[]
  completeness?: { score: number; items: Array<{ key: string; done: boolean }> } | null
  links?: {
    forecast: string | null
    orders: string | null
    vendorPricelists: string | null
    list: string
    uoms?: string | null
  }
}

export type Context = RecordContext<TemplateModalData>
