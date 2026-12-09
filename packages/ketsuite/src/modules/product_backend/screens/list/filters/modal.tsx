import { AppSwitcherHelp, Button, Field, RecordActions, Stack } from 'faifo-design'
import {
  createRecordModal,
  type RecordContext,
  type RecordDefinition,
} from '../../../../../ui/client/record-runtime.tsx'
import {
  RecordCloseTrigger,
  RecordDialogTrigger,
  RecordFieldForm,
} from '../../../../../ui/client/record-form.tsx'
import { PRODUCT_FILTERS, VARIANT_FILTERS, type FilterModalData } from './state.ts'
import { FILTER_NAME_MAX, filterForm } from './form.ts'
import { FilterHelp } from './help.tsx'
import { filterWords } from './words.ts'
import { PRODUCT_RECORD_LABELS } from '../../../record-labels.ts'
import { HELP } from '../../help-words.ts'
type Context = RecordContext<FilterModalData>
const lang = () => (typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi')
const t = (c: Context, key: string) => c.t(`product_backend.filters.${key}`)
const formId = 'product-saved-filter-form'
export const filterModalDefinition: RecordDefinition<FilterModalData> = {
  kind: 'product.savedFilter',
  size: 'default',
  labels: () => ({
    ...PRODUCT_RECORD_LABELS[lang()],
    'recordModal.saved': filterWords[lang()].savedMessage,
  }),
  context: {
    fn: 'product_backend.filterContext',
    input: (id) => ({
      id,
      listKey:
        typeof location !== 'undefined' && location.pathname === '/admin/product/variants'
          ? VARIANT_FILTERS
          : PRODUCT_FILTERS,
      href: typeof location === 'undefined' ? '' : location.href,
      locale: lang(),
    }),
  },
  title: (c) => t(c, c.data.existing ? 'edit' : 'title'),
  body: (c) => (
    <>
      <RecordFieldForm
        kind={c.kind}
        id={formId}
        command="save"
        fields={[]}
        body={
          <Stack
            items={[
              <Field
                id={`${formId}-name`}
                name="name"
                label={t(c, 'name')}
                value={c.draft('name', c.data.name)}
                required
                maxLength={FILTER_NAME_MAX}
                help={t(c, 'nameHelp')}
                error={c.fieldError('name')}
                disabled={c.busy}
              />,
              <Field
                id={`${formId}-shared`}
                name="shared"
                type="checkbox"
                label={t(c, 'shared')}
                checked={c.draftChecked('shared', undefined, c.data.shared)}
                disabled={c.busy}
              />,
              c.data.listKey === PRODUCT_FILTERS ? (
                <Field
                  id={`${formId}-default`}
                  name="default"
                  type="checkbox"
                  label={t(c, 'default')}
                  checked={c.draftChecked('default', undefined, c.data.isDefault)}
                  disabled={c.busy}
                />
              ) : null,
            ]}
          />
        }
      />
      <FilterHelp lang={c.data.lang} />
    </>
  ),
  actions: (c) => (
    <RecordActions
      actions={[
        <AppSwitcherHelp label={HELP[c.data.lang].trigger} />,
        ...(c.data.existing
          ? [
              <RecordDialogTrigger dialog="delete">
                <Button label={t(c, 'delete')} variant="secondary" disabled={c.busy} />
              </RecordDialogTrigger>,
            ]
          : []),
        <RecordCloseTrigger>
          <Button label={t(c, 'cancel')} variant="secondary" />
        </RecordCloseTrigger>,
        <Button type="submit" form={formId} label={t(c, 'save')} variant="primary" loading={c.busy} />,
      ]}
    />
  ),
  dialogs: {
    delete: {
      title: (c) => t(c, 'delete'),
      view: (c) => <RecordFieldForm id="saved-filter-delete" kind={c.kind} command="delete" fields={[]} />,
      confirmation: {
        message: (c) => t(c, 'deleteBody'),
        label: (c) => t(c, 'delete'),
        cancelLabel: (c) => t(c, 'cancel'),
        form: () => 'saved-filter-delete',
        command: 'delete',
        variant: 'destructive',
      },
    },
  },
  commands: {
    save: {
      fn: 'product_backend.saveFilter',
      form: filterForm,
      input: (form, c) => ({
        id: c.data.id,
        listKey: c.data.listKey,
        name: String(form.get('name') ?? ''),
        shared: form.has('shared'),
        default: form.has('default'),
        state: c.data.state,
        expectedRevisionId: c.data.revisionId,
      }),
      after: 'close',
    },
    delete: {
      fn: 'product_backend.deleteFilter',
      input: (_form, c) => ({
        id: c.data.id,
        listKey: c.data.listKey,
        expectedRevisionId: c.data.revisionId,
      }),
      after: 'close',
    },
  },
}
export const filterModal = createRecordModal(filterModalDefinition)
