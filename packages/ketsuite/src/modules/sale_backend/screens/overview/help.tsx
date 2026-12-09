import { GuideDrawer } from '../period/guide-drawer.tsx'
import { overviewHelp } from './help-content.ts'

// The overview guide describes ./view.tsx and ./read.ts, with sale.getSalesOverview in ../../../sale.

/** The guide's drawer, beside the overview in the content slot. */
export const OverviewHelp = ({ lang }: { lang: 'vi' | 'en' }) => (
  <GuideDrawer id="sale-report-overview-help" lang={lang} guide={overviewHelp[lang]} />
)
