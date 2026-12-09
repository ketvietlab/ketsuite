// The list's address, read and written: the URL is the only state of the list.
//
// Every key stays in the address (the filters `mine` and `over`, the language, company and
// branch) except the ones that belong to the page or its dialogs: `create`, `dialog`,
// `dialogId` and `returnTo`. `recordBack` is where the customer page's close action returns to.

import { LIST_PATH } from './paths.ts'
import type { CustomerQuery } from './types.ts'

const positive = (value: string | null, fallback: number) =>
  value && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) && Number(value) > 0
    ? Number(value)
    : fallback
export function queryFromUrl(url: URL): CustomerQuery {
  const clean = new URL(url)
  for (const name of ['create', 'dialog', 'dialogId', 'returnTo']) clean.searchParams.delete(name)
  const page = positive(clean.searchParams.get('page'), 1)
  const pageSize = Math.min(100, positive(clean.searchParams.get('pageSize'), 25))
  if (page === 1) clean.searchParams.delete('page')
  else clean.searchParams.set('page', String(page))
  clean.searchParams.set('pageSize', String(pageSize))
  return { href: `${clean.pathname}${clean.search}`, q: clean.searchParams.get('q') ?? '', page, pageSize }
}
export function recordBack(url: URL): string {
  const target = url.searchParams.get('returnTo')
  if (target) {
    try {
      const back = new URL(target, url)
      if (back.origin === url.origin && back.pathname === LIST_PATH) return `${back.pathname}${back.search}`
    } catch {}
  }
  const back = new URL(LIST_PATH, url)
  for (const name of ['lang', 'company', 'branch'])
    if (url.searchParams.has(name)) back.searchParams.set(name, url.searchParams.get(name)!)
  return `${back.pathname}${back.search}`
}
