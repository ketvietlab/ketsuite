import type { Translator } from '@ketvietlab/ketjs'
import { FilterBar, Select } from 'faifo-design'
import { periodLabel } from '../period/format.ts'
import { ANALYSIS_MEASURES } from './paths.ts'
import type { AnalysisAnswer } from './types.ts'

/**
 * The choices read as a phrase ("Năm 2026 · Doanh số · Theo tháng"), so their labels are for
 * assistive technology only. They apply as they change and ride in the address.
 */
export function analysisControls(_: Translator, answer: AnalysisAnswer, measures: readonly string[]) {
  const a = answer.analysis
  return (
    <FilterBar
      label={_('sale_backend.report.choices')}
      action={answer.choices.action}
      hidden={answer.choices.hidden}
      submitLabel={_('sale_backend.report.apply')}
      filters={[
        <Select
          id="sale-analysis-period"
          name="period"
          label={_('sale_backend.report.period')}
          labelHidden
          value={a.period}
          options={answer.periods.map((period) => ({ value: period, label: periodLabel(_, period) }))}
        />,
        <Select
          id="sale-analysis-measure"
          name="measure"
          label={_('sale_backend.report.measure')}
          labelHidden
          value={answer.measure}
          options={ANALYSIS_MEASURES.filter((m) => measures.includes(m)).map((m) => ({
            value: m,
            label: _(`sale_backend.report.${m}`),
          }))}
        />,
        <Select
          id="sale-analysis-group"
          name="groupBy"
          label={_('sale_backend.report.groupBy')}
          labelHidden
          value={a.groupBy}
          options={answer.groupKinds.map((group) => ({
            value: group,
            label: _(`sale_backend.report.by.${group}`),
          }))}
        />,
      ]}
    />
  )
}
