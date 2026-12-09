import { defineFormSchema } from '@ketvietlab/ketjs-view'

export const collectionActions = {
  undoMatch: { fn: 'sale.reverseCollectionBankMatch', fields: 'transactionId reason date?' },
  closeBank: { fn: 'sale.closeCollectionDeclaration', fields: 'reason' },
  qr: { fn: 'sale.collectionPaymentQr', fields: 'orderId bankAccountId amount' },
  freight: { fn: 'stock.payShipmentFreight', fields: 'amount returnFee? reason?' },
  partial: { fn: 'stock.partialDelivery', fields: 'amount reason lines' },
  bindPos: { fn: 'pos.bindBranchFund', fields: 'configId fundId' },
  cashMove: {
    fn: 'pos.recordCashMovement',
    fields: 'sessionId direction amount counterpartAccountId reason',
  },
  codPolicy: { fn: 'sale.saveCollectionPolicy', fields: 'codMode' },
  carrierModes: { fn: 'stock.saveCarrier', fields: 'carrierId codModes' },
  collect: {
    fn: 'sale.collectOrderPayment',
    fields:
      'orderId fundId method amount custodianId? bankAccountId? bankShipmentId? date? reference? proof? memo?',
  },
  handin: {
    fn: 'sale.submitCollectionHandin',
    fields: 'fundId custodianId bankAccountId? amount allocations date? reason?',
  },
  match: { fn: 'sale.matchCollections', fields: 'transactionId allocations reason?' },
  configure: {
    fn: 'sale.saveBranchFund',
    fields:
      'branchId name? journalId receivableAccountId employeeAccountId advanceAccountId transitAccountId differenceAccountId? cashLimit differenceLimit',
  },
  transfer: { fn: 'sale.transferBranchFund', fields: 'fundId bankAccountId amount date?' },
  confirmTransfer: { fn: 'sale.confirmBranchFundTransfer', fields: 'transactionId' },
  count: { fn: 'sale.countBranchFund', fields: 'fundId actualBalance date?' },
  approveCount: { fn: 'sale.approveBranchFundCount', fields: 'fundId differenceAccountId' },
  approve: { fn: 'sale.decideCollectionHandin', fields: 'transactionId? reason?' },
  rejectHandin: { fn: 'sale.decideCollectionHandin', fields: 'reason' },
  reverse: { fn: 'sale.decideCollectionHandin', fields: 'reason' },
  withdraw: { fn: 'sale.withdrawCollection', fields: 'reason' },
  reject: { fn: 'sale.rejectCollection', fields: 'reason' },
  cod: { fn: 'stock.changeShipmentCodMode', fields: 'codMode fundId custodianId? advanceAmount? reason?' },
} as const
export type CollectionAction = keyof typeof collectionActions
export const collectionFormSchemas = Object.fromEntries(
  Object.entries(collectionActions).map(([key, spec]) => [
    key,
    defineFormSchema({
      fields: Object.fromEntries(
        spec.fields.split(' ').map((field) => {
          const name = field.replace('?', '')
          return [
            name,
            {
              type: name === 'date' ? 'date' : 'text',
              required: !field.endsWith('?'),
              trim: true,
              ...(!['allocations', 'lines'].includes(name) ? { maxLength: 1000 } : {}),
              ...([
                'amount',
                'advanceAmount',
                'returnFee',
                'cashLimit',
                'differenceLimit',
                'actualBalance',
              ].includes(name)
                ? { pattern: /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/ }
                : {}),
            },
          ]
        }),
      ),
    }),
  ]),
)
