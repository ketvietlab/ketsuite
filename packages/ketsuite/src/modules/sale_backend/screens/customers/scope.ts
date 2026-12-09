// An address of the group with the viewer's language, company and branch carried over.

export const scoped = (url: URL, path: string) => {
  const next = new URL(path, url)
  for (const key of ['lang', 'company', 'branch'])
    if (url.searchParams.has(key)) next.searchParams.set(key, url.searchParams.get(key)!)
  return next.pathname + next.search
}
