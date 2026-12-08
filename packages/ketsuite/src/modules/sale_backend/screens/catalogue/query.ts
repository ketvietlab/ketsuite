/** The parameters the catalogue's links carry unchanged: the viewer's language, company and branch. */
export const catalogueScope = (url: URL): Record<string, string> =>
  Object.fromEntries(
    ['lang', 'company', 'branch']
      .filter((key) => url.searchParams.has(key))
      .map((key) => [key, url.searchParams.get(key)!]),
  )
