import type { Ctx, Row } from '@ketvietlab/ketjs'

type Lang = 'vi' | 'en'
type Can = (fn: string) => boolean

const flatten = (message: string | Record<string, string>, key: string): string =>
  typeof message === 'string' ? message : String(message.other ?? Object.values(message)[0] ?? key)

/** The catalog messages of one language whose key starts with one of `prefixes`. */
export const catalogMessages = (ctx: Pick<Ctx, 'manifest'>, lang: Lang, prefixes: readonly string[]) =>
  Object.fromEntries(
    Object.entries(ctx.manifest.messages?.[lang] ?? {})
      .filter(([key]) => prefixes.some((prefix) => key.startsWith(prefix)))
      .map(([key, message]) => [key, flatten(message as string | Record<string, string>, key)]),
  )

/**
 * What a record context answers beyond the record's data: runtime copy and the extension
 * islands the client modal places itself. The data functions here stay presentation-free; a
 * module that renders the record (a backend) registers its own presentation at load.
 */
export type TemplateContextPresentation = {
  messages: (ctx: Ctx, lang: Lang) => Record<string, string>
  extras: (ctx: Ctx, lang: Lang, can: Can) => Row
}
export type AttributeContextPresentation = {
  messages: (ctx: Ctx, lang: Lang) => Record<string, string>
}

const PRODUCT_PREFIXES = ['product.', 'backend.relation.']

let template: TemplateContextPresentation = {
  messages: (ctx, lang) => catalogMessages(ctx, lang, PRODUCT_PREFIXES),
  extras: () => ({ extensionTabs: [], collaboration: [], mediaExtension: [] }),
}
let attribute: AttributeContextPresentation = {
  messages: (ctx, lang) => catalogMessages(ctx, lang, PRODUCT_PREFIXES),
}

export const templateContextPresentation = () => template
export const attributeContextPresentation = () => attribute
export const setTemplateContextPresentation = (value: TemplateContextPresentation) => {
  template = value
}
export const setAttributeContextPresentation = (value: AttributeContextPresentation) => {
  attribute = value
}
