// What a retail site shows of the catalogue, and how staff decide it.
//
// The staff half writes a site's listings, aisles, tags, codes and store
// profile. The channel half reads them for a shopper: every read starts from the
// site and never reaches a row another site owns, and every price is the one the
// site's pricelist gives, worked out here. No route accepts a price.
//
// A listing is visible when it is active, its template is active and for sale,
// and at least one of its variants is active and in the site's catalogue
// (`CatalogItem`, the same row the cart checks). Everything else is a 404.

import { asc, defineFn, deleteFrom, eq, from, inArray } from '@ketvietlab/ketjs'
import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import { VARIANT_PRICE_EFFECTS, variantSalePrice } from '../product/variant/price.ts'
import { functions as pricingFunctions } from '../pricing/functions.ts'
import { priceFor } from '../pricing/base-price.ts'
import { canManageStructure } from '../website/access.ts'
import { retailSite } from './functions.ts'

type Issue = { field: string; code: string; messageKey: string }
const problem = (field: string, code: string): Issue => ({
  field,
  code,
  messageKey: `website_retail.error.${code}`,
})
const failure = (...errors: Issue[]) => ({ ok: false as const, errors })

/** Lowercase ASCII words joined by single hyphens: the shape every slug keeps for life. */
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_SLUG = 160
const slugOf = (value: unknown): string | null => {
  const slug = String(value ?? '').trim()
  return slug.length <= MAX_SLUG && SLUG.test(slug) ? slug : null
}
const text = (value: unknown, max: number): string | null => {
  const trimmed = String(value ?? '').trim()
  return trimmed ? trimmed.slice(0, max) : null
}
const position = (value: unknown): number => Math.min(Math.max(Number(value ?? 0) || 0, 0), 1_000_000)

/** Accents and case dropped, so "Cherry vàng" matches a search for "cherry vang". */
export const folded = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

const manageable = async (ctx: Ctx, siteId: unknown) => {
  if (!(await retailSite(ctx, siteId))) return failure(problem('siteId', 'invalidSite'))
  if (!(await canManageStructure(ctx, siteId)))
    return { ok: false as const, errors: [{ field: 'siteId', message: 'website.error.forbidden' }] }
  return null
}

/** A slug is the site's: the same slug on another site, or on another kind of page, is not a clash. */
const slugClash = async (ctx: Ctx, model: string, siteId: unknown, slug: string, id: unknown) =>
  (await ctx.db.select(model, { siteId, slug })).some((row) => row.id !== id)

const ownedElsewhere = (existing: Row | undefined, siteId: unknown) =>
  existing !== undefined && existing.siteId !== siteId

const immutable = () => ({
  ok: false as const,
  errors: [{ field: 'id', message: 'website.error.immutableOwnership' }],
})

const upsert = async (ctx: Ctx, model: string, existing: Row | undefined, row: Row) => {
  if (existing) await ctx.db.update(model, { id: row.id }, row)
  else await ctx.db.insert(model, row)
}

const httpsUrl = (value: unknown): string | null => {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/
type PhoneRule = { start: string; end: string; phone: string; label: string | null }
const phoneSchedule = (value: unknown): PhoneRule[] | null => {
  if (value == null) return []
  if (!Array.isArray(value) || value.length > 24) return null
  const rules: PhoneRule[] = []
  for (const entry of value) {
    const rule = (entry ?? {}) as Record<string, unknown>
    const phone = text(rule.phone, 40)
    if (!phone || !CLOCK.test(String(rule.start)) || !CLOCK.test(String(rule.end))) return null
    rules.push({ start: String(rule.start), end: String(rule.end), phone, label: text(rule.label, 80) })
  }
  return rules
}

const minutesIn = (timeZone: string | null, now: Date): number => {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone ?? 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now)
    const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
    return part('hour') * 60 + part('minute')
  } catch {
    return now.getUTCHours() * 60 + now.getUTCMinutes()
  }
}
const clock = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5))
/** The number a shopper should ring now; a window may run past midnight. */
const activePhone = (rules: PhoneRule[], fallback: string | null, timeZone: string | null, now: Date) => {
  const current = minutesIn(timeZone, now)
  for (const rule of rules) {
    const start = clock(rule.start)
    const end = clock(rule.end)
    const inside = start <= end ? current >= start && current < end : current >= start || current < end
    if (inside) return rule.phone
  }
  return fallback
}

const fileUrl = (attachmentId: unknown) =>
  attachmentId ? `/files/${encodeURIComponent(String(attachmentId))}` : null

// ---------------------------------------------------------------------------
// What a site sells: the listings a shopper may reach, with their variants.
// ---------------------------------------------------------------------------

type Entry = { listing: Row; template: Row; variants: Row[] }

/**
 * The visible entries among `listings`, variants in catalogue order.
 *
 * One pass over each table, whatever the number of listings, so the list, the
 * sitemap and the detail page apply the same rule without each restating it.
 */
const visibleEntries = async (ctx: Ctx, siteId: unknown, listings: Row[]): Promise<Entry[]> => {
  if (!listings.length) return []
  const Template = ctx.table('product.Template')
  const templates = await ctx.db.all(
    from(Template).where(
      inArray(
        Template.id,
        listings.map((listing) => listing.templateId),
      ),
      eq(Template.active, true),
      eq(Template.saleOk, true),
    ),
  )
  if (!templates.length) return []
  const Product = ctx.table('product.Product')
  const products = await ctx.db.all(
    from(Product).where(
      inArray(
        Product.templateId,
        templates.map((template) => template.id),
      ),
      eq(Product.active, true),
    ),
  )
  const Catalog = ctx.table('website_retail.CatalogItem')
  const items = products.length
    ? await ctx.db.all(
        from(Catalog)
          .where(
            eq(Catalog.siteId, siteId),
            eq(Catalog.active, true),
            inArray(
              Catalog.productId,
              products.map((product) => product.id),
            ),
          )
          .orderBy(asc(Catalog.position), asc(Catalog.id)),
      )
    : []
  const productById = new Map(products.map((product) => [String(product.id), product]))
  const variantsByTemplate = new Map<string, Row[]>()
  for (const item of items) {
    const product = productById.get(String(item.productId))
    if (!product) continue
    const list = variantsByTemplate.get(String(product.templateId)) ?? []
    list.push({ ...product, soldOut: item.soldOut === true })
    variantsByTemplate.set(String(product.templateId), list)
  }
  const templateById = new Map(templates.map((template) => [String(template.id), template]))
  const entries: Entry[] = []
  for (const listing of listings) {
    const template = templateById.get(String(listing.templateId))
    const variants = template ? variantsByTemplate.get(String(template.id)) : undefined
    if (template && variants?.length) entries.push({ listing, template, variants })
  }
  return entries
}

/** An image a staff member points an aisle or a tag at must be an image this company stores. */
const imageMissing = async (ctx: Ctx, ...ids: unknown[]): Promise<boolean> => {
  for (const id of ids) {
    if (id == null) continue
    const attachment = (await ctx.db.select('storage.Attachment', { id }))[0]
    if (!attachment || !String(attachment.mimetype ?? '').startsWith('image/')) return true
  }
  return false
}

