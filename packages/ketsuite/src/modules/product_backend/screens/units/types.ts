// The shapes the units group passes between its server read, its list islands and its modal.

import type { IslandProps } from '@ketvietlab/ketjs-view'
import type { Row } from '@ketvietlab/ketjs'
import type { FaifoTableLabels } from 'faifo-design'
import type { PagedAnswer, PagedQuery } from '../../../../ui/client/paged-collection-store.ts'
import type { UnitKind, UnitRow } from '../../units.ts'

export type UnitStatus = 'active' | 'archived' | 'all'
export type UnitListRow = UnitRow & Row & { editHref: string }
/** The list's address read as a query: the href keeps what only the view needs (folded families). */
export type UnitListQuery = PagedQuery & { href: string; status: UnitStatus; kind: UnitKind }
export type UnitListAnswer = PagedAnswer<UnitListQuery> & {
  rows: UnitListRow[]
  isEmpty: boolean
  counts: { active: number; archived: number }
  previous?: string
  next?: string
}
export type UnitProps = IslandProps & {
  key: string
  lang: 'vi' | 'en'
  query: UnitListQuery
  source: string
  labels: FaifoTableLabels & Record<string, string>
}

export type UnitChoice = { value: string; label: string }

/** What the unit's record modal shows and edits; `null` when there is no such unit. */
export type UnitModalData = {
  lang: 'vi' | 'en'
  editable: boolean
  record: { id: string; name: string; referenceId: string; factor: string; active: boolean }
  /**
   * Units this one may count in: reference units only, one level as the catalogue keeps it,
   * and none for a unit others count in. A unit kept from a deeper tree keeps its own.
   */
  references: UnitChoice[]
  /** `inUse`: on a product, a packaging, stock or a document, so its name and conversion stay. */
  usage: { products: number; packagings: number; locked: boolean; inUse: boolean }
  /** The units that count in this one, archived ones marked. */
  derived: string[]
  /** How many of the family's reference unit one of this unit holds, for a unit that is not one. */
  conversion: { quantity: number; root: string } | null
}
