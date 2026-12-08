// The variant page, client side: the entry of the `product-variant.mjs` bundle
// (tools/build-backend-client.mjs). The server renders the page in its loading state
// (../page-shell.tsx) and this definition renders the record from one read (context.ts).
// General is the form in general-form.tsx; Media is the module's picture grid (../picture-grid.tsx),
// whose forms run the page's addImage, removeImage and reorderImages commands, as on the template page.

import { ActionGroup, Badge, Button, EmptyState, Section, Stack } from 'faifo-design'
import { RecordCloseTrigger } from '../../../../ui/client/record-form.tsx'
import {
  createRecordPage,
  recordIsland,
  type RecordContext,
  type RecordDefinition,
} from '../../../../ui/client/record-runtime.tsx'
import { createRecordPageRuntime } from '../../../../ui/client/record-page-runtime.ts'
import type { RecordPageIslandProps } from '../../../../ui/record-islands.tsx'
import { TEMPLATE_RECORD_LABELS } from '../template/labels.ts'
import {
  pictureAddForm,
  pictureGrid,
  pictureRemoveForm,
  pictureReorderForm,
  pictureReorderFormId,
  postedPictureOrder,
} from '../picture-grid.tsx'
import { variantForm, variantFormInput } from './form.ts'
import { VARIANT_FORM, VariantGeneralForm } from './general-form.tsx'
import { variantPath } from './paths.ts'
import type { VariantMedia, VariantPageData } from './types.ts'

type Context = RecordContext<VariantPageData>
type VariantPageProps = RecordPageIslandProps & { templateId: string; lang: string }

/** The forms the variant's picture grid sends with. */
const IMAGE_ADD_FORM = 'product-variant-image-add'
const IMAGE_REMOVE_FORM = 'product-variant-image-remove'

const VariantMediaTab = ({ context, media }: { context: Context; media: VariantMedia }) => {
  const word = (key: string) => context.t(`product_backend.${key}`)
  const { mediaExtension, record } = context.data
  // An archived variant keeps its pictures as they are, as an archived product does.
  const active = record.active !== false
  const adds = media.adds && active
  const removes = media.removes && active
  const reorders = media.reorders && active
  const grid = pictureGrid(context, {
    id: 'product-variant-image-file',
    name: 'image',
    label: word('ws.picture.variantImages'),
    form: IMAGE_ADD_FORM,
    removeForm: IMAGE_REMOVE_FORM,
    help: word('ws.picture.variantHelp'),
    images: media.images,
    cover: false,
    adds,
    removes,
    reorders,
  })
  return (
    <Section
      title={word('media.title')}
      description={word('media.description')}
      body={
        <Stack
          items={[
            grid ?? <EmptyState visual="start" title={word('ws.noImages')} message={word('media.empty')} />,
            ...mediaExtension.map((entry) => recordIsland(entry.island, { productId: record.id })),
            adds ? pictureAddForm(context, { id: IMAGE_ADD_FORM, command: 'addImage' }) : null,
            removes ? pictureRemoveForm(context, { id: IMAGE_REMOVE_FORM, command: 'removeImage' }) : null,
            reorders
              ? pictureReorderForm(context, {
                  id: pictureReorderFormId(IMAGE_ADD_FORM),
                  command: 'reorderImages',
                })
              : null,
          ]}
        />
      }
    />
  )
}

export const variantPageDefinition = (
  props: Pick<VariantPageProps, 'templateId' | 'id' | 'lang'>,
): RecordDefinition<VariantPageData> => ({
  kind: 'product.variant',
  labels: TEMPLATE_RECORD_LABELS[props.lang === 'en' ? 'en' : 'vi'],
  cache: false,
  pageRuntime: () => createRecordPageRuntime({ kind: 'product.variant' }),
  context: {
    route: (id) => `${variantPath(props.templateId, id)}/context?lang=${encodeURIComponent(props.lang)}`,
  },
  title: ({ data: { record } }) => record.name || record.defaultCode || record.id,
  // The facts that identify this variant: its template, then the combination as attribute
  // and value ("Màu sắc: Đỏ"), not as the key the database stores it under.
  description: ({ data, t }) =>
    [
      `${t('product_backend.variant.template')}: ${data.templateName}`,
      ...(data.record.values ?? []).map(({ attribute, value }) =>
        attribute ? `${attribute}: ${value}` : value,
      ),
    ].join(' · '),
  status: ({ data, t }) => {
    const archived = data.record.active === false
    return (
      <Badge
        label={t(archived ? 'product_backend.state.archived' : 'product_backend.state.active')}
        tone={archived ? 'neutral' : 'positive'}
      />
    )
  },
  pageActions: ({ tab, busy, data, t }) => (
    <ActionGroup
      actions={[
        <RecordCloseTrigger>
          <Button label={t('recordModal.back')} variant="secondary" />
        </RecordCloseTrigger>,
        // Media saves each picture as it is chosen; a viewer without the tab reads General.
        tab !== 'media' || !data.media ? (
          <Button
            label={t('product_backend.action.save')}
            form={VARIANT_FORM}
            type="submit"
            variant="primary"
            loading={busy}
          />
        ) : null,
      ]}
    />
  ),
  pageAside: ({ data }) =>
    data.collaboration.length
      ? data.collaboration.map((entry) =>
          recordIsland(entry.island, { resModel: 'product.Product', resId: data.record.id, lang: data.lang }),
        )
      : undefined,
  pageAsideLabel: ({ t }) => t('product_backend.variant.collaboration.label'),
  tabs: [
    {
      id: 'general',
      label: ({ t }) => t('product_backend.tabs.general'),
      view: (context) => <VariantGeneralForm context={context} />,
    },
    {
      id: 'media',
      label: ({ t }) => t('product_backend.tabs.media'),
      visible: ({ data }) => data.media !== null,
      view: (context) =>
        context.data.media ? <VariantMediaTab context={context} media={context.data.media} /> : null,
    },
  ],
  commands: {
    save: {
      route: variantPath(props.templateId, props.id),
      // The schema the route checks again; a refusal lands on its field without a request.
      form: variantForm,
      input: variantFormInput,
      after: 'refresh',
    },
    // A picture is the variant's own and the newest becomes the one its line and orders show,
    // as `addVariantImage` on the template page.
    addImage: {
      fn: 'product_media.attachMedia',
      upload: {
        image: (_form, c) => ({
          resModel: 'product.Product',
          resId: c.id,
          resField: 'media',
          public: 'false',
        }),
      },
      input: (_form, c, uploads) => ({
        id: uploads.image?.id ?? '',
        attachmentId: uploads.image?.id ?? '',
        productId: c.id,
        alt: uploads.image?.name ?? null,
        primary: true,
      }),
      after: 'refresh',
    },
    // The grid's Remove names the picture on its form; taking it off asks first.
    removeImage: {
      fn: 'product_media.removeMedia',
      confirm: (c) => c.t('product_backend.ws.removeImageBody'),
      input: (form) => ({ id: String(form.get('mediaId') ?? '') }),
      after: 'refresh',
    },
    // The grid's Move handles post every saved picture once, in the new order.
    reorderImages: {
      fn: 'product_media.reorderMedia',
      input: (form, c) => ({ productId: c.id, ids: postedPictureOrder(form) }),
      after: 'refresh',
    },
  },
})

export const variantPage = (props: VariantPageProps) =>
  createRecordPage(variantPageDefinition(props), { path: (id) => variantPath(props.templateId, id) })(props)