/** The latest of several timestamps, as an ISO string; null when none is set. */
const latestOf = (...values: unknown[]): string | null => {
  let latest: string | null = null
  for (const value of values) {
    if (value == null) continue
    const time = new Date(value as string)
    if (Number.isNaN(time.getTime())) continue
    const iso = time.toISOString()
    if (!latest || iso > latest) latest = iso
  }
  return latest
}

const activeListings = (ctx: Ctx, siteId: unknown) => {
  const Listing = ctx.table('website_retail.Listing')
  return ctx.db.all(
    from(Listing)
      .where(eq(Listing.siteId, siteId), eq(Listing.active, true))
      .orderBy(asc(Listing.position), asc(Listing.id)),
  )
}

const activeCategories = async (ctx: Ctx, siteId: unknown): Promise<Row[]> => {
  const Category = ctx.table('website_retail.SiteCategory')
  const rows = await ctx.db.all(
    from(Category)
      .where(eq(Category.siteId, siteId), eq(Category.active, true))
      .orderBy(asc(Category.position), asc(Category.name), asc(Category.id)),
  )
  // A child of an inactive aisle is out of reach too, so drop every row whose chain breaks.
  const byId = new Map(rows.map((row) => [String(row.id), row]))
  const reachable = (row: Row, seen = new Set<string>()): boolean => {
    if (row.parentId == null) return true
    if (seen.has(String(row.id))) return false
    seen.add(String(row.id))
    const parent = byId.get(String(row.parentId))
    return parent !== undefined && reachable(parent, seen)
  }
  return rows.filter((row) => reachable(row))
}

const activeTags = async (ctx: Ctx, siteId: unknown): Promise<Row[]> => {
  const SiteTag = ctx.table('website_retail.SiteTag')
  const rows = await ctx.db.all(
    from(SiteTag)
      .where(eq(SiteTag.siteId, siteId), eq(SiteTag.active, true))
      .orderBy(asc(SiteTag.position), asc(SiteTag.id)),
  )
  if (!rows.length) return []
  const Tag = ctx.table('product.Tag')
  const tags = await ctx.db.all(
    from(Tag).where(
      inArray(
        Tag.id,
        rows.map((row) => row.tagId),
      ),
      eq(Tag.active, true),
    ),
  )
  const tagById = new Map(tags.map((tag) => [String(tag.id), tag]))
  return rows
    .filter((row) => tagById.has(String(row.tagId)))
    .map((row) => ({ ...row, tag: tagById.get(String(row.tagId)) }))
}

const tagView = (row: Row) => ({
  id: String(row.id),
  slug: String(row.slug),
  name: String((row.tag as Row).name),
  description: row.description ?? null,
  image: row.imageId ? { url: fileUrl(row.imageId) } : null,
  coverImage: row.coverImageId ? { url: fileUrl(row.coverImageId) } : null,
  shop: row.shop === true,
  position: Number(row.position ?? 0),
  updatedAt: row.updatedAt ?? null,
})

const categoryView = (row: Row, bySlugParent: Map<string, Row>) => ({
  id: String(row.id),
  slug: String(row.slug),
  name: String(row.name),
  description: row.description ?? null,
  parentSlug: row.parentId != null ? (bySlugParent.get(String(row.parentId))?.slug ?? null) : null,
  image: row.imageId ? { url: fileUrl(row.imageId) } : null,
  position: Number(row.position ?? 0),
  updatedAt: row.updatedAt ?? null,
})

/** The aisle and every aisle below it. */
const subtree = (categories: Row[], rootId: unknown): Set<string> => {
  const children = new Map<string, Row[]>()
  for (const row of categories) {
    if (row.parentId == null) continue
    const list = children.get(String(row.parentId)) ?? []
    list.push(row)
    children.set(String(row.parentId), list)
  }
  const ids = new Set<string>()
  const walk = (id: string) => {
    if (ids.has(id)) return
    ids.add(id)
    for (const child of children.get(id) ?? []) walk(String(child.id))
  }
  walk(String(rootId))
  return ids
}

// ---------------------------------------------------------------------------
// Prices: the site's pricelist, worked out the way checkout works it out.
// ---------------------------------------------------------------------------

const PRICE_EFFECTS = [
  'read:website_retail.StoreSettings',
  'read:pricing.Pricelist',
  'read:pricing.PricelistItem',
  ...VARIANT_PRICE_EFFECTS,
  'read:product.Category',
  'read:product.Cost',
  'read:uom.Unit',
  ...(pricingFunctions.priceFor?.effects ?? []),
]

const pricelistOf = async (ctx: Ctx, siteId: unknown): Promise<Row | null> =>
  (await ctx.db.select('website_retail.StoreSettings', { siteId, active: true }))[0] ?? null

/**
 * The variant's own price and what the site sells one unit for.
 *
 * `listPrice` is the variant before any pricelist; `price` is after the site's
 * pricelist, so a promotion shows as `price` below `listPrice`. A site with no
 * pricelist, or a pricelist with no rule for the variant, sells at `listPrice`.
 */
/**
 * The variant's list price and its price under the site's pricelist, one unit in the
 * product's own unit. The rows are already in hand, so the pricelist is asked directly
 * rather than through `pricing.priceFor`, which would read them again for every variant.
 */
const pricesOf = async (ctx: Ctx, settings: Row | null, product: Row, template: Row) => {
  const listPrice = await variantSalePrice(ctx, product, template)
  if (!settings?.pricelistId) return { listPrice, price: listPrice }
  // A site unit cannot be turned into the unit of a product that has none, so that product sells
  // at its list price. With neither unit there is nothing to convert: one is one.
  if (!template.uomId && settings.defaultUomId) return { listPrice, price: listPrice }
  try {
    const priced = await priceFor(
      ctx,
      String(settings.pricelistId),
      product,
      template,
      1,
      new Date().toISOString(),
      new Set(),
    )
    return { listPrice, price: String(priced.price) }
  } catch (error) {
    // The page still shows the product, at its list price, and the fault is left for a person.
    ctx.log.warn('website_retail.price_failed', {
      pricelist: String(settings.pricelistId),
      product: String(product.id),
      error: error instanceof Error ? error.message : String(error),
    })
    return { listPrice, price: listPrice }
  }
}

/** Smaller first, compared as decimals rather than as floating point. */
const compareAmounts = (left: string, right: string): number => {
  const [li = '0', lf = ''] = left.split('.')
  const [ri = '0', rf = ''] = right.split('.')
  if (li.length !== ri.length) return li.length - ri.length
  if (li !== ri) return li < ri ? -1 : 1
  const width = Math.max(lf.length, rf.length)
  const a = lf.padEnd(width, '0')
  const b = rf.padEnd(width, '0')
  return a === b ? 0 : a < b ? -1 : 1
}

// ---------------------------------------------------------------------------
// A site's own spelling of product codes.
// ---------------------------------------------------------------------------

export type CodeAlias = { from: string; to: string }

