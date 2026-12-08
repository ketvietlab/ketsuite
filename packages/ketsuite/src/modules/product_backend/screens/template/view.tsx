import type { JSXChild } from '@ketvietlab/ketjs-view'
import { ActionGroup, Button, DescriptionList, LinkButton, Notice, Stack, Surface } from 'faifo-design'
import {
  RecordCloseTrigger,
  RecordDialogTrigger,
  RecordFieldForm,
} from '../../../../ui/client/record-form.tsx'
import { makeToOrderDrawn } from './variant-line.tsx'
import { variantPageHidden } from './variants-card.tsx'

import { FieldGroup } from './field-group.tsx'
import { isCombo } from './fields.tsx'
import { GeneralCard } from './general-card.tsx'
import { RECORD_COMMAND_FIELD } from '../../../../ui/client/record-runtime.tsx'
import { FORM_ID, PATH, can, editable, t } from './shared.ts'
import type { Context } from './types.ts'

import {
  activityCard,
  extensionCards,
  mediaCard,
  metrics,
  pictureForms,
  pricingCard,
  variantsCard,
  vendorsCard,
} from './cards.tsx'
import { inventoryCard } from './inventory-card.tsx'
export const body = (c: Context): JSXChild => {
  const accounting =
    c.data.accounts || c.data.invoicePolicy || c.data.tax ? (
      <Surface
        title={t(c, 'accounting')}
        body={
          <Stack
            items={[
              // Three equal columns: the two fields take the first two and the third stays empty. Labels
              // sit above their controls; the grid narrows with the design system's breakpoints.
              c.data.tax ? (
                <FieldGroup
                  context={c}
                  title={t(c, 'taxMapping')}
                  names={['taxId', 'organisationTaxId']}
                  columns={3}
                />
              ) : (
                ''
              ),
              c.data.accounts ? (
                <FieldGroup
                  context={c}
                  title={t(c, 'accountMapping')}
                  names={['incomeAccountId', 'expenseAccountId']}
                  columns={3}
                  description={t(c, 'accountInheritHelp')}
                />
              ) : (
                ''
              ),
              c.data.invoicePolicy ? (
                <DescriptionList
                  items={[
                    {
                      id: 'invoicePolicy',
                      label: t(c, 'invoicePolicy'),
                      value:
                        c.data.invoicePolicy === 'order' || c.data.invoicePolicy === 'delivery'
                          ? t(c, `invoicePolicy.${c.data.invoicePolicy}`)
                          : t(c, 'invoicePolicy.unknown'),
                    },
                  ]}
                />
              ) : (
                ''
              ),
            ]}
          />
        }
      />
    ) : (
      ''
    )
  if (c.creating) {
    const copied = c.data.duplicateCount ?? 0
    const cards = (
      <Stack
        items={[
          // The duplicate's variants are made when it is created; say so before the reader saves.
          copied > 0 ? (
            <Notice title={t(c, 'duplicateVariants', { count: copied })} message={''} tone="info" />
          ) : null,
          <GeneralCard context={c} />,
          pricingCard(c),
          isCombo(c) ? null : inventoryCard(c),
          accounting,
        ]}
      />
    )
    return <RecordFieldForm id={FORM_ID} kind={c.kind} command="create" fields={[]} body={cards} />
  }
  // The form spans the cards it edits and the ones between them; cards other modules
  // add carry forms of their own, so they follow it rather than sit inside it.
  const cards = (
    <Stack
      items={[
        metrics(c),
        // Fixed for a viewer, so the cards below keep their places while typing.
        ...(editable(c) && !can(c, 'save')
          ? [<Notice title={t(c, 'generalLockedTitle')} message={t(c, 'generalSetup')} tone="info" />]
          : []),
        <GeneralCard context={c} />,
        mediaCard(c),
        pricingCard(c),
        isCombo(c) ? null : inventoryCard(c),
        accounting,
        isCombo(c) ? null : variantsCard(c),
      ]}
    />
  )
  return (
    <Stack
      items={[
        editable(c) ? (
          <RecordFieldForm
            id={FORM_ID}
            kind={c.kind}
            command="save"
            fields={[]}
            hidden={{ ...variantPageHidden(c), ...makeToOrderDrawn(c) }}
            body={cards}
          />
        ) : (
          cards
        ),
        ...pictureForms(c),
        vendorsCard(c),
        ...extensionCards(c),
        activityCard(c),
      ]}
    />
  )
}
// ── Header ───────────────────────────────────────────────────────────────────

export const pageActions = (c: Context): JSXChild => {
  const back = (
    <RecordCloseTrigger
      children={<Button label={t(c, c.creating ? 'cancel' : 'back')} variant="secondary" />}
    />
  )
  if (c.creating)
    return (
      <ActionGroup
        actions={[
          back,
          <Button
            label={t(c, 'create')}
            type="submit"
            form={FORM_ID}
            name={RECORD_COMMAND_FIELD}
            value="create"
            variant="primary"
            loading={c.busy}
          />,
        ]}
      />
    )
  const archived = !c.data.record.active
  return (
    <ActionGroup
      actions={[
        back,
        can(c, 'duplicate') && can(c, 'save') ? (
          <LinkButton
            label={t(c, 'duplicate')}
            variant="secondary"
            href={`${PATH('new')}?duplicate=${encodeURIComponent(c.id)}&lang=${c.data.lang}`}
          />
        ) : (
          ''
        ),
        can(c, 'archive') ? (
          <RecordDialogTrigger
            dialog={archived ? 'restore' : 'archive'}
            children={
              <Button label={t(c, archived ? 'restore' : 'archive')} variant="secondary" disabled={c.busy} />
            }
          />
        ) : (
          ''
        ),
        editable(c) ? (
          <Button
            label={t(c, 'save')}
            type="submit"
            form={FORM_ID}
            name={RECORD_COMMAND_FIELD}
            value="save"
            variant="primary"
            loading={c.busy}
          />
        ) : (
          ''
        ),
      ].filter(Boolean)}
    />
  )
}
