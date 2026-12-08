import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderToString, type TemplateResult } from '@ketvietlab/ketjs-view'
import { stockConfigurationDefinition } from '../packages/ketsuite/src/modules/stock_backend/modal/configuration-view.tsx'

// D-16: a warehouse belongs to a branch, picked on the warehouse form in the design system's relation picker.
const html = (value: unknown) => renderToString(value as TemplateResult).replaceAll('&quot;', '"')
const form = (entries: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(entries)) data.set(key, value)
  return data
}
const branches = [
  { id: 'root', name: 'Trụ sở' },
  { id: 'hcm', name: 'Chi nhánh HCM' },
]
const modal = (
  save: boolean,
  branchId: string | null,
  drafts: Record<string, string> = {},
  refused = false,
) =>
  ({
    kind: 'stock.warehouse',
    id: 'wh',
    creating: false,
    data: {
      record: { id: 'wh', name: 'Main', code: 'WH', userIds: [], branchId },
      lang: 'vi',
      draftId: 'draft-id',
      save,
      choices: { people: [], branches },
    },
    draft: (key: string, fallback: string) => drafts[key] ?? fallback,
    draftChecked: (_key: string, _unused: unknown, fallback: boolean) => fallback,
    fieldError: (name: string) => (refused && name === 'branchId' ? 'refused' : undefined),
    t: (key: string) => key,
    busy: false,
  }) as never

test('D-16 the warehouse form picks its branch among the company’s branches, one value', () => {
  const warehouse = stockConfigurationDefinition('warehouse')
  const body = html(warehouse.body!(modal(true, 'root')))
  const picker = /"name":"branchId"[\s\S]*?"value":"root"[\s\S]*?"options":(\[[^\]]*\])/.exec(body)
  assert.ok(picker, 'branch picker holding the saved branch')
  // The first option empties the field: a warehouse of a company with several branches may have none yet.
  assert.deepEqual(JSON.parse(picker[1]!), [
    { value: '', label: 'stock_backend.warehouse.field.branchNone' },
    { value: 'root', label: 'Trụ sở' },
    { value: 'hcm', label: 'Chi nhánh HCM' },
  ])
  assert.doesNotMatch(body.slice(picker.index, picker.index + picker[0].length), /"multiple":true/)
  assert.match(body, /backend\.relation-select/)
  assert.match(body, /stock_backend\.warehouse\.field\.branchId/)
  assert.match(body, /stock_backend\.warehouse\.branchIdHelp/)
  // f1: a saved branch the reader could not list stays an option, so the form never empties it.
  const opened = modal(true, 'north') as unknown as { data: { choices: Record<string, unknown> } }
  opened.data.choices = { people: [], branches: [] }
  const unlisted = html(warehouse.body!(opened as never))
  const held = /"name":"branchId"[\s\S]*?"value":"north"[\s\S]*?"options":(\[[^\]]*\])/.exec(unlisted)
  assert.ok(held, 'branch picker holding the unlisted branch')
  assert.deepEqual(JSON.parse(held[1]!), [
    { value: '', label: 'stock_backend.warehouse.field.branchNone' },
    { value: 'north', label: 'north' },
  ])
  // A warehouse without a branch shows the picker empty.
  assert.match(html(warehouse.body!(modal(true, null))), /"name":"branchId"[\s\S]*?"value":null/)
  // Refused, the field shows again with what was picked.
  assert.match(
    html(warehouse.body!(modal(true, 'root', { branchId: 'hcm' }, true))),
    /"name":"branchId"[\s\S]*?"value":"hcm"/,
  )

  const save = warehouse.commands!.save!
  const fields = { name: 'Main', code: 'WH', receptionSteps: 'one_step', deliverySteps: 'ship_only' }
  assert.equal(
    save.input(form({ ...fields, branchId: 'hcm' }), modal(true, 'root'), {} as never).branchId,
    'hcm',
  )
  // Emptying the picker clears the branch.
  assert.equal(save.input(form({ ...fields, branchId: '' }), modal(true, 'root'), {} as never).branchId, null)
})

test('D-16 a reader who may not edit the warehouse reads its branch by name', () => {
  const body = html(stockConfigurationDefinition('warehouse').body!(modal(false, 'hcm')))
  assert.match(body, /stock_backend\.warehouse\.field\.branchId/)
  assert.match(body, />Chi nhánh HCM</)
})