/** `{}`/null clears the alias; `false` is an alias that cannot be stored. */
export const codeAliasOf = (value: unknown): CodeAlias | null | false => {
  if (value == null) return null
  if (typeof value !== 'object' || Array.isArray(value)) return false
  const entry = value as Record<string, unknown>
  if (entry.from == null && entry.to == null) return null
  const letters = /^[A-Za-z]{1,8}$/
  if (typeof entry.from !== 'string' || typeof entry.to !== 'string') return false
  if (!letters.test(entry.from) || !letters.test(entry.to) || entry.from === entry.to) return false
  return { from: entry.from, to: entry.to }
}

/**
 * The name as the site prints it: `from` standing as its own word and followed by
 * a digit becomes `to` ("Box AB12" → "Box CD12"); "ABC12" and "XAB12" stay.
 */
export const aliasedName = (name: unknown, alias: CodeAlias | null): string => {
  const value = String(name ?? '')
  if (!alias) return value
  return value.replace(new RegExp(`(?<![0-9A-Za-z])${alias.from}(?=[0-9])`, 'g'), alias.to)
}

const aliasFor = async (ctx: Ctx, siteId: unknown): Promise<CodeAlias | null> => {
  const profile = (await ctx.db.select('website_retail.StoreProfile', { siteId }))[0]
  return codeAliasOf(profile?.codeAlias) || null
}

/** Entries with none of the hidden tags; an aisle drops these from its own listing. */
const withoutHidden = async (ctx: Ctx, entries: Entry[], hidden: unknown): Promise<Entry[]> => {
  const ids = new Set(Array.isArray(hidden) ? hidden.map(String) : [])
  if (!ids.size || !entries.length) return entries
  const TemplateTag = ctx.table('product.TemplateTag')
  const links = await ctx.db.all(
    from(TemplateTag).where(
      inArray(
        TemplateTag.templateId,
        entries.map((entry) => entry.template.id),
      ),
      inArray(TemplateTag.tagId, [...ids]),
    ),
  )
  const hiddenTemplates = new Set(links.map((link) => String(link.templateId)))
  return entries.filter((entry) => !hiddenTemplates.has(String(entry.template.id)))
}

// ---------------------------------------------------------------------------
// Shaping entries for the shopper.
// ---------------------------------------------------------------------------

type Shaping = {
  settings: Row | null
  alias: CodeAlias | null
  codes: Map<string, string>
  units: Map<string, Row>
  values: Map<string, Array<{ attribute: string; value: string }>>
  media: Row[]
  tags: Map<string, Array<{ slug: string; name: string }>>
  categories: Map<string, string[]>
}

const shapingFor = async (ctx: Ctx, siteId: unknown, entries: Entry[], detail: boolean): Promise<Shaping> => {
  const productIds = entries.flatMap((entry) => entry.variants.map((variant) => variant.id))
  const templateIds = entries.map((entry) => entry.template.id)
  const listingIds = entries.map((entry) => entry.listing.id)
  const settings = await pricelistOf(ctx, siteId)
  const alias = await aliasFor(ctx, siteId)

  const Code = ctx.table('website_retail.DisplayCode')
  const codes = new Map(
    (productIds.length
      ? await ctx.db.all(from(Code).where(eq(Code.siteId, siteId), inArray(Code.productId, productIds)))
      : []
    ).map((row) => [String(row.productId), String(row.code)]),
  )

  const unitIds = [...new Set(entries.map((entry) => entry.template.uomId).filter((id) => id != null))]
  const Unit = ctx.table('uom.Unit')
  const units = new Map(
    (unitIds.length ? await ctx.db.all(from(Unit).where(inArray(Unit.id, unitIds))) : []).map((row) => [
      String(row.id),
      row,
    ]),
  )

  // Variant attributes: ProductValue → TemplateAttributeValue → AttributeValue → Attribute.
  const values = new Map<string, Array<{ attribute: string; value: string }>>()
  if (productIds.length) {
    const Link = ctx.table('product.ProductValue')
    const links = await ctx.db.all(from(Link).where(inArray(Link.productId, productIds)))
    if (links.length) {
      const TemplateValue = ctx.table('product.TemplateAttributeValue')
      const templateValues = await ctx.db.all(
        from(TemplateValue).where(
          inArray(
            TemplateValue.id,
            links.map((link) => link.templateAttributeValueId),
          ),
        ),
      )
      const Value = ctx.table('product.AttributeValue')
      const valueRows = templateValues.length
        ? await ctx.db.all(
            from(Value).where(
              inArray(
                Value.id,
                templateValues.map((row) => row.valueId),
              ),
            ),
          )
        : []
      const Attribute = ctx.table('product.Attribute')
      const attributes = valueRows.length
        ? await ctx.db.all(
            from(Attribute).where(
              inArray(
                Attribute.id,
                valueRows.map((row) => row.attributeId),
              ),
            ),
          )
        : []
      const templateValueById = new Map(templateValues.map((row) => [String(row.id), row]))
      const valueById = new Map(valueRows.map((row) => [String(row.id), row]))
      const attributeById = new Map(attributes.map((row) => [String(row.id), row]))
      const ordered = links
        .map((link) => {
          const value = valueById.get(
            String(templateValueById.get(String(link.templateAttributeValueId))?.valueId),
          )
          const attribute = value ? attributeById.get(String(value.attributeId)) : undefined
          return value && attribute ? { productId: String(link.productId), value, attribute } : null
        })
        .filter((row) => row !== null)
        .sort(
          (a, b) =>
            Number(a.attribute.sequence ?? 0) - Number(b.attribute.sequence ?? 0) ||
            String(a.attribute.id).localeCompare(String(b.attribute.id)),
        )
      for (const row of ordered) {
        const list = values.get(row.productId) ?? []
        list.push({ attribute: String(row.attribute.name), value: String(row.value.name) })
        values.set(row.productId, list)
      }
    }
  }

  // Images: every one on the detail page, the first of each listing on a card.
  const Media = ctx.table('product_media.Media')
  const media = templateIds.length
    ? await ctx.db.all(
        from(Media).where(inArray(Media.templateId, templateIds)).orderBy(asc(Media.sequence), asc(Media.id)),
      )
    : []
  if (detail && productIds.length) {
    const byVariant = await ctx.db.all(
      from(Media).where(inArray(Media.productId, productIds)).orderBy(asc(Media.sequence), asc(Media.id)),
    )
    const seen = new Set(media.map((row) => String(row.id)))
    for (const row of byVariant) if (!seen.has(String(row.id))) media.push(row)
  }

  const tags = new Map<string, Array<{ slug: string; name: string }>>()
  const siteTags = await activeTags(ctx, siteId)
  if (siteTags.length && templateIds.length) {
    const TemplateTag = ctx.table('product.TemplateTag')
    const links = await ctx.db.all(
      from(TemplateTag)
        .where(inArray(TemplateTag.templateId, templateIds))
        .orderBy(asc(TemplateTag.sequence), asc(TemplateTag.id)),
    )
    const byTag = new Map(siteTags.map((row) => [String(row.tagId), row]))
    for (const link of links) {
      const row = byTag.get(String(link.tagId))
      if (!row) continue
      const list = tags.get(String(link.templateId)) ?? []
      list.push({ slug: String(row.slug), name: String((row.tag as Row).name) })
      tags.set(String(link.templateId), list)
    }
  }

  const categories = new Map<string, string[]>()
  if (listingIds.length) {
    const reachable = await activeCategories(ctx, siteId)
    const slugById = new Map(reachable.map((row) => [String(row.id), String(row.slug)]))
    const Membership = ctx.table('website_retail.SiteCategoryListing')
    const memberships = await ctx.db.all(
      from(Membership)
        .where(eq(Membership.siteId, siteId), inArray(Membership.listingId, listingIds))
        .orderBy(asc(Membership.position), asc(Membership.id)),
    )
    for (const row of memberships) {
      const slug = slugById.get(String(row.categoryId))
      if (!slug) continue
      const list = categories.get(String(row.listingId)) ?? []
      list.push(slug)
      categories.set(String(row.listingId), list)
    }
  }
  return { settings, alias, codes, units, values, media, tags, categories }
}

