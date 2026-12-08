/** The lookup contract folds case and Vietnamese accents without changing stored labels. */
export const foldLookupText = (value: unknown): string =>
  String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gu, 'd')
