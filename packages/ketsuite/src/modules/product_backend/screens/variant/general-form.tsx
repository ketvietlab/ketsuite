import { recordIsland } from '../../../../ui/client/record-runtime.tsx'
import { Section, Surface, type FieldProps } from 'faifo-design'
import { RecordFieldForm } from '../../../../ui/client/record-form.tsx'
import type { RecordContext } from '../../../../ui/client/record-runtime.tsx'
import type { VariantPageData } from './types.ts'

export const VARIANT_FORM = 'product-variant-form'

export const VariantGeneralForm = ({ context }: { context: RecordContext<VariantPageData> }) => {
  const { record, unitPicker } = context.data
  const unit = record.uoms?.[0]
  const field = (name: string, value: string, type?: FieldProps['type']): FieldProps => ({
    id: `${VARIANT_FORM}-${name}`,
    name,
    label: context.t(`product_backend.field.${name === 'uomId' ? 'uom' : name}`),
    value: context.draft(name, value),
    type,
    error: context.fieldError(name),
  })
  const fields = [
    field('defaultCode', record.defaultCode ?? ''),
    field('barcode', record.barcode ?? ''),
    field('weight', String(record.weight ?? 0), 'decimal'),
    field('volume', String(record.volume ?? 0), 'decimal'),
  ]
  if ('cost' in record)
    fields.push(field('standardPrice', String(record.cost?.standardPrice ?? 0), 'decimal'))
  fields.push(
    {
      ...field('uomId', unit?.uomId ?? '', 'select'),
      control: recordIsland('backend.relation-select', {
        id: `variant-uom:${record.id}`,
        config: { ...unitPicker, value: context.draft('uomId', unit?.uomId ?? '') },
      }),
    },
    field('uomBarcode', unit?.barcode ?? ''),
  )
  return (
    <Section
      title={context.t('product_backend.tabs.general')}
      body={
        <Surface
          body={<RecordFieldForm id={VARIANT_FORM} kind={context.kind} command="save" fields={fields} />}
        />
      }
    />
  )
}
