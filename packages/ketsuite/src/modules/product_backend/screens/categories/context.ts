// The record modal's one read: the category (or the defaults of a new one), the choices and
// accounts it may use, what the viewer may do with it and the words the modal needs.

import { randomUUID } from 'node:crypto'
import type { Ctx, Row } from '@ketvietlab/ketjs'
import { categoryDescendants } from '../../../product/category/tree.ts'
import { categoryRevision } from '../../../product/category/policy.ts'
import { effectiveFunctionKeys } from '../../../user/authorization.ts'
import type { CategoryModalData } from './types.ts'
import { categoryData, text } from './usage.ts'

export { CATEGORY_CONTEXT_EFFECTS } from './usage.ts'

export async function categoryContextHandler(ctx: Ctx, args: Row) {
  const allowed = ctx.actor ? await effectiveFunctionKeys(ctx, ctx.actor) : null
  const can = (fn: string) => allowed === null || allowed.includes(fn)
  if (!can('product.listCategories') || (!args.id && !can('product.saveCategory'))) return null
  const data = await categoryData(ctx),
    current = args.id ? data.byId.get(text(args.id)) : undefined
  if (args.id && !current) return null
  const id = text(args.id),
    held = data.mapping.get(id),
    active = current?.active !== false
  const usage = current ? data.usage(id) : { products: 0, children: [], pricelists: [] }
  const descendants = categoryDescendants(data.categories, [id])
  const accountOptions = (types: string[]) =>
    data.accounts
      .filter(
        (row) =>
          types.includes(text(row.accountType)) &&
          (row.active !== false || row.id === held?.incomeAccountId || row.id === held?.expenseAccountId),
      )
      .map((row) => ({ value: text(row.id), label: `${text(row.code)} · ${text(row.name)}` }))
      .sort((a, b) => a.label.localeCompare(b.label))
  const modal: CategoryModalData = {
    lang: args.locale === 'en' ? 'en' : 'vi',
    record: {
      id: id || randomUUID(),
      name: text(current?.name),
      parentId: text(current?.parentId),
      incomeAccountId: text(held?.incomeAccountId),
      expenseAccountId: text(held?.expenseAccountId),
      active,
      revision: current ? categoryRevision(current, held) : '',
      path: current ? data.path(id) : '',
    },
    permissions: {
      general: active && can('product.saveCategory') && can('product.saveCategoryRecord'),
      accounts: active && can('account.saveCategoryAccount') && can('product.saveCategoryRecord'),
      lifecycle: can('product.setCategoryActive'),
    },
    parents: data.categories
      .filter((row) => row.active !== false && !descendants.has(text(row.id)))
      .map((row) => ({ value: text(row.id), label: data.path(row.id) }))
      .sort((a, b) => a.label.localeCompare(b.label, 'vi')),
    incomeAccounts: accountOptions(['income', 'income_other']),
    expenseAccounts: accountOptions([
      'asset_current',
      'expense',
      'expense_other',
      'expense_depreciation',
      'expense_direct_cost',
    ]),
    inherited: {
      income: data.inherited(current?.parentId, 'incomeAccountId'),
      expense: data.inherited(current?.parentId, 'expenseAccountId'),
    },
    usage,
    canArchive:
      active && usage.products === 0 && usage.children.length === 0 && usage.pricelists.length === 0,
    canRestore:
      !active &&
      (!current?.parentId ||
        Boolean(
          data.byId.get(text(current.parentId)) && data.byId.get(text(current.parentId))?.active !== false,
        )),
  }
  const messages = Object.fromEntries(
    Object.entries(ctx.manifest.messages?.[modal.lang] ?? {})
      .filter(
        ([key]) =>
          key.startsWith('product_backend.category.') ||
          key.startsWith('product.error.category.') ||
          key.startsWith('recordModal.') ||
          key.startsWith('backend.relation.') ||
          key.startsWith('account.error.') ||
          key.startsWith('backend.validation.'),
      )
      .map(([key, value]) => [key, typeof value === 'string' ? value : String(value.other ?? key)]),
  )
  return { data: modal, messages }
}
