export const VARIANT_DETAIL_TABS = ['general', 'media'] as const
export type VariantDetailTab = (typeof VARIANT_DETAIL_TABS)[number]

export const variantPath = (templateId: string, variantId: string): string =>
  `/admin/product/templates/${encodeURIComponent(templateId)}/variants/${encodeURIComponent(variantId)}`

export const variantTabOf = (url: URL): VariantDetailTab =>
  url.searchParams.get('tab') === 'media' ? 'media' : 'general'
