// What the viewer may do with imports, and the company clock the list and the modal show.

import type { Ctx } from '@ketvietlab/ketjs'
import { effectiveFunctionKeys, AUTHORIZATION_READ_EFFECTS } from '../../../user/authorization.ts'

export const IMPORT_READ_EFFECTS = [
  'read:company.Company',
  'read:product.Import',
  'read:product.ImportItem',
  'read:product.Template',
  'read:user.User',
  ...AUTHORIZATION_READ_EFFECTS,
]

export async function importTimezone(ctx: Ctx): Promise<string> {
  const company = ctx.scope.company
    ? (await ctx.db.select('company.Company', { id: ctx.scope.company }))[0]
    : undefined
  return String(company?.accountingTimezone ?? 'Asia/Ho_Chi_Minh')
}

export async function importPermissions(ctx: Ctx) {
  const keys = ctx.actor ? await effectiveFunctionKeys(ctx, ctx.actor) : []
  return {
    read: keys === null || keys.includes('product.listImports'),
    create: keys === null || keys.includes('product.importProducts'),
  }
}
