import { GuideDrawer } from '../period/guide-drawer.tsx'
import { analysisHelp } from './help-content.ts'

// The analysis guide describes ./view.tsx and ./read.ts, with sale.analyzeSales in ../../../sale.

/** The guide's drawer, beside the company analysis in the content slot. */
export const AnalysisHelp = ({ lang }: { lang: 'vi' | 'en' }) => (
  <GuideDrawer id="sale-report-analysis-help" lang={lang} guide={analysisHelp[lang]} />
)
