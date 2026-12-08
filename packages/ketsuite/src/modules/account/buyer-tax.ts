import type { Ctx, Row } from '@ketvietlab/ketjs'

/**
 * Tax by who buys.
 *
 * Some goods are taxed by the kind of buyer rather than by the product alone, so a
 * product may keep a second sales tax for organisations and a company marks the
 * customers charged it. The mark is this company's own (`partner.CompanyTerms`), set
 * by a person: a partner's `kind` says whether it is a company or a person, not how
 * the law taxes what it buys.
 */
export const BUYER_TAX_KINDS = ['standard', 'organisation'] as const
export type BuyerTaxKind = (typeof BUYER_TAX_KINDS)[number]

/** What reading the tax for a buyer touches besides the product mapping itself. */
export const BUYER_TAX_EFFECTS = ['read:partner.CompanyTerms', 'read:partner.Partner'] as const

/** How this company taxes the partner's purchases; `standard` unless someone marked them. */
export async function buyerTaxKind(ctx: Ctx, partnerId: unknown): Promise<BuyerTaxKind> {
  if (!partnerId || !ctx.scope.company) return 'standard'
  const terms = (await ctx.db.select('partner.CompanyTerms', { partnerId, companyId: ctx.scope.company }))[0]
  return terms?.buyerTaxKind === 'organisation' ? 'organisation' : 'standard'
}

/**
 * A business tax code: 10 digits, or 13 for a branch (10-3). A 12-digit code is a person's
 * identifier (an individual or a household business) and never makes the buyer an organisation.
 */
export const enterpriseTaxCode = (vat: unknown) =>
  typeof vat === 'string' && /^\d{10}(?:-?\d{3})?$/u.test(vat.trim())

/**
 * Who buys, as a document names it: the customer, and whether the invoice is issued in the
 * organisation's name. `invoiceToOrganisation` null or absent follows the customer's mark.
 */
export type Buyer = { partnerId: unknown; invoiceToOrganisation?: boolean | null }
const buyerOf = (buyer: unknown): Buyer =>
  buyer && typeof buyer === 'object' && 'partnerId' in buyer ? (buyer as Buyer) : { partnerId: buyer }

/**
 * TT99 C22, the one test of an organisation buyer: a company with a business tax code that
 * takes the invoice in its own name. A customer's mark or kind alone is not enough.
 */
export const organisationBuyer = (partner: Row | null | undefined, invoiceToOrganisation: unknown) =>
  invoiceToOrganisation === true && partner?.kind === 'company' && enterpriseTaxCode(partner.vat)

/** Whether a new document for this customer takes the invoice in the organisation's name by default. */
export async function invoiceToOrganisationByDefault(ctx: Ctx, partnerId: unknown) {
  return (await buyerTaxKind(ctx, partnerId)) === 'organisation'
}

/**
 * Whether this document's buyer is taxed as an organisation. A document that carries the invoice
 * choice (a sales order) follows C22; one without it (a bare partner, a register sale) keeps the
 * customer's mark until its own invoice choice exists.
 */
export async function buyerIsOrganisation(ctx: Ctx, buyer: unknown): Promise<boolean> {
  const { partnerId, invoiceToOrganisation } = buyerOf(buyer)
  if (!partnerId) return false
  const choosing = !!buyer && typeof buyer === 'object' && 'invoiceToOrganisation' in buyer
  if (!choosing) return (await buyerTaxKind(ctx, partnerId)) === 'organisation'
  const chosen = invoiceToOrganisation ?? (await invoiceToOrganisationByDefault(ctx, partnerId))
  if (chosen !== true) return false
  const partner = (await ctx.db.select('partner.Partner', { id: partnerId }))[0]
  return organisationBuyer(partner, chosen)
}

/**
 * The sales tax a product's line starts from for this buyer: the tax the product keeps
 * for organisations when it has one and the buyer is one (C22), its own sales tax otherwise.
 * The buyer is read only for a product that keeps two taxes. `buyer` is a document's
 * `Buyer`, or a bare partner id for a caller with no invoice choice.
 */
export async function productSaleTaxId(
  ctx: Ctx,
  mapping: Row | null | undefined,
  buyer: unknown,
): Promise<string | null> {
  if (!mapping) return null
  if (mapping.organisationTaxId && (await buyerIsOrganisation(ctx, buyer)))
    return String(mapping.organisationTaxId)
  return mapping.taxId ? String(mapping.taxId) : null
}

/** The same, from the product itself. */
export async function defaultSaleTaxId(ctx: Ctx, productId: unknown, buyer: unknown) {
  if (!productId) return null
  const product = (await ctx.db.select('product.Product', { id: productId }))[0]
  if (!product) return null
  const mapping = (await ctx.db.select('account.ProductTax', { templateId: product.templateId }))[0]
  return productSaleTaxId(ctx, mapping, buyer)
}

/** The same as the list of taxes a new document line starts from: one tax, or none. */
export async function defaultSaleTaxIds(ctx: Ctx, productId: unknown, buyer: unknown): Promise<string[]> {
  const taxId = await defaultSaleTaxId(ctx, productId, buyer)
  return taxId ? [taxId] : []
}
