import { productWithRecordSave } from '../product/record/save-extension.ts'
import { makeToOrderRecordSave } from './functions/make-to-order.ts'

/**
 * The product module whose page save also writes the variants' "Made to order" switches, in its
 * transaction. A composition that turns on `productBackendWith({ variantManufacturing: true })`
 * wraps its product module with this, since the page sends the switches with "Save changes".
 */
export const productWithMakeToOrder = <M extends Parameters<typeof productWithRecordSave>[0]>(module: M): M =>
  productWithRecordSave(module, makeToOrderRecordSave)
