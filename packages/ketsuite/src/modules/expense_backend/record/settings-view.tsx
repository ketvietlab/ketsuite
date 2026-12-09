import {
  ActionGroup,
  AppSwitcherHelp,
  Button,
  Field,
  FormGrid,
  FAIFO_GRID_NO_CHANGES,
  Notice,
  Section,
  Stack,
  Surface,
} from 'faifo-design'
import type { FieldProps, FaifoGridIslandConfig } from 'faifo-design'
import {
  createRecordPage,
  recordIsland,
  type RecordContext,
  type RecordDefinition,
} from '../../../ui/client/record-runtime.tsx'
import { RecordFieldForm } from '../../../ui/client/record-form.tsx'
import { USER_RECORD_LABELS } from '../../user/modal-labels.ts'
import { HELP } from '../../product_backend/screens/help-words.ts'
import { ketGridLocale } from '../../sale_backend/screens/order/line-grid-labels.ts'
import { ExpenseHelp } from '../screens/help.tsx'

type Row = Record<string, unknown>
type Option = { value: string; label: string }
export type SettingsData = {
  settings: Row
  categories: Row[]
  accounts: Option[]
  journals: Option[]
  save: boolean
  lang: 'vi' | 'en'
}
type Context = RecordContext<SettingsData>

const language = () =>
  typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi'
const t = (c: Context, key: string) => c.t(`expense.${key}`)
const formId = 'expense-settings-form'

/** The categories as the grid left them: saved rows with their edits, new rows, removed rows gone. */
export function postedCategories(raw: string, saved: Row[]): Row[] {
  const draft = JSON.parse(raw) as {
    added?: Array<{ id: string; values: Row }>
    updated?: Array<{ id: string; values: Row }>
    removed?: string[]
    order?: string[] | null
  }
  const rows = new Map(saved.map((row) => [String(row.id), { ...row }]))
  for (const item of draft.updated ?? [])
    if (rows.has(item.id)) rows.set(item.id, { ...rows.get(item.id), ...item.values })
  for (const item of draft.added ?? []) rows.set(item.id, { ...item.values, id: item.id })
  for (const id of draft.removed ?? []) rows.delete(id)
  return [...new Set([...(draft.order ?? []), ...rows.keys()])]
    .filter((id) => rows.has(id))
    .map((id) => {
      const row = rows.get(id)!
      return { id, name: row.name ?? '', accountId: row.accountId ?? null, active: row.active !== false }
    })
}

function categoryGrid(c: Context): FaifoGridIslandConfig {
  return {
    label: t(c, 'categories'),
    ...ketGridLocale(c.data.lang),
    columns: [
      { key: 'name', label: t(c, 'categoryName'), type: 'text', editable: true, width: 240 },
      {
        key: 'accountId',
        label: t(c, 'categoryAccount'),
        type: 'combobox',
        editable: true,
        options: c.data.accounts,
        width: 260,
      },
      { key: 'active', label: t(c, 'active'), type: 'checkbox', editable: true },
    ],
    rows: c.data.categories.map((row) => ({ ...row, id: String(row.id) })),
    newRows: [{ label: t(c, 'addCategory'), row: { name: '', accountId: null, active: true } }],
    removable: true,
    reorderable: true,
    readOnly: c.busy || !c.data.save,
    visibleRows: 8,
    name: 'categories',
    form: formId,
    carry: c.draft('categories', FAIFO_GRID_NO_CHANGES),
  }
}

function fields(c: Context): FieldProps[] {
  const select = (name: string, options: Option[], help?: string): FieldProps => ({
    id: `expense-settings-${name}`,
    name,
    label: t(c, name),
    type: 'select',
    value: c.draft(name, String(c.data.settings[name] ?? '')),
    options: [{ value: '', label: '—' }, ...options],
    error: c.fieldError(name),
    disabled: c.busy || !c.data.save,
    ...(help ? { help } : {}),
  })
  return [
    select('journalId', c.data.journals, t(c, 'journalHint')),
    select('payableAccountId', c.data.accounts),
    select('advanceAccountId', c.data.accounts),
  ]
}

export const expenseSettingsDefinition: RecordDefinition<SettingsData> = {
  kind: 'expense.settings',
  labels: () => USER_RECORD_LABELS[language()],
  context: { route: () => `/admin/sales/expense-settings/context?lang=${language()}`, query: ['company'] },
  title: (c) => t(c, 'settings'),
  pageActions: (c) => (
    <ActionGroup
      actions={[
        <ExpenseHelp lang={c.data.lang} />,
        <AppSwitcherHelp label={HELP[c.data.lang].trigger} />,
        ...(c.data.save
          ? [
              <Button
                type="submit"
                form={formId}
                variant="primary"
                label={t(c, 'saveSettings')}
                disabled={c.busy}
              />,
            ]
          : []),
      ]}
    />
  ),
  body: (c) => (
    <Stack
      items={[
        c.data.save ? null : <Notice tone="info" title={t(c, 'readOnly')} message="" />,
        c.fieldError('categories') ? (
          <Notice tone="danger" title={c.fieldError('categories')!} message="" />
        ) : null,
        <RecordFieldForm
          id={formId}
          kind={c.kind}
          command="save"
          fields={[]}
          body={
            <Stack
              items={[
                <Surface
                  title={t(c, 'settings')}
                  body={
                    <FormGrid
                      columns={2}
                      items={fields(c).map((item) => Field({ ...item, layout: 'inline' }))}
                    />
                  }
                />,
                <Section
                  title={t(c, 'categories')}
                  body={recordIsland('backend.ket-grid', {
                    id: 'expense-categories-grid',
                    config: categoryGrid(c),
                  })}
                />,
              ]}
            />
          }
        />,
      ]}
    />
  ),
  commands: {
    save: {
      fn: 'expense.saveSettings',
      // A grid row's refusal names `categories.<n>.<field>`; the grid shows it above itself.
      issueField: (field) => (field.startsWith('categories.') ? 'categories' : field),
      refreshOnRefusal: true,
      input: (form, c) => ({
        expectedRevision: Number(c.data.settings.revision ?? 0),
        journalId: form.get('journalId') ? String(form.get('journalId')) : null,
        payableAccountId: form.get('payableAccountId') ? String(form.get('payableAccountId')) : null,
        advanceAccountId: form.get('advanceAccountId') ? String(form.get('advanceAccountId')) : null,
        categories: postedCategories(
          String(form.get('categories') ?? FAIFO_GRID_NO_CHANGES),
          c.data.categories,
        ),
      }),
      after: 'refresh',
    },
  },
}

export const expenseSettingsPage = createRecordPage(expenseSettingsDefinition, {
  path: () => '/admin/sales/expense-settings',
})
