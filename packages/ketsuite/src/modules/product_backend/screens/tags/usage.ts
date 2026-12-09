// What the tags and their products look like to the reads: every tag, and the active
// products that carry each one.

import type { Ctx } from '@ketvietlab/ketjs'
import type { Row } from '@ketvietlab/ketjs'

export const TAG_READ_EFFECTS = ['read:product.Tag', 'read:product.TemplateTag', 'read:product.Template']
export const text = (value: unknown) => String(value ?? '')

export async function tagData(ctx: Ctx): Promise<{
  tags: Row[]
  usage: (id: string) => { products: number; names: string[] }
}> {
  const [tags, assignments, products] = await Promise.all([
    ctx.db.select('product.Tag'),
    ctx.db.select('product.TemplateTag'),
    ctx.db.select('product.Template'),
  ])
  const productsByTag = new Map<string, Set<string>>()
  for (const link of assignments) {
    const ids = productsByTag.get(text(link.tagId)) ?? new Set<string>()
    ids.add(text(link.templateId))
    productsByTag.set(text(link.tagId), ids)
  }
  const usage = (id: string) => {
    const names = products
      .filter((row) => row.active !== false && productsByTag.get(id)?.has(text(row.id)))
      .map((row) => text(row.name))
      .sort((a, b) => a.localeCompare(b, 'vi'))
    return { products: names.length, names }
  }
  return { tags, usage }
}
