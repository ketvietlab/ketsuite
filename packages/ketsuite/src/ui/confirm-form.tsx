// The hidden native form a ConfirmDialog submits through `confirmForm`. The dialog owns the visible
// confirmation; this form only carries the command's fields, so it renders no visible markup.

/** A POST form with one hidden input per field, addressed by the dialog's `confirmForm` id. */
export const ConfirmForm = ({
  id,
  action,
  fields,
}: {
  id: string
  action: string
  fields: Record<string, string>
}) => (
  <form id={id} method="post" action={action}>
    {Object.entries(fields).map(([name, value]) => (
      <input type="hidden" name={name} value={value} autocomplete="off" />
    ))}
  </form>
)
