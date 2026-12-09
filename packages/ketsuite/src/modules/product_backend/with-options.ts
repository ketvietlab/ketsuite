import productBackend from './index.ts'
import { productWorkspaceContextWith } from './screens/template/context.ts'

export type ProductBackendOptions = {
  /** Three inventory modes on one field; existing serial records remain readable. */
  combinedInventoryTracking?: boolean
  /** A packaging grid saved with the product, including variant-specific eligibility. */
  variantPackagings?: boolean
  /**
   * Each variant's line shows what manufacturing holds of it: its bill of materials in use and
   * whether a sale makes it to order. Read only where the manufacturing functions are composed
   * and the viewer may call them.
   */
  variantManufacturing?: boolean
  /**
   * A count ratio typed on each variant's line and saved with the page. `read` names the function
   * that answers the template's count setup (`ProductCountSetup`); the deployment wraps
   * `product.saveRecord` with `productWithRecordSave` so the save takes `variantCounts`.
   */
  variantCount?: { read: string }
}

/** Deployment-owned presentation choices; domain capabilities and permissions are unchanged. */
export function productBackendWith(options: ProductBackendOptions = {}) {
  if (
    !options.combinedInventoryTracking &&
    !options.variantPackagings &&
    !options.variantManufacturing &&
    !options.variantCount
  )
    return productBackend
  return {
    ...productBackend,
    routes: {
      ...productBackend.routes,
      '/admin/product/templates/{id}/context': productWorkspaceContextWith(options),
    },
  }
}
