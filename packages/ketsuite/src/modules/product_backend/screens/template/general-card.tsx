import { Stack, Surface } from 'faifo-design'
import { FieldGroup } from './field-group.tsx'
import { isCombo } from './fields.tsx'
import { t } from './shared.ts'
import type { Context } from './types.ts'

export const GeneralCard = ({ context }: { context: Context }) => (
  <Surface
    title={t(context, 'general')}
    body={
      <Stack
        divided
        items={[
          <FieldGroup
            context={context}
            title={t(context, 'identity')}
            names={
              context.data.hasVariants
                ? ['name', 'type', 'categoryId', 'brandId']
                : ['name', 'defaultCode', 'barcode', 'type', 'categoryId', 'brandId']
            }
            description={context.data.hasVariants ? t(context, 'identityVariants') : null}
          />,
          <FieldGroup context={context} title={t(context, 'field.tagIds')} names={['tagIds']} columns={2} />,
          isCombo(context) ? (
            <FieldGroup
              context={context}
              title={t(context, 'field.comboIds')}
              names={['comboIds', 'uomId']}
              columns={2}
            />
          ) : null,
          <FieldGroup
            context={context}
            title={t(context, 'business')}
            names={[
              'saleOk',
              'purchaseOk',
              'saleVariantMode',
              ...(context.data.saleWarningsOn ? ['saleWarning'] : []),
            ]}
          />,
          <FieldGroup context={context} title={t(context, 'descriptionSection')} names={['description']} />,
        ]}
      />
    }
  />
)
