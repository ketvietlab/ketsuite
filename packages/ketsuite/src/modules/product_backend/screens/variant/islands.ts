import { defineRecordPageIsland } from '../../../../ui/record-islands.tsx'

const variantRecordPage = defineRecordPageIsland({
  kind: 'product.variant',
  client: 'product-variant.mjs',
  export: 'variantPage',
})

export const variantPageIslands = {
  'product.variant-page': {
    ...variantRecordPage,
    props: { ...variantRecordPage.props, templateId: 'id', lang: 'text' },
    key: ['templateId', 'id'],
  },
}
