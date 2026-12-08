// What the product backend adds to the domain's record contexts (`product.templateModalContext`
// and `product.attributeModalContext`): runtime copy, and the extension tabs and islands that
// other modules fill into this module's joints. Registered when the module loads, so `product`
// never names this module.

import {
  catalogMessages,
  setAttributeContextPresentation,
  setTemplateContextPresentation,
} from '../../../product/template/context-presentation.ts'
import { recordIslandsFor } from '../../../../ui/fill-needs.ts'
import { ATTRIBUTE_RECORD_LABELS } from '../attributes/labels.ts'
import { TEMPLATE_RECORD_LABELS } from './labels.ts'
import { recordTabsFor } from './record-tabs.ts'

const PREFIXES = ['product_backend.', 'product.', 'backend.relation.']

setTemplateContextPresentation({
  messages: (ctx, lang) => ({ ...catalogMessages(ctx, lang, PREFIXES), ...TEMPLATE_RECORD_LABELS[lang] }),
  extras: (ctx, lang, can) => ({
    extensionTabs: recordTabsFor(ctx, lang, can),
    collaboration: recordIslandsFor(ctx, 'product_backend:template.collaboration', can),
    mediaExtension: recordIslandsFor(ctx, 'product_backend:template.media', can),
  }),
})

setAttributeContextPresentation({
  messages: (ctx, lang) => ({
    ...catalogMessages(ctx, lang, ['product_backend.', 'product.']),
    ...ATTRIBUTE_RECORD_LABELS[lang],
  }),
})
