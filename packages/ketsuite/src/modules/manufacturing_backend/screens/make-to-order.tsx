import type { Translator } from '@ketvietlab/ketjs'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import { html, renderIsland, trustedMarkup } from '@ketvietlab/ketjs-view'
import type { FaifoGridIslandConfig } from 'faifo-design'
import { islands as backendIslands } from '../../backend/islands.ts'
import { ketGridLocale } from '../../../ui/ket-grid-locale.ts'
import { Notice, RecordForm, Section, shell, stack, WorkspacePage } from '../../../ui/index.ts'
import { MakeToOrderHelp } from './make-to-order-help.tsx'
import type { Frame } from '../../../ui/index.ts'

/** One listed product, by its own name. */
export type MakeToOrderRow = { productId: string; product: string }

export type MakeToOrderData = {
  rows: MakeToOrderRow[]
  /** Whether the reader may change the list. */
  configure: boolean
  /** Whether the product picker may search the catalogue as the reader types. */
  searchProducts: boolean
}

export const MAKE_TO_ORDER_FORM = 'manufacturing-make-to-order'

const listGrid = (_: Translator, data: MakeToOrderData): FaifoGridIslandConfig => ({
  label: _('manufacturing_backend.makeToOrder.grid'),
  ...ketGridLocale(_.locale === 'en' ? 'en' : 'vi'),
  columns: [
    {
      key: 'productId',
      label: _('manufacturing_backend.field.product'),
      type: 'combobox',
      editable: data.configure,
      required: true,
      // A saved row is its product; another product is another row.
      lockedBy: 'saved',
      options: data.rows.map((row) => ({ value: row.productId, label: row.product })),
      ...(data.searchProducts
        ? { search: { listFunction: 'product.listVariants', labelField: 'displayName' } }
        : {}),
      width: 320,
      grow: 1,
    },
  ],
  rows: data.rows.map((row) => ({ id: row.productId, productId: row.productId, saved: true })),
  name: 'products',
  form: MAKE_TO_ORDER_FORM,
  visibleRows: 12,
  ...(data.configure ? { newRow: { productId: '', saved: false }, removable: true } : { readOnly: true }),
})

/**
 * The products a sale drafts an order for although they have no BOM in use (M11), behind the
 * settings gear beside the other manufacturing setup.
 */
export const makeToOrderScreen = (
  _: Translator,
  frame: Frame,
  data: MakeToOrderData,
  action: string,
  errors: string[] = [],
  saved = false,
): TemplateResult =>
  shell(
    _,
    _('manufacturing_backend.makeToOrder.title'),
    <WorkspacePage
      variant="operational"
      frame={frame}
      title={_('manufacturing_backend.makeToOrder.title')}
      body={stack([
        <MakeToOrderHelp lang={_.locale === 'en' ? 'en' : 'vi'} />,
        <Section
          title={_('manufacturing_backend.makeToOrder.grid')}
          body={stack([
            errors.length ? (
              <Notice
                tone="danger"
                title={_('manufacturing_backend.error.invalid')}
                message={errors.join(' ')}
              />
            ) : null,
            saved && !errors.length ? (
              <Notice
                tone="positive"
                title={_('manufacturing_backend.makeToOrder.saved')}
                message={_('manufacturing_backend.makeToOrder.savedHelp')}
              />
            ) : null,
            <Notice
              tone="info"
              title={_('manufacturing_backend.makeToOrder.rule')}
              message={_('manufacturing_backend.makeToOrder.ruleHelp')}
            />,
            html`${trustedMarkup(
              renderIsland(
                'backend.ket-grid',
                (props) => backendIslands['backend.ket-grid'].view!(props as never),
                { id: 'manufacturing-make-to-order-grid', config: listGrid(_, data) },
              ),
            )}`,
            data.configure ? (
              <RecordForm
                id={MAKE_TO_ORDER_FORM}
                action={action}
                hidden={{ action: 'save' }}
                fields={[]}
                submit={_('manufacturing_backend.makeToOrder.save')}
                submitVariant="primary"
              />
            ) : null,
          ])}
        />,
      ])}
    />,
    { ...frame, titled: false, topbar: false },
  )