const imageView = (row: Row) => ({
  url: fileUrl(row.attachmentId),
  alt: row.alt ?? null,
  primary: row.primary === true,
  variantId: row.productId != null ? String(row.productId) : null,
})

const variantName = (template: Row, attributes: Array<{ value: string }>, alias: CodeAlias | null) =>
  attributes.length ? attributes.map((entry) => entry.value).join(' / ') : aliasedName(template.name, alias)

const entryView = async (ctx: Ctx, entry: Entry, shaping: Shaping, detail: boolean) => {
  const { listing, template } = entry
  const variants = []
  for (const product of entry.variants) {
    const attributes = shaping.values.get(String(product.id)) ?? []
    const prices = await pricesOf(ctx, shaping.settings, product, template)
    variants.push({
      id: String(product.id),
      name: variantName(template, attributes, shaping.alias),
      // What the site prints; the internal code when the site has not chosen one.
      code: shaping.codes.get(String(product.id)) ?? product.defaultCode ?? null,
      defaultCode: product.defaultCode ?? null,
      barcode: detail ? (product.barcode ?? null) : undefined,
      attributes,
      listPrice: prices.listPrice,
      price: prices.price,
      inStock: product.soldOut !== true,
    })
  }
  const cheapest = variants.reduce((best, variant) =>
    compareAmounts(variant.price, best.price) < 0 ? variant : best,
  )
  const unit = template.uomId != null ? shaping.units.get(String(template.uomId)) : undefined
  const images = shaping.media.filter(
    (row) =>
      String(row.templateId) === String(template.id) ||
      (row.productId != null &&
        entry.variants.some((variant) => String(variant.id) === String(row.productId))),
  )
  const primary = images.find((row) => row.primary === true) ?? images[0]
  return {
    id: String(listing.id),
    templateId: String(template.id),
    slug: String(listing.slug),
    name: aliasedName(template.name, shaping.alias),
    featured: listing.featured === true,
    unit: unit ? { id: String(unit.id), name: String(unit.name) } : null,
    compareAtPrice: template.compareAtPrice != null ? String(template.compareAtPrice) : null,
    price: cheapest.price,
    listPrice: cheapest.listPrice,
    defaultVariantId: variants[0]!.id,
    // Sold out only when every variant the site sells is.
    inStock: variants.some((variant) => variant.inStock),
    primaryImage: primary ? imageView(primary) : null,
    tags: shaping.tags.get(String(template.id)) ?? [],
    categories: shaping.categories.get(String(listing.id)) ?? [],
    variants,
    ...(detail
      ? {
          description: template.description ?? null,
          origin: template.origin ?? null,
          metaTitle: listing.metaTitle ?? null,
          metaDescription: listing.metaDescription ?? null,
          images: images.map(imageView),
        }
      : {}),
    updatedAt: listing.updatedAt ?? null,
  }
}

const SORTS = ['position', 'price_asc', 'price_desc', 'name_asc', 'name_desc', 'newest'] as const
type Sort = (typeof SORTS)[number]
export const sortOf = (value: unknown): Sort | null => {
  const raw = String(value ?? '').trim()
  if (!raw) return 'position'
  return (SORTS as readonly string[]).includes(raw) ? (raw as Sort) : null
}

const fromPrice = async (ctx: Ctx, entry: Entry): Promise<string> => {
  let best: string | null = null
  for (const variant of entry.variants) {
    const price = await variantSalePrice(ctx, variant, entry.template)
    if (best === null || compareAmounts(price, best) < 0) best = price
  }
  return best ?? '0'
}

const amountOf = (value: unknown): string | null => {
  const raw = String(value ?? '').trim()
  return /^\d{1,15}(?:\.\d{1,6})?$/.test(raw) ? raw : null
}

// ---------------------------------------------------------------------------
// Effects.
// ---------------------------------------------------------------------------

const READ_EFFECTS = [
  'read:website.Site',
  'read:website_retail.Listing',
  'read:website_retail.CatalogItem',
  'read:website_retail.DisplayCode',
  'read:website_retail.SiteCategory',
  'read:website_retail.SiteCategoryListing',
  'read:website_retail.SiteTag',
  'read:website_retail.StoreProfile',
  'read:product.Template',
  'read:product.Product',
  'read:product.Tag',
  'read:product.TemplateTag',
  'read:product.ProductValue',
  'read:product.TemplateAttributeValue',
  'read:product.AttributeValue',
  'read:product.Attribute',
  'read:product_media.Media',
  ...PRICE_EFFECTS,
]
const effects = (...lists: string[][]) => [...new Set(lists.flat())]
const MANAGE_EFFECTS = ['read:website.Site', 'read:website.SiteMember']

