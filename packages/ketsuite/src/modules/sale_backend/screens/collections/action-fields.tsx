// The fields of an action form: the ones its spec lists, each drawn for what it is.

import type { Route, Row, ServeContext, Translator } from '@ketvietlab/ketjs'
import type { FormField } from '../../../../ui/index.ts'
import { ketGridLocale } from '../../../../ui/ket-grid-locale.ts'
import { editGridControl } from '../../../backend/edit-grid.ts'
import { collectionActions, type CollectionAction } from './forms.ts'

type Req = Parameters<Route>[1]
const str = (value: unknown) => String(value ?? '')

/** Which list of the choices fills the select of a field. */
const OPTION_LISTS: Record<string, string> = {
  configId: 'configs',
  bankShipmentId: 'shipments',
  orderId: 'orders',
  fundId: 'funds',
  branchId: 'branches',
  journalId: 'journals',
  bankAccountId: 'banks',
  custodianId: 'custodians',
  transactionId: 'transactions',
  carrierId: 'carriers',
}
const COD_MODES = [
  'carrier',
  'advance',
  'staff',
  'carrier,advance',
  'carrier,staff',
  'advance,staff',
  'carrier,advance,staff',
]

export type FieldsInput = {
  ctx: ServeContext
  url: URL
  req: Req
  _: Translator
  action: CollectionAction
  choices: Row
  current: Row | undefined
  values: Record<string, string>
  /** The error to show under a field: the form's own, or the one the command named. */
  error: (name: string) => string | undefined
}

/** The returned goods, one row per move: what a partial delivery sends back. */
async function returnLines(input: FieldsInput, definition: FormField, label: (key: string) => string) {
  const { ctx, url, req, _, current, values } = input
  definition.control = await editGridControl(ctx, url, req, 'collection-return-lines', {
    name: 'lines',
    label: label('lines'),
    ...ketGridLocale(_.locale === 'en' ? 'en' : 'vi'),
    rows: [],
    carry: values.lines ?? null,
    newRow: { moveId: '', quantity: '' },
    columns: [
      {
        key: 'moveId',
        label: label('product'),
        type: 'combobox',
        required: true,
        editable: true,
        grow: 1,
        width: 260,
        options: ((current?.returnLines as Row[]) ?? []).map((row) => ({
          value: str(row.id),
          label: `${str(row.name)} · ${str(row.quantity)}`,
        })),
      },
      { key: 'quantity', label: label('quantity'), type: 'text', required: true, editable: true, width: 160 },
    ],
  })
}

/** The collections a bank transaction or a hand-in is split over: one row per collection and amount. */
async function allocations(input: FieldsInput, definition: FormField, label: (key: string) => string) {
  const { ctx, url, req, _, action, choices, values } = input
  definition.help = label('allocationsHelp')
  definition.control = await editGridControl(ctx, url, req, 'collection-allocations', {
    name: 'allocations',
    label: label('allocations'),
    ...ketGridLocale(_.locale === 'en' ? 'en' : 'vi'),
    rows: [],
    carry: values.allocations ?? null,
    newRow: { collectionId: '', amount: '' },
    columns: [
      {
        key: 'collectionId',
        label: label('collectionId'),
        type: 'combobox',
        required: true,
        editable: true,
        grow: 1,
        width: 260,
        options: (choices.collections as Row[])
          .filter((row) => row.state === (action === 'match' ? 'pending' : 'held'))
          .map((row) => ({ value: str(row.id), label: str(row.name) })),
      },
      { key: 'amount', label: label('amount'), type: 'text', required: true, editable: true, width: 160 },
    ],
  })
}

/** The fields of the form of `action`, in the order its spec lists them. */
export async function actionFields(input: FieldsInput): Promise<FormField[]> {
  const { _, action, choices, values, error } = input
  const label = (key: string) => _(`sale_backend.collection.${key}`)
  const fields: FormField[] = []
  for (const field of collectionActions[action].fields.split(' ')) {
    const name = field.replace('?', '')
    const definition: FormField = {
      name,
      label: label(name),
      required: !field.endsWith('?'),
      value: values[name] ?? '',
      error: error(name),
    }
    if (name === 'lines') await returnLines(input, definition, label)
    else if (name === 'allocations') await allocations(input, definition, label)
    else if (name === 'direction') {
      definition.type = 'select'
      definition.options = ['in', 'out'].map((value) => ({ value, label: label(value) }))
    } else if (name === 'codModes') {
      definition.type = 'select'
      definition.options = COD_MODES.map((value) => ({
        value,
        label: value.split(',').map(label).join(' / '),
      }))
    } else if (name === 'method' || name === 'codMode') {
      const modes = name === 'method' ? ['cash', 'employee', 'bank'] : ['carrier', 'advance', 'staff']
      definition.type = 'select'
      definition.options = modes.map((mode) => ({ value: mode, label: label(mode) }))
    } else if (OPTION_LISTS[name] || name.endsWith('AccountId')) {
      definition.type = 'select'
      const options =
        action === 'undoMatch' && name === 'transactionId'
          ? (choices.bankMatches as Row[]).map((row) => ({
              id: row.transactionId,
              name: `${str(row.accountingDate)} · ${str(row.transactionId)}`,
            }))
          : (choices[OPTION_LISTS[name] ?? 'accounts'] as Row[])
      definition.options = [
        { value: '', label: label('choose') },
        ...(options ?? []).map((row) => ({ value: str(row.id), label: str(row.name) })),
      ]
    } else
      definition.type = name === 'date' ? 'date' : name === 'reason' || name === 'memo' ? 'textarea' : 'text'
    fields.push(definition)
  }
  return fields
}
