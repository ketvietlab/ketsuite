import { ConfirmDialog, Field } from 'faifo-design'
import { HiddenPostForm } from '../../../../../ui/client/island-markup.tsx'
import { format } from '../format.ts'
import { BULK_FORM } from '../paths.ts'
import type { Wording } from '../present.ts'
import type { BulkProps, ListPhase } from '../types.ts'
import type { BulkAction } from './confirm.ts'

/** Rows one bulk edit can carry; more than this and the edit action is off. */
export const BULK_EDIT_LIMIT = 200

/** The toolbar that replaces the filters while rows are selected: edit, archive, delete. */
export const bulkBar = (bulk: BulkProps, wording: Wording, selected: number, phase: ListPhase) => ({
  bulkPresentation: 'replace' as const,
  bulk: {
    form: BULK_FORM,
    selectedCount: selected,
    summary: format(wording.labels.selected, { count: selected }),
    clearLabel: wording.labels['bulk.clear'],
    actions: (['edit', 'archive', 'delete'] as const)
      .filter((id) => bulk[id])
      .map((id) => ({
        id,
        label: wording.labels[`bulk.${id}`],
        name: 'action',
        value: id,
        variant: id === 'delete' ? ('destructive' as const) : ('secondary' as const),
        disabled: phase !== 'ready' || (id === 'edit' && selected > BULK_EDIT_LIMIT),
      })),
  },
})

/** The empty form the toolbar posts, present while no dialog holds the selection. */
export const bulkForm = (bulk: BulkProps, href: string) => (
  <HiddenPostForm id={BULK_FORM} action={bulk.action} fields={{ returnTo: href }} />
)

/** The dialog that asks first, carrying the selection and, for archive, the reason. */
export const bulkConfirmDialog = (
  bulk: BulkProps | null | undefined,
  wording: Wording,
  action: BulkAction,
  selected: string[],
  href: string,
) => {
  const { labels } = wording
  return ConfirmDialog({
    id: 'product-list-confirm',
    mode: 'client',
    title: format(labels[`confirm.${action}.title`], { count: selected.length }),
    message: labels[`confirm.${action}.message`],
    closeHref: href,
    closeLabel: labels['confirm.cancel'],
    confirmLabel: labels[`bulk.${action}`],
    confirmName: 'action',
    confirmValue: action,
    confirmForm: BULK_FORM,
    details: bulk ? (
      <HiddenPostForm
        id={BULK_FORM}
        action={bulk.action}
        fields={{
          returnTo: href,
          ...Object.fromEntries(selected.map((id) => [`selected.${id}`, '1'])),
        }}
      >
        {action === 'archive' ? (
          <Field
            id="product-bulk-reason"
            name="reason"
            type="textarea"
            label={labels['archiveReason']}
            required
            maxLength={500}
          />
        ) : null}
      </HiddenPostForm>
    ) : null,
    confirmVariant: action === 'delete' ? 'destructive' : 'primary',
  })
}
