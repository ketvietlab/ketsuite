import { Inline, Stack, Text, Thumbnail } from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { productImageUrl } from '../../../../ui/client/product-image.ts'
import type { ProductListProps, ProductListRow } from './types.ts'

/** The row's picture, or none: without the viewer's right to see images a row shows no picture, not a broken one. */
export const imageOf = (props: ProductListProps, row: ProductListRow): string | null =>
  row.image && props.images !== false ? productImageUrl(row.image) : null

/** The product column: picture, name and code. */
export const nameCell = (props: ProductListProps, row: ProductListRow): JSXChild =>
  Inline({
    gap: 'compact',
    blockAlign: 'center',
    wrap: false,
    items: [
      Thumbnail({ src: imageOf(props, row), alt: '', size: 'small' }),
      Stack({
        gap: 'none',
        items: [
          Text({ children: row.name, variant: 'bodyMd' }),
          ...(row.code ? [Text({ children: row.code, variant: 'bodySm', tone: 'muted' })] : []),
        ],
      }),
    ],
  })
