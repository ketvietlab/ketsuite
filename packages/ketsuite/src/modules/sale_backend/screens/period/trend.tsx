import type { Translator } from '@ketvietlab/ketjs'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { changeOf, Delta } from '../../../../ui/client/kit.ts'
import { percentText } from './format.ts'

const n = (value: unknown): number => Number(value ?? 0)

/** "+12,5% so với kỳ trước", or that there is nothing to compare with. */
export const trendOf = (_: Translator, current: unknown, previous: unknown): JSXChild => {
  const change = changeOf(n(current), n(previous), 'higher')
  return (
    <Delta
      label={
        change.ratio === null
          ? _('sale_backend.report.noComparison')
          : `${percentText(_, change.ratio, true)} ${_('sale_backend.report.versus')}`
      }
      // Nothing to compare with is no rise: no arrow and no colour.
      direction={change.ratio === null ? 'flat' : change.direction}
      sentiment={change.ratio === null ? 'neutral' : change.sentiment}
    />
  )
}
