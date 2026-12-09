import { GuideDrawer } from '../period/guide-drawer.tsx'
import { collectionsHelp } from './help-content.ts'

// The collections guide describes ./workspace.tsx and the action pages, with sale.getCollectionWorkspace in ../../../sale.

/** The guide's drawer, beside the workspace in the content slot. */
export const CollectionsHelp = ({ lang }: { lang: 'vi' | 'en' }) => (
  <GuideDrawer id="sale-collections-help" lang={lang} guide={collectionsHelp[lang]} />
)
