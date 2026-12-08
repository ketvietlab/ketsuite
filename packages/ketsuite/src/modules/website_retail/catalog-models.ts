import type { ModelDef } from '@ketvietlab/ketjs'

/**
 * How one retail site presents the shared catalogue.
 *
 * Products, variants and tags are the company's; what a site shows of them, under
 * which address, in which aisle and with which code printed on the card is the
 * site's. Two sites of one company can sell the same variant under different
 * slugs, categories and codes without either seeing the other's choices.
 *
 * A storefront category is not `product.Category`: that tree files a product for
 * stock and accounting and holds one category per template, while a shopper looks
 * for the same product under several aisles that change with the season.
 */
export const catalogModels: Record<string, ModelDef> = {
  /** What a storefront prints about the business behind it: contact lines, hours, links. */
  StoreProfile: {
    scope: 'company',
    timestamps: true,
    fields: {
      id: 'id',
      siteId: 'ref:website.Site',
      displayName: 'text?',
      legalName: 'text?',
      taxId: 'text?',
      contactPhone: 'text?',
      /** [{ start: 'HH:MM', end: 'HH:MM', phone, label? }] in the site's local time; the first match wins. */
      contactPhoneSchedule: 'json?',
      contactEmail: 'text?',
      address: 'text?',
      businessHours: 'text?',
      /** { facebook, zalo, instagram, tiktok, youtube, … }: absolute https URLs. */
      socialLinks: 'json?',
      /** IANA zone the phone schedule is read in; null reads it in UTC. */
      timeZone: 'text?',
      /**
       * { from, to }: the site prints a product code's letters differently. A word
       * `from` followed by a digit in a product name reads `to` on this site, and a
       * search for either finds it. The stored names stay as they are.
       */
      codeAlias: 'json?',
    },
    indexes: { site: { fields: ['companyId', 'siteId'], unique: true } },
  },

  /** One template as a site sells it: the address of its page and where it sorts. */
  Listing: {
    scope: 'company',
    timestamps: true,
    fields: {
      id: 'id',
      siteId: 'ref:website.Site',
      templateId: 'ref:product.Template',
      slug: 'text',
      position: 'int',
      featured: 'bool',
      metaTitle: 'text?',
      metaDescription: 'text?',
      active: 'bool',
    },
    indexes: {
      site_slug: { fields: ['companyId', 'siteId', 'slug'], unique: true },
      site_template: { fields: ['companyId', 'siteId', 'templateId'], unique: true },
      site_position: { fields: ['companyId', 'siteId', 'active', 'position'] },
    },
  },

  /** The code a site prints for a variant in place of the internal one. */
  DisplayCode: {
    scope: 'company',
    fields: {
      id: 'id',
      siteId: 'ref:website.Site',
      productId: 'ref:product.Product',
      code: 'text',
    },
    indexes: { site_product: { fields: ['companyId', 'siteId', 'productId'], unique: true } },
  },

  /** An aisle of one site's shop; a tree through `parentId`. */
  SiteCategory: {
    scope: 'company',
    timestamps: true,
    fields: {
      id: 'id',
      siteId: 'ref:website.Site',
      parentId: 'ref:website_retail.SiteCategory?',
      name: 'text',
      slug: 'text',
      description: 'text?',
      imageId: 'ref:storage.Attachment?',
      position: 'int',
      active: 'bool',
      /**
       * `product.Tag` ids whose products this aisle leaves out of its own listing.
       * The tag's page and search still show them.
       */
      hiddenTagIds: 'json?',
    },
    indexes: {
      site_slug: { fields: ['companyId', 'siteId', 'slug'], unique: true },
      site_parent: { fields: ['companyId', 'siteId', 'parentId', 'position'] },
    },
  },

  /** A listing filed under an aisle; a listing can sit in several. */
  SiteCategoryListing: {
    scope: 'company',
    fields: {
      id: 'id',
      siteId: 'ref:website.Site',
      categoryId: 'ref:website_retail.SiteCategory',
      listingId: 'ref:website_retail.Listing',
      /** Where this aisle comes among the listing's aisles, as shown on its card. */
      position: 'int',
      /** Where the listing comes within this aisle; unset follows the listing's own position. */
      placement: 'int?',
    },
    indexes: {
      category_listing: { fields: ['companyId', 'categoryId', 'listingId'], unique: true },
      site_listing: { fields: ['companyId', 'siteId', 'listingId'] },
    },
  },

  /**
   * A company tag a site shows, under its own slug.
   *
   * Which products carry the tag stays on `product.TemplateTag`; the site only
   * decides whether shoppers see the tag and whether the shop page offers it as a filter.
   */
  SiteTag: {
    scope: 'company',
    timestamps: true,
    fields: {
      id: 'id',
      siteId: 'ref:website.Site',
      tagId: 'ref:product.Tag',
      slug: 'text',
      description: 'text?',
      imageId: 'ref:storage.Attachment?',
      coverImageId: 'ref:storage.Attachment?',
      /** Offered as a filter on the all-products shop page. */
      shop: 'bool',
      position: 'int',
      active: 'bool',
    },
    indexes: {
      site_slug: { fields: ['companyId', 'siteId', 'slug'], unique: true },
      site_tag: { fields: ['companyId', 'siteId', 'tagId'], unique: true },
    },
  },
}
