import { defineRecordPageIsland } from '../../../ui/record-islands.tsx'
export const promotionPageIsland = defineRecordPageIsland({
  kind: 'sale.promotion',
  client: 'promotion-page.mjs',
  export: 'promotionPage',
})
