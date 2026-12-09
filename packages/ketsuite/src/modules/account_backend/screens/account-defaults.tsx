import type { Translator } from '@ketvietlab/ketjs'
import { DescriptionList, Surface } from 'faifo-design'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import {
  badge,
  button,
  code,
  dataTable,
  emptyState,
  FormCluster,
  FormPage,
  icon,
  linkButton,
  RecordForm,
  Section,
  shell,
  stack,
} from '../../../ui/index.ts'
import type { FormField, Frame } from '../../../ui/index.ts'

export type AccountDefaultRow = Record<string, unknown>

export type AccountDefaultsScreenOptions = {
  frame: Frame
  action: string
  canSave?: boolean
  categoryAction: string
  defaultsFields: FormField[]
  taxPriceMode?: string
  /** Defaults the accounting standard fixes: shown with their account, not offered for change. */
  pinned?: readonly { id: string; label: string; value: string }[]
  categoryFields?: FormField[]
  rows: AccountDefaultRow[]
  accountLabel: (id: unknown) => string
  editing?: AccountDefaultRow | null
  categorySubmit?: string
  categoryHref?: (row: AccountDefaultRow) => string
  cancelHref?: string
  errors?: string[]
  categoryErrors?: string[]
}

/**
 * Where the answer to "which account" is kept, so a document stops asking.
 *
 * Company defaults and product-category overrides have separate forms because
 * they are separate writes. The FormPage still gives the stable route one clear
 * identity and keeps the company save action beside that identity.
 */
export const accountDefaultsScreen = (
  _: Translator,
  options: AccountDefaultsScreenOptions,
): TemplateResult => {
  const defaultsFormId = 'account-defaults-form'
  const table = options.rows.length ? (
    dataTable(_, {
      rows: options.rows,
      id: (row) => String(row.id),
      rowHref: options.categoryHref,
      columns: [
        {
          key: 'category',
          label: _('account_backend.field.categoryId'),
          priority: 'primary',
          width: 'wide',
          cell: (row) => String(row.categoryName ?? row.categoryId),
        },
        {
          key: 'income',
          label: _('account_backend.field.incomeAccountId'),
          cell: (row) => (row.incomeAccountId ? code(options.accountLabel(row.incomeAccountId)) : '—'),
        },
        {
          key: 'expense',
          label: _('account_backend.field.expenseAccountId'),
          cell: (row) => (row.expenseAccountId ? code(options.accountLabel(row.expenseAccountId)) : '—'),
        },
      ],
    })
  ) : (
    <Surface
      padding="compact"
      body={emptyState(
        _('account_backend.defaults.categories.empty'),
        _('account_backend.defaults.categories.emptyHint'),
        { icon: icon('notebook-tabs') },
      )}
    />
  )

  return shell(
    _,
    _('account_backend.defaults.title'),
    <FormPage
      variant="operational"
      frame={options.frame}
      scope="account-defaults-form-page"
      title={_('account_backend.defaults.title')}
      status={badge(
        `${_('account_backend.defaults.summary.categories')}: ${String(options.rows.length)}`,
        'neutral',
      )}
      actions={
        options.canSave === false ? undefined : (
          <FormCluster
            label={_('account_backend.defaults.company.title')}
            forms={[
              button({
                label: _('account_backend.action.save'),
                type: 'submit',
                form: defaultsFormId,
                variant: 'primary',
              }),
            ]}
          />
        )
      }
      body={stack(
        [
          <Surface
            title={_('account_backend.defaults.company.title')}
            description={_('account_backend.defaults.company.hint')}
            body={stack(
              [
                <RecordForm
                  id={defaultsFormId}
                  scope="account-defaults"
                  action={options.action}
                  submit={_('account_backend.action.save')}
                  submitVariant="primary"
                  submitPlacement="external"
                  fields={[
                    ...(options.taxPriceMode === undefined
                      ? []
                      : [
                          {
                            name: 'taxPriceMode',
                            label: _('account_backend.field.taxPriceMode'),
                            type: 'select' as const,
                            required: true,
                            value: options.taxPriceMode,
                            options: [
                              { value: '', label: _('account_backend.taxPriceMode.choose') },
                              { value: 'excluded', label: _('account_backend.taxPriceMode.excluded') },
                              { value: 'included', label: _('account_backend.taxPriceMode.included') },
                            ],
                            help: _('account_backend.taxPriceMode.help'),
                          },
                        ]),
                    ...options.defaultsFields,
                  ].map((field) => ({
                    ...field,
                    disabled: options.canSave === false || ('disabled' in field && field.disabled),
                  }))}
                  errors={options.errors}
                />,
                options.pinned?.length ? (
                  <Section
                    title={_('account_backend.defaults.pinned.title')}
                    description={_('account_backend.defaults.pinned.hint')}
                    body={<DescriptionList items={[...options.pinned]} columns={1} />}
                  />
                ) : null,
              ],
              'default',
            )}
          />,
          ...(options.categoryFields
            ? [
                <Surface
                  title={
                    options.editing
                      ? _('account_backend.defaults.category.edit.title')
                      : _('account_backend.defaults.category.title')
                  }
                  description={_('account_backend.defaults.category.hint')}
                  actions={
                    options.editing && options.cancelHref
                      ? linkButton({
                          label: _('account_backend.action.cancelEdit'),
                          href: options.cancelHref,
                        })
                      : undefined
                  }
                  body={
                    <RecordForm
                      id="account-category-form"
                      scope="account-category"
                      action={options.categoryAction}
                      submit={options.categorySubmit ?? _('account_backend.action.create')}
                      submitVariant="secondary"
                      hidden={{ action: 'category' }}
                      fields={options.categoryFields}
                      errors={options.categoryErrors}
                    />
                  }
                />,
              ]
            : []),
          <Surface
            title={_('account_backend.defaults.categories.title')}
            description={_('account_backend.defaults.categories.hint')}
            body={table}
          />,
        ],
        'loose',
      )}
    />,
    { ...options.frame, topbar: false, titled: false },
  )
}
