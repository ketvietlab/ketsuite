import type { Row } from '@ketvietlab/ketjs'

export type PaymentMethodRow = Row & {
  id: string
  configured: boolean
  journalName?: string | null
  accountName?: string | null
}

export type PaymentMethodModalData = {
  lang: 'vi' | 'en'
  record: { method: string; journalId: string; accountName: string; revisionId: string }
  permissions: { edit: boolean }
  choices: { journals: Array<{ id: string; label: string; accountName: string }> }
}
