import { defineIsland } from '@ketvietlab/ketjs-view'
import { defineRecordPageIsland } from '../../../../ui/record-islands.tsx'
import {
  createVariantEditorView,
  type VariantEditorProps,
} from '../../../../ui/client/variant-editor-view.tsx'

const templateRecordPage = defineRecordPageIsland({
  kind: 'product.template',
  client: 'product-template.mjs',
  export: 'templatePage',
})

export const templateIslands = {
  // A template's own page (`/admin/product/templates/{id}`, `new` to create):
  // the server renders the RecordPage in its loading state and the client
  // renders the record — General, with its picture grid, and Variants.
  'product.template-page': {
    ...templateRecordPage,
    props: { ...templateRecordPage.props, sourceId: 'text' },
    key: ['id', 'sourceId'],
  },
  // The template page's "Attributes & variants" tab — see ui/client/variant-editor-view.tsx.
  'product.variant-editor': defineIsland<VariantEditorProps>()({
    props: {
      id: 'id',
      kind: 'text',
      setup: 'json',
      editable: 'bool',
      createAttribute: 'bool?',
      saveFunction: 'text',
      labels: 'json',
      relationLabels: 'json',
      lightboxLabels: 'json',
      media: 'json',
    },
    key: ['id'],
    client: 'variant-editor.mjs',
    export: 'variantEditor',
    view: (props) => createVariantEditorView(props),
  }),
}
