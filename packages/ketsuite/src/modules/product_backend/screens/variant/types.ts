import type { RelationSelectConfig } from 'faifo-design'
import type { ProductPicture } from '../picture-grid.tsx'

export type VariantRecord = {
  id: string
  templateId: string
  name?: string | null
  defaultCode?: string | null
  barcode?: string | null
  active?: boolean
  weight?: string | number | null
  volume?: string | number | null
  /** `product.getVariant` drops the key for a role without `product.cost`. */
  cost?: { standardPrice?: string | number | null } | null
  uoms?: Array<{ uomId?: string | null; barcode?: string | null }>
  values?: Array<{ attribute?: string | null; value: string }>
}

/** An island another module fills into one of the page's joints, for this viewer. */
export type VariantIsland = { id: string; island: string }

/** The variant's pictures, drawn by the module's picture grid (../picture-grid.tsx). */
export type VariantMedia = {
  images: ProductPicture[]
  /** May add a picture: store the file (`storage.createAttachment`) and attach it. */
  adds: boolean
  /** May take a picture off (`product_media.removeMedia`). */
  removes: boolean
  /** May save a new order of the pictures (`product_media.reorderMedia`). */
  reorders: boolean
}

/** What `/admin/product/templates/{id}/variants/{variantId}/context` answers. */
export type VariantPageData = {
  record: VariantRecord
  templateName: string
  lang: 'vi' | 'en'
  unitPicker: RelationSelectConfig
  /** The variant's pictures; `null` for a viewer who may not see them, who has no Media tab. */
  media: VariantMedia | null
  /** Fills of `product_backend:variant.media`, placed under the pictures. */
  mediaExtension: VariantIsland[]
  /** Fills of `product_backend:variant.collaboration`, placed in the rail. */
  collaboration: VariantIsland[]
}
