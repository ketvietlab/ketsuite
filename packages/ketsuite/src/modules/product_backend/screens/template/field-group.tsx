import type { JSXChild } from '@ketvietlab/ketjs-view'
import { DescriptionList, Field, FormGrid, Section, Stack } from 'faifo-design'
import { factOf, formField } from './fields.tsx'
import { editable, t } from './shared.ts'
import type { Context } from './types.ts'

/** Show editable controls or the saved facts according to the viewer's access. */
export const FieldGroup = ({
  context,
  title,
  names,
  columns,
  description,
  actions,
}: {
  context: Context
  title: string
  names: string[]
  columns?: 1 | 2 | 3
  description?: string | null
  actions?: JSXChild
}) => {
  let body: JSXChild
  if (editable(context)) {
    const controls = names.map((name) => <Field {...formField(context, name)} />)
    body = columns === 1 ? <Stack items={controls} /> : <FormGrid columns={columns ?? 3} items={controls} />
  } else {
    body = (
      <DescriptionList
        columns="auto"
        items={names.map((name) => ({
          id: name,
          label: t(context, `field.${name}`),
          value: factOf(context, name),
        }))}
      />
    )
  }
  return <Section title={title} description={description ?? undefined} actions={actions} body={body} />
}
