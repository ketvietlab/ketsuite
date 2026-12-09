// A product's pictures as the design system's picture grid, for every record page of this module
// (the template page's own pictures and its variant lines, the variant page). The grid uploads the
// chosen image at once through its own form, shows it uploading or failed, asks before taking a
// saved picture off, and saves a new order from its Move handles. Its words are
// `product_backend.ws.picture.*`.

import { DropZone } from 'faifo-design'
import type { DropZonePictureItem, DropZonePictureLabels } from 'faifo-design'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { productImageUrl } from '../../../ui/client/product-image.ts'
import { RecordFieldForm } from '../../../ui/client/record-form.tsx'
import type { RecordContext } from '../../../ui/client/record-runtime.tsx'

/** A saved picture as a page's read gives it. */
export type ProductPicture = { mediaId: string; attachmentId: string; alt: string | null; primary: boolean }

// Only what a grid reads of its page, so a page of any record shape can draw one.
type PictureContext = Pick<RecordContext<unknown>, 't' | 'state' | 'fieldError' | 'busy' | 'kind'>

const word = (c: PictureContext, key: string, params?: Record<string, unknown>) =>
  c.t(`product_backend.ws.${key}`, params)

export const PICTURE_TYPES = 'image/png,image/jpeg,image/webp,image/gif'

const pictureLabels = (c: PictureContext): Partial<DropZonePictureLabels> => ({
  add: word(c, 'picture.add'),
  full: word(c, 'picture.full'),
  limit: word(c, 'picture.limit'),
  invalidType: word(c, 'picture.invalidType'),
  preview: word(c, 'picture.preview'),
  move: word(c, 'picture.move'),
  moved: word(c, 'picture.moved'),
  replace: word(c, 'picture.replace'),
  remove: word(c, 'picture.remove'),
  retry: word(c, 'picture.retry'),
  uploading: word(c, 'picture.uploading'),
  pending: word(c, 'picture.pending'),
  done: word(c, 'picture.done'),
  failed: word(c, 'picture.failed'),
  close: word(c, 'picture.close'),
})

/** The picture-grid card that stands for an image on its way up: the runtime's `upload:<form id>` state. */
const UPLOAD_CARD = 'upload:'

const tellUpload = (type: 'retry' | 'dismiss', form: string) =>
  document.dispatchEvent(new CustomEvent(`faifo:record-upload-${type}`, { detail: { form } }))

/**
 * Taking a picture off asks first: the remove form names the image and its command confirms.
 * The picture grid calls this from its own Remove button, after the page has rendered. The card of
 * an image that failed to upload is not saved, so its Remove only drops it.
 */
const removePicture = (removeForm: string) => (item: DropZonePictureItem) => {
  if (item.id.startsWith(UPLOAD_CARD)) {
    tellUpload('dismiss', item.id.slice(UPLOAD_CARD.length))
    return
  }
  const form = document.getElementById(removeForm)
  if (!(form instanceof HTMLFormElement)) return
  const field = form.elements.namedItem('mediaId')
  if (!(field instanceof HTMLInputElement)) return
  field.value = item.id
  form.requestSubmit()
}

/**
 * The form a grid's Move handles send with, named after the grid's add form (`form`), so a grid
 * cannot send another grid's order.
 */
export const pictureReorderFormId = (form: string) => `${form}-reorder`

/** How long a new order may take to come back before the grid stops waiting for it. */
const REORDER_WAIT_MS = 10_000

const savedOrder = (grid: Element): string[] =>
  Array.from(
    grid.querySelectorAll('[data-picture-id]'),
    (row) => row.getAttribute('data-picture-id') ?? '',
  ).filter((id) => id !== '' && !id.startsWith(UPLOAD_CARD))

/**
 * A Move handle's new order goes to the server through the reorder form (`product_media.reorderMedia`
 * takes every saved picture once). The promise settles when the page shows that order, so the
 * grid keeps focus on the handle and announces the move only once it is saved; a refused or lost
 * command rejects it, and the grid then says nothing.
 */
export const reorderPictures =
  (reorderForm: string, waitMs = REORDER_WAIT_MS) =>
  (ids: string[], item: DropZonePictureItem) => {
    const form = document.getElementById(reorderForm)
    const field = form instanceof HTMLFormElement ? form.elements.namedItem('ids') : null
    if (!(form instanceof HTMLFormElement) || !(field instanceof HTMLInputElement)) return
    const grid = Array.from(document.querySelectorAll('[data-picture-id]'))
      .find((row) => row.getAttribute('data-picture-id') === item.id)
      ?.closest('[data-ui="picture-grid"]')
    const order = ids.filter((id) => !id.startsWith(UPLOAD_CARD))
    field.value = JSON.stringify(order)
    form.requestSubmit()
    if (!grid) return
    const wanted = order.join('\n')
    const started = performance.now()
    return new Promise<void>((resolve, reject) => {
      const check = () => {
        if (!grid.isConnected || performance.now() - started > waitMs) reject(new Error('not reordered'))
        else if (savedOrder(grid).join('\n') === wanted) resolve()
        else requestAnimationFrame(check)
      }
      requestAnimationFrame(check)
    })
  }

const retryPicture = (item: DropZonePictureItem) => {
  if (item.id.startsWith(UPLOAD_CARD)) tellUpload('retry', item.id.slice(UPLOAD_CARD.length))
}

