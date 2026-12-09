import { defineRowList } from '../backend/row-list.ts'
export const followUpListSearch = defineRowList({
  key: 'account.follow-ups',
  searchable: [{ key: 'partnerName' }],
  filterable: [
    {
      key: 'state',
      label: 'account_backend.follow.state',
      type: 'selection',
      choices: ['open', 'promised', 'disputed', 'paid'],
    },
  ],
  sortable: [
    { key: 'partnerName', label: 'account_backend.follow.customer' },
    { key: 'nextActionDate', label: 'account_backend.follow.next' },
  ],
})