export const catalogFunctions: Record<string, FnSpec> = {
  // -------------------------------------------------------------------------
  // Staff: what a site shows.
  // -------------------------------------------------------------------------

  saveStoreProfile: defineFn({
    input: {
      id: 'id',
      siteId: 'id',
      displayName: 'text?',
      legalName: 'text?',
      taxId: 'text?',
      contactPhone: 'text?',
      contactPhoneSchedule: 'json?',
      contactEmail: 'text?',
      address: 'text?',
      businessHours: 'text?',
      socialLinks: 'json?',
      timeZone: 'text?',
      codeAlias: 'json?',
    },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: [...MANAGE_EFFECTS, 'read:website_retail.StoreProfile', 'write:website_retail.StoreProfile'],
    idempotent: true,
    agent: true,
    handler: async (ctx: Ctx, args) => {
      const denied = await manageable(ctx, args.siteId)
      if (denied) return denied
      const schedule = phoneSchedule(args.contactPhoneSchedule)
      if (!schedule) return failure(problem('contactPhoneSchedule', 'invalidPhoneSchedule'))
      const links: Record<string, string> = {}
      const rawLinks = (args.socialLinks ?? {}) as Record<string, unknown>
      if (typeof rawLinks !== 'object' || Array.isArray(rawLinks))
        return failure(problem('socialLinks', 'invalidLink'))
      for (const [network, value] of Object.entries(rawLinks)) {
        if (!/^[a-z][a-z0-9_]{0,31}$/.test(network)) return failure(problem('socialLinks', 'invalidLink'))
        if (value == null || value === '') continue
        const url = httpsUrl(value)
        if (!url) return failure(problem('socialLinks', 'invalidLink'))
        links[network] = url
      }
      const timeZone = text(args.timeZone, 64)
      if (timeZone) {
        try {
          new Intl.DateTimeFormat('en', { timeZone })
        } catch {
          return failure(problem('timeZone', 'invalidTimeZone'))
        }
      }
      const codeAlias = codeAliasOf(args.codeAlias)
      if (codeAlias === false) return failure(problem('codeAlias', 'invalidCodeAlias'))
      const existing = (await ctx.db.select('website_retail.StoreProfile', { id: args.id }))[0]
      if (ownedElsewhere(existing, args.siteId)) return immutable()
      const other = (await ctx.db.select('website_retail.StoreProfile', { siteId: args.siteId })).find(
        (row) => row.id !== args.id,
      )
      if (other) return immutable()
      await upsert(ctx, 'website_retail.StoreProfile', existing, {
        id: args.id,
        siteId: args.siteId,
        displayName: text(args.displayName, 200),
        legalName: text(args.legalName, 200),
        taxId: text(args.taxId, 40),
        contactPhone: text(args.contactPhone, 40),
        contactPhoneSchedule: schedule,
        contactEmail: text(args.contactEmail, 200),
        address: text(args.address, 500),
        businessHours: text(args.businessHours, 200),
        socialLinks: links,
        timeZone,
        codeAlias,
      })
      return { ok: true, id: args.id }
    },
  }),

  saveListing: defineFn({
    input: {
      id: 'id',
      siteId: 'id',
      templateId: 'id',
      slug: 'text',
      position: 'int?',
      featured: 'bool?',
      metaTitle: 'text?',
      metaDescription: 'text?',
      active: 'bool?',
      /** When given, replaces the aisles the listing sits in, in this order. */
      categoryIds: 'json?',
    },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: [
      ...MANAGE_EFFECTS,
      'read:website_retail.Listing',
      'write:website_retail.Listing',
      'read:website_retail.SiteCategory',
      'read:website_retail.SiteCategoryListing',
      'write:website_retail.SiteCategoryListing',
      'read:product.Template',
    ],
    idempotent: true,
    agent: true,
    handler: async (ctx: Ctx, args) => {
      const denied = await manageable(ctx, args.siteId)
      if (denied) return denied
      const slug = slugOf(args.slug)
      if (!slug) return failure(problem('slug', 'invalidSlug'))
      const template = (await ctx.db.select('product.Template', { id: args.templateId }))[0]
      if (!template) return failure(problem('templateId', 'productUnavailable'))
      const existing = (await ctx.db.select('website_retail.Listing', { id: args.id }))[0]
      if (ownedElsewhere(existing, args.siteId)) return immutable()
      if (await slugClash(ctx, 'website_retail.Listing', args.siteId, slug, args.id))
        return failure(problem('slug', 'slugTaken'))
      const twin = (
        await ctx.db.select('website_retail.Listing', { siteId: args.siteId, templateId: args.templateId })
      ).find((row) => row.id !== args.id)
      if (twin) return failure(problem('templateId', 'duplicateProduct'))
      let categoryIds: string[] | null = null
      if (args.categoryIds != null) {
        if (!Array.isArray(args.categoryIds) || args.categoryIds.length > 50)
          return failure(problem('categoryIds', 'categoryUnavailable'))
        categoryIds = [...new Set(args.categoryIds.map(String))]
        for (const categoryId of categoryIds) {
          const category = (await ctx.db.select('website_retail.SiteCategory', { id: categoryId }))[0]
          if (category?.siteId !== args.siteId) return failure(problem('categoryIds', 'categoryUnavailable'))
        }
      }
      await upsert(ctx, 'website_retail.Listing', existing, {
        id: args.id,
        siteId: args.siteId,
        templateId: args.templateId,
        slug,
        position: position(args.position),
        featured: args.featured === true,
        metaTitle: text(args.metaTitle, 200),
        metaDescription: text(args.metaDescription, 500),
        active: args.active !== false,
      })
      if (categoryIds) {
        const Membership = ctx.table('website_retail.SiteCategoryListing')
        // An aisle the listing stays in keeps the place staff gave it there.
        const placed = new Map(
          (await ctx.db.select('website_retail.SiteCategoryListing', { listingId: args.id })).map((row) => [
            String(row.categoryId),
            row.placement ?? null,
          ]),
        )
        await ctx.db.del(deleteFrom(Membership).where(eq(Membership.listingId, args.id)))
        for (const [index, categoryId] of categoryIds.entries())
          await ctx.db.insert('website_retail.SiteCategoryListing', {
            id: `${args.id}:${categoryId}`,
            siteId: args.siteId,
            categoryId,
            listingId: args.id,
            position: index,
            placement: placed.get(categoryId) ?? null,
          })
      }
      return { ok: true, id: args.id }
    },
  }),

  /** Puts an aisle's listings in this order; listings left out fall back to their own position. */
  saveCategoryOrder: defineFn({
    input: { siteId: 'id', categoryId: 'id', listingIds: 'json' },
    output: { ok: 'bool', errors: 'json?' },
    effects: [
      ...MANAGE_EFFECTS,
      'read:website_retail.SiteCategory',
      'read:website_retail.SiteCategoryListing',
      'write:website_retail.SiteCategoryListing',
    ],
    idempotent: true,
    agent: true,
    handler: async (ctx: Ctx, args) => {
      const denied = await manageable(ctx, args.siteId)
      if (denied) return denied
      const category = (await ctx.db.select('website_retail.SiteCategory', { id: args.categoryId }))[0]
      if (category?.siteId !== args.siteId) return failure(problem('categoryId', 'categoryUnavailable'))
      if (!Array.isArray(args.listingIds) || args.listingIds.length > 5000)
        return failure(problem('listingIds', 'productUnavailable'))
      const order = [...new Set(args.listingIds.map(String))]
      const memberships = await ctx.db.select('website_retail.SiteCategoryListing', {
        siteId: args.siteId,
        categoryId: args.categoryId,
      })
      const byListing = new Map(memberships.map((row) => [String(row.listingId), row]))
      if (order.some((listingId) => !byListing.has(listingId)))
        return failure(problem('listingIds', 'productUnavailable'))
      const placeOf = new Map(order.map((listingId, index) => [listingId, (index + 1) * 10]))
      for (const row of memberships) {
        const placement = placeOf.get(String(row.listingId)) ?? null
        if ((row.placement ?? null) !== placement)
          await ctx.db.update('website_retail.SiteCategoryListing', { id: row.id }, { placement })
      }
      return { ok: true }
    },
  }),

  saveSiteCategory: defineFn({
    input: {
      id: 'id',
      siteId: 'id',
      parentId: 'id?',
      name: 'text',
      slug: 'text',
      description: 'text?',
      imageId: 'id?',
      position: 'int?',
      active: 'bool?',
      hiddenTagIds: 'json?',
    },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: [
      ...MANAGE_EFFECTS,
      'read:website_retail.SiteCategory',
      'write:website_retail.SiteCategory',
      'read:product.Tag',
      'read:storage.Attachment',
    ],
    idempotent: true,
    agent: true,
    handler: async (ctx: Ctx, args) => {
      const denied = await manageable(ctx, args.siteId)
      if (denied) return denied
      const name = text(args.name, 200)
      if (!name) return failure(problem('name', 'invalidName'))
      const slug = slugOf(args.slug)
      if (!slug) return failure(problem('slug', 'invalidSlug'))
      const existing = (await ctx.db.select('website_retail.SiteCategory', { id: args.id }))[0]
      if (ownedElsewhere(existing, args.siteId)) return immutable()
      if (await slugClash(ctx, 'website_retail.SiteCategory', args.siteId, slug, args.id))
        return failure(problem('slug', 'slugTaken'))
      if (args.parentId != null) {
        // Walk up from the new parent: meeting this aisle on the way would close a loop.
        let cursor: unknown = args.parentId
        for (let depth = 0; cursor != null; depth++) {
          if (String(cursor) === String(args.id) || depth > 32)
            return failure(problem('parentId', 'categoryUnavailable'))
          const parent = (await ctx.db.select('website_retail.SiteCategory', { id: cursor }))[0]
          if (parent?.siteId !== args.siteId) return failure(problem('parentId', 'categoryUnavailable'))
          cursor = parent.parentId
        }
      }
      if (await imageMissing(ctx, args.imageId)) return failure(problem('imageId', 'imageUnavailable'))
      let hiddenTagIds: string[] = []
      if (args.hiddenTagIds != null) {
        if (!Array.isArray(args.hiddenTagIds) || args.hiddenTagIds.length > 50)
          return failure(problem('hiddenTagIds', 'tagUnavailable'))
        hiddenTagIds = [...new Set(args.hiddenTagIds.map(String))]
        for (const tagId of hiddenTagIds)
          if (!(await ctx.db.select('product.Tag', { id: tagId }))[0])
            return failure(problem('hiddenTagIds', 'tagUnavailable'))
      }
      await upsert(ctx, 'website_retail.SiteCategory', existing, {
        id: args.id,
        siteId: args.siteId,
        parentId: args.parentId ?? null,
        name,
        slug,
        description: text(args.description, 2000),
        imageId: args.imageId ?? null,
        position: position(args.position),
        active: args.active !== false,
        hiddenTagIds,
      })
      return { ok: true, id: args.id }
    },
  }),

  saveSiteTag: defineFn({
    input: {
      id: 'id',
      siteId: 'id',
      tagId: 'id',
      slug: 'text',
      description: 'text?',
      imageId: 'id?',
      coverImageId: 'id?',
      shop: 'bool?',
      position: 'int?',
      active: 'bool?',
    },
    output: { ok: 'bool', id: 'id?', errors: 'json?' },
    effects: [
      ...MANAGE_EFFECTS,
      'read:website_retail.SiteTag',
      'write:website_retail.SiteTag',
      'read:product.Tag',
      'read:storage.Attachment',
    ],
    idempotent: true,
    agent: true,
    handler: async (ctx: Ctx, args) => {
      const denied = await manageable(ctx, args.siteId)
      if (denied) return denied
      const slug = slugOf(args.slug)
      if (!slug) return failure(problem('slug', 'invalidSlug'))
      if (!(await ctx.db.select('product.Tag', { id: args.tagId }))[0])
        return failure(problem('tagId', 'tagUnavailable'))
      if (await imageMissing(ctx, args.imageId)) return failure(problem('imageId', 'imageUnavailable'))
      if (await imageMissing(ctx, args.coverImageId))
        return failure(problem('coverImageId', 'imageUnavailable'))
      const existing = (await ctx.db.select('website_retail.SiteTag', { id: args.id }))[0]
      if (ownedElsewhere(existing, args.siteId)) return immutable()
      if (await slugClash(ctx, 'website_retail.SiteTag', args.siteId, slug, args.id))
        return failure(problem('slug', 'slugTaken'))
      const twin = (
        await ctx.db.select('website_retail.SiteTag', { siteId: args.siteId, tagId: args.tagId })
      ).find((row) => row.id !== args.id)
      if (twin) return failure(problem('tagId', 'duplicateTag'))
      await upsert(ctx, 'website_retail.SiteTag', existing, {
        id: args.id,
        siteId: args.siteId,
        tagId: args.tagId,
        slug,
        description: text(args.description, 2000),
        imageId: args.imageId ?? null,
        coverImageId: args.coverImageId ?? null,
        shop: args.shop === true,
        position: position(args.position),
        active: args.active !== false,
      })
      return { ok: true, id: args.id }
    },
  }),

  /** An empty code goes back to printing the internal one. */
  saveDisplayCode: defineFn({
    input: { siteId: 'id', productId: 'id', code: 'text?' },
    output: { ok: 'bool', errors: 'json?' },
    effects: [
      ...MANAGE_EFFECTS,
      'read:website_retail.DisplayCode',
      'write:website_retail.DisplayCode',
      'read:product.Product',
    ],
    idempotent: true,
    agent: true,
    handler: async (ctx: Ctx, args) => {
      const denied = await manageable(ctx, args.siteId)
      if (denied) return denied
      if (!(await ctx.db.select('product.Product', { id: args.productId }))[0])
        return failure(problem('productId', 'productUnavailable'))
      const code = text(args.code, 64)
      const existing = (
        await ctx.db.select('website_retail.DisplayCode', { siteId: args.siteId, productId: args.productId })
      )[0]
      if (!code) {
        if (existing) {
          const Code = ctx.table('website_retail.DisplayCode')
          await ctx.db.del(deleteFrom(Code).where(eq(Code.id, existing.id)))
        }
        return { ok: true }
      }
      await upsert(ctx, 'website_retail.DisplayCode', existing, {
        id: existing?.id ?? `${args.siteId}:${args.productId}`,
        siteId: args.siteId,
        productId: args.productId,
        code,
      })
      return { ok: true }
    },
  }),

  // -------------------------------------------------------------------------
  // Channel: what a shopper reads. Internal, so only the Channel API reaches them.
  // -------------------------------------------------------------------------

  catalogSite: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id' },
    output: { ok: 'bool', site: 'json?', errors: 'json?' },
    effects: [
      'read:website.Site',
      'read:website_retail.StoreProfile',
      'read:website_retail.StoreSettings',
      'read:company.Company',
    ],
    handler: async (ctx: Ctx, args) => {
      const site = await retailSite(ctx, args.siteId)
      if (!site) return failure(problem('siteId', 'invalidSite'))
      const profile = (await ctx.db.select('website_retail.StoreProfile', { siteId: args.siteId }))[0] ?? null
      const settings = await pricelistOf(ctx, args.siteId)
      const company = ctx.scope.company
        ? (await ctx.db.select('company.Company', { id: ctx.scope.company }))[0]
        : null
      const schedule = (phoneSchedule(profile?.contactPhoneSchedule) ?? []) as PhoneRule[]
      const timeZone = (profile?.timeZone as string | null) ?? null
      return {
        ok: true,
        site: {
          siteId: String(site.id),
          name: String(site.name),
          displayName: profile?.displayName ?? site.title ?? site.name,
          defaultLocale: site.defaultLocale ?? null,
          currency: company?.currency ?? null,
          ordering: settings !== null,
          legalName: profile?.legalName ?? null,
          taxId: profile?.taxId ?? null,
          contactPhone: profile?.contactPhone ?? null,
          activeContactPhone: activePhone(
            schedule,
            (profile?.contactPhone as string | null) ?? null,
            timeZone,
            new Date(),
          ),
          contactPhoneSchedule: schedule,
          contactEmail: profile?.contactEmail ?? null,
          address: profile?.address ?? null,
          businessHours: profile?.businessHours ?? null,
          socialLinks: profile?.socialLinks ?? {},
          timeZone,
        },
      }
    },
  }),

  catalogCategories: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id' },
    output: { ok: 'bool', items: 'json?', errors: 'json?' },
    effects: ['read:website.Site', 'read:website_retail.SiteCategory'],
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      const rows = await activeCategories(ctx, args.siteId)
      const byId = new Map(rows.map((row) => [String(row.id), row]))
      type Node = ReturnType<typeof categoryView> & { children: Node[] }
      const nodes = new Map<string, Node>(
        rows.map((row) => [String(row.id), { ...categoryView(row, byId), children: [] }]),
      )
      const roots: Node[] = []
      for (const row of rows) {
        const node = nodes.get(String(row.id))!
        if (row.parentId == null) roots.push(node)
        else nodes.get(String(row.parentId))?.children.push(node)
      }
      return { ok: true, items: roots }
    },
  }),

  catalogCategory: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', slug: 'text' },
    output: { ok: 'bool', category: 'json?', errors: 'json?' },
    effects: effects(READ_EFFECTS),
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      const rows = await activeCategories(ctx, args.siteId)
      const byId = new Map(rows.map((row) => [String(row.id), row]))
      const row = rows.find((candidate) => candidate.slug === args.slug)
      if (!row) return failure(problem('slug', 'categoryUnavailable'))
      const trail = []
      for (let parent = row.parentId != null ? byId.get(String(row.parentId)) : undefined; parent; ) {
        trail.unshift(categoryView(parent, byId))
        parent = parent.parentId != null ? byId.get(String(parent.parentId)) : undefined
      }
      // The tags a shopper can narrow this aisle by: those its visible products carry.
      const ids = subtree(rows, row.id)
      const Membership = ctx.table('website_retail.SiteCategoryListing')
      const memberships = await ctx.db.all(
        from(Membership).where(eq(Membership.siteId, args.siteId), inArray(Membership.categoryId, [...ids])),
      )
      const Listing = ctx.table('website_retail.Listing')
      const listings = memberships.length
        ? await ctx.db.all(
            from(Listing).where(
              eq(Listing.siteId, args.siteId),
              eq(Listing.active, true),
              inArray(Listing.id, [...new Set(memberships.map((m) => m.listingId))]),
            ),
          )
        : []
      const visible = await withoutHidden(
        ctx,
        await visibleEntries(ctx, args.siteId, listings),
        row.hiddenTagIds,
      )
      const templateIds = new Set(visible.map((entry) => String(entry.template.id)))
      const siteTags = await activeTags(ctx, args.siteId)
      const TemplateTag = ctx.table('product.TemplateTag')
      const carried = templateIds.size
        ? new Set(
            (
              await ctx.db.all(from(TemplateTag).where(inArray(TemplateTag.templateId, [...templateIds])))
            ).map((link) => String(link.tagId)),
          )
        : new Set<string>()
      return {
        ok: true,
        category: {
          ...categoryView(row, byId),
          ancestors: trail,
          children: rows
            .filter((child) => String(child.parentId) === String(row.id))
            .map((child) => categoryView(child, byId)),
          productCount: visible.length,
          tags: siteTags.filter((tag) => carried.has(String(tag.tagId))).map(tagView),
        },
      }
    },
  }),

  catalogTags: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', shop: 'bool?' },
    output: { ok: 'bool', items: 'json?', errors: 'json?' },
    effects: ['read:website.Site', 'read:website_retail.SiteTag', 'read:product.Tag'],
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      const rows = await activeTags(ctx, args.siteId)
      return { ok: true, items: rows.filter((row) => args.shop !== true || row.shop === true).map(tagView) }
    },
  }),

  catalogTag: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', slug: 'text' },
    output: { ok: 'bool', tag: 'json?', errors: 'json?' },
    effects: ['read:website.Site', 'read:website_retail.SiteTag', 'read:product.Tag'],
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      const row = (await activeTags(ctx, args.siteId)).find((candidate) => candidate.slug === args.slug)
      return row ? { ok: true, tag: tagView(row) } : failure(problem('slug', 'tagUnavailable'))
    },
  }),

  catalogProducts: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: {
      siteId: 'id',
      category: 'text?',
      tags: 'json?',
      q: 'text?',
      sort: 'text?',
      minPrice: 'text?',
      maxPrice: 'text?',
      featured: 'bool?',
      limit: 'int?',
      offset: 'int?',
    },
    output: { ok: 'bool', items: 'json?', total: 'int?', hasMore: 'bool?', errors: 'json?' },
    effects: effects(READ_EFFECTS),
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      const sort = sortOf(args.sort)
      if (!sort) return failure(problem('sort', 'invalidSort'))
      const minPrice = args.minPrice == null || args.minPrice === '' ? null : amountOf(args.minPrice)
      const maxPrice = args.maxPrice == null || args.maxPrice === '' ? null : amountOf(args.maxPrice)
      if ((args.minPrice && !minPrice) || (args.maxPrice && !maxPrice))
        return failure(problem('minPrice', 'invalidPrice'))
      const limit = Math.min(Math.max(Number(args.limit ?? 24) || 24, 1), 100)
      const offset = Math.min(Math.max(Number(args.offset ?? 0) || 0, 0), 100_000)

      let listings = await activeListings(ctx, args.siteId)
      let hiddenTagIds: unknown = null
      if (args.category) {
        const rows = await activeCategories(ctx, args.siteId)
        const root = rows.find((row) => row.slug === args.category)
        if (!root) return failure(problem('category', 'categoryUnavailable'))
        hiddenTagIds = root.hiddenTagIds
        const ids = subtree(rows, root.id)
        const Membership = ctx.table('website_retail.SiteCategoryListing')
        const memberships = await ctx.db.all(
          from(Membership).where(
            eq(Membership.siteId, args.siteId),
            inArray(Membership.categoryId, [...ids]),
          ),
        )
        // Within an aisle, listings placed there come first in their place, the rest after them
        // in their own order; a listing in several aisles of the subtree keeps its first place.
        const inside = new Set(memberships.map((row) => String(row.listingId)))
        const placeIn = new Map<string, number>()
        for (const row of memberships) {
          if (row.placement == null) continue
          const key = String(row.listingId)
          const place = Number(row.placement)
          if (!placeIn.has(key) || place < placeIn.get(key)!) placeIn.set(key, place)
        }
        const placeOf = (listing: Row) => placeIn.get(String(listing.id)) ?? Number.POSITIVE_INFINITY
        listings = listings
          .filter((listing) => inside.has(String(listing.id)))
          .sort((a, b) => placeOf(a) - placeOf(b))
      }
      if (args.featured === true) listings = listings.filter((listing) => listing.featured === true)
      let entries = await withoutHidden(ctx, await visibleEntries(ctx, args.siteId, listings), hiddenTagIds)

      const tagSlugs = Array.isArray(args.tags) ? [...new Set(args.tags.map(String))].slice(0, 20) : []
      if (tagSlugs.length) {
        const siteTags = await activeTags(ctx, args.siteId)
        const wanted = tagSlugs.map((slug) => siteTags.find((row) => row.slug === slug))
        if (wanted.some((row) => !row)) return failure(problem('tags', 'tagUnavailable'))
        const TemplateTag = ctx.table('product.TemplateTag')
        const links = entries.length
          ? await ctx.db.all(
              from(TemplateTag).where(
                inArray(
                  TemplateTag.templateId,
                  entries.map((entry) => entry.template.id),
                ),
              ),
            )
          : []
        const carried = new Map<string, Set<string>>()
        for (const link of links) {
          const set = carried.get(String(link.templateId)) ?? new Set<string>()
          set.add(String(link.tagId))
          carried.set(String(link.templateId), set)
        }
        // Every tag asked for, so each extra tag narrows rather than widens.
        entries = entries.filter((entry) =>
          wanted.every((row) => carried.get(String(entry.template.id))?.has(String(row!.tagId))),
        )
      }

      const query = folded(args.q)
      const alias = await aliasFor(ctx, args.siteId)
      if (query) {
        const Code = ctx.table('website_retail.DisplayCode')
        const codes = await ctx.db.all(from(Code).where(eq(Code.siteId, args.siteId)))
        const codesByProduct = new Map(codes.map((row) => [String(row.productId), folded(row.code)]))
        entries = entries.filter(
          (entry) =>
            folded(entry.template.name).includes(query) ||
            folded(aliasedName(entry.template.name, alias)).includes(query) ||
            entry.variants.some(
              (variant) =>
                folded(variant.defaultCode).includes(query) ||
                (codesByProduct.get(String(variant.id)) ?? '').includes(query),
            ),
        )
      }

      // Price filters and price order read the variant's own price, which needs no
      // pricelist round trip per product; the card still shows the pricelist price.
      const needsPrice =
        minPrice !== null || maxPrice !== null || sort === 'price_asc' || sort === 'price_desc'
      const priceOf = new Map<string, string>()
      if (needsPrice)
        for (const entry of entries) priceOf.set(String(entry.listing.id), await fromPrice(ctx, entry))
      if (minPrice !== null)
        entries = entries.filter(
          (entry) => compareAmounts(priceOf.get(String(entry.listing.id))!, minPrice) >= 0,
        )
      if (maxPrice !== null)
        entries = entries.filter(
          (entry) => compareAmounts(priceOf.get(String(entry.listing.id))!, maxPrice) <= 0,
        )

      const byId = (a: Entry, b: Entry) => String(a.listing.id).localeCompare(String(b.listing.id))
      const name = (entry: Entry) => folded(aliasedName(entry.template.name, alias))
      const order: Record<Sort, (a: Entry, b: Entry) => number> = {
        position: () => 0,
        price_asc: (a, b) =>
          compareAmounts(priceOf.get(String(a.listing.id))!, priceOf.get(String(b.listing.id))!) ||
          byId(a, b),
        price_desc: (a, b) =>
          compareAmounts(priceOf.get(String(b.listing.id))!, priceOf.get(String(a.listing.id))!) ||
          byId(a, b),
        name_asc: (a, b) => name(a).localeCompare(name(b)) || byId(a, b),
        name_desc: (a, b) => name(b).localeCompare(name(a)) || byId(a, b),
        newest: (a, b) =>
          String(b.listing.createdAt ?? '').localeCompare(String(a.listing.createdAt ?? '')) || byId(a, b),
      }
      if (sort !== 'position') entries = [...entries].sort(order[sort])

      const window = entries.slice(offset, offset + limit)
      const shaping = await shapingFor(ctx, args.siteId, window, false)
      const items = []
      for (const entry of window) items.push(await entryView(ctx, entry, shaping, false))
      return { ok: true, items, total: entries.length, hasMore: offset + limit < entries.length }
    },
  }),

  catalogProduct: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', slug: 'text' },
    output: { ok: 'bool', product: 'json?', errors: 'json?' },
    effects: effects(READ_EFFECTS),
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      const listing = (
        await ctx.db.select('website_retail.Listing', { siteId: args.siteId, slug: args.slug, active: true })
      )[0]
      const entry = listing ? (await visibleEntries(ctx, args.siteId, [listing]))[0] : undefined
      if (!entry) return failure(problem('slug', 'productUnavailable'))
      const shaping = await shapingFor(ctx, args.siteId, [entry], true)
      return { ok: true, product: await entryView(ctx, entry, shaping, true) }
    },
  }),

  /**
   * Every page address the site serves, for a sitemap.
   *
   * Products first, then aisles, then tags, each in its shop order, so a crawl
   * that stops part-way has the pages shoppers reach most.
   */
  catalogSlugs: defineFn({
    exposure: 'internal',
    anonymous: true,
    input: { siteId: 'id', limit: 'int?', offset: 'int?' },
    output: { ok: 'bool', items: 'json?', total: 'int?', hasMore: 'bool?', errors: 'json?' },
    effects: effects(READ_EFFECTS),
    handler: async (ctx: Ctx, args) => {
      if (!(await retailSite(ctx, args.siteId))) return failure(problem('siteId', 'invalidSite'))
      const limit = Math.min(Math.max(Number(args.limit ?? 1000) || 1000, 1), 5000)
      const offset = Math.max(Number(args.offset ?? 0) || 0, 0)
      const products = await visibleEntries(ctx, args.siteId, await activeListings(ctx, args.siteId))
      const all = [
        ...products.map((entry) => ({
          kind: 'product',
          slug: String(entry.listing.slug),
          // A sitemap's lastmod follows the page, which shows the product as well as the listing.
          updatedAt: latestOf(
            entry.listing.updatedAt,
            entry.template.updatedAt,
            ...entry.variants.map((variant) => variant.updatedAt),
          ),
        })),
        ...(await activeCategories(ctx, args.siteId)).map((row) => ({
          kind: 'category',
          slug: String(row.slug),
          updatedAt: row.updatedAt ?? null,
        })),
        ...(await activeTags(ctx, args.siteId)).map((row) => ({
          kind: 'tag',
          slug: String(row.slug),
          updatedAt: row.updatedAt ?? null,
        })),
      ]
      return {
        ok: true,
        items: all.slice(offset, offset + limit),
        total: all.length,
        hasMore: offset + limit < all.length,
      }
    },
  }),
}