/**
 * The image being sent, or the one that failed, as the design system's own uploading or error card
 * (the runtime holds it under `upload:<form id>` until the saved picture replaces it).
 */
const uploadItem = (c: PictureContext, form: string): DropZonePictureItem | null => {
  const status = c.state(`${UPLOAD_CARD}${form}`)
  if (status !== 'uploading' && status !== 'error') return null
  const src = c.state(`${UPLOAD_CARD}${form}:src`)
  return {
    id: `${UPLOAD_CARD}${form}`,
    name: c.state(`${UPLOAD_CARD}${form}:name`),
    ...(src ? { thumbnailSrc: src, previewSrc: src } : {}),
    status,
    ...(status === 'error'
      ? { error: c.state(`${UPLOAD_CARD}${form}:error`) || word(c, 'picture.failed') }
      : {}),
    // Nothing to enlarge or replace on a card that is not saved, and nothing to take off while it
    // is still travelling: Remove only dismisses a failed one.
    disabledActions:
      status === 'uploading' ? ['preview', 'move', 'replace', 'remove'] : ['preview', 'move', 'replace'],
  }
}

const pictureItems = (
  c: PictureContext,
  images: readonly ProductPicture[],
  cover: boolean,
): DropZonePictureItem[] =>
  images.map((image, index) => ({
    id: image.mediaId,
    name:
      cover && image.primary
        ? word(c, 'cover')
        : image.alt || word(c, 'picture.numbered', { index: String(index + 1) }),
    thumbnailSrc: productImageUrl(image.attachmentId, 'thumb'),
    previewSrc: productImageUrl(image.attachmentId, 'medium'),
  }))

/**
 * A picture grid: the saved pictures, viewed in the design system's viewer, with a picker that
 * uploads the chosen image at once through its own form (`form`), a Remove that asks first
 * through another (`removeForm`) and Move handles that save a new order through a third
 * (`pictureReorderFormId(form)`). Whoever may not add, take off or reorder sees the pictures without that;
 * with nothing to show and nothing to add there is no grid.
 */
export const pictureGrid = (
  c: PictureContext,
  props: {
    id: string
    name: string
    label: string
    form: string
    removeForm: string
    help: string
    images: readonly ProductPicture[]
    /** The primary picture is named the cover (a template's own pictures). */
    cover: boolean
    adds: boolean
    removes: boolean
    reorders: boolean
  },
): JSXChild => {
  const sending = uploadItem(c, props.form)
  if (!props.adds && !props.images.length && !sending) return null
  return DropZone({
    variant: 'picture-grid',
    id: props.id,
    name: props.name,
    form: props.form,
    label: props.label,
    accept: PICTURE_TYPES,
    span: 'full',
    items: [...pictureItems(c, props.images, props.cover), ...(sending ? [sending] : [])],
    labels: pictureLabels(c),
    onRetry: retryPicture,
    // The grid draws Remove on every card once it has a handler, and a person who may not take saved
    // pictures off has none: a failed card then goes with Retry or the next pick.
    ...(props.removes ? { onRemove: removePicture(props.removeForm) } : {}),
    // The grid draws Move handles once there are two pictures and a handler.
    ...(props.reorders ? { onReorder: reorderPictures(pictureReorderFormId(props.form)) } : {}),
    help: props.adds ? props.help : null,
    error: c.fieldError(props.name),
    // Viewing and removing stay open to a viewer who may not upload; only the add tile goes.
    readOnly: !props.adds,
    disabled: c.busy,
  })
}

/** The form a grid uploads its chosen image with: the command receives the file as `uploads`. */
export const pictureAddForm = (
  c: PictureContext,
  props: { id: string; command: string; hidden?: Readonly<Record<string, string>> },
): JSXChild => (
  <RecordFieldForm
    id={props.id}
    kind={c.kind}
    command={props.command}
    dropzone={true}
    uploadCard={true}
    fields={[]}
    {...(props.hidden ? { hidden: props.hidden } : {})}
  />
)

/**
 * The form a grid's Move handles fill with every saved picture's id in the new order (`ids`, JSON)
 * and submit; `id` is `pictureReorderFormId` of the grid's add form, and `hidden` names whose
 * pictures they are when the command cannot tell.
 */
export const pictureReorderForm = (
  c: PictureContext,
  props: { id: string; command: string; hidden?: Readonly<Record<string, string>> },
): JSXChild => (
  <RecordFieldForm
    id={props.id}
    kind={c.kind}
    command={props.command}
    fields={[]}
    hidden={{ ...props.hidden, ids: '' }}
  />
)

/** The order a reorder form posted: every id once, as `product_media.reorderMedia` takes them. */
export const postedPictureOrder = (form: FormData): string[] => {
  try {
    const ids: unknown = JSON.parse(String(form.get('ids') ?? '[]'))
    return Array.isArray(ids) ? ids.map(String) : []
  } catch {
    return []
  }
}

/** The form a grid's Remove fills with the picture's `mediaId` and submits; its command asks first. */
export const pictureRemoveForm = (c: PictureContext, props: { id: string; command: string }): JSXChild => (
  <RecordFieldForm id={props.id} kind={c.kind} command={props.command} fields={[]} hidden={{ mediaId: '' }} />
)
