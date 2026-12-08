import { COLLECTION_PAGE_SIZE } from '../../../../ui/collection-state.ts'

/** The catalogue's address; isomorphic, so the client list and the server read agree on it. */
export const PRODUCT_LIST_PATH = '/admin/product/templates'
export const PRODUCT_LIST_PAGE_SIZE = COLLECTION_PAGE_SIZE

/** The ids the list's islands and its bulk form share with the shell's markup. */
export const BULK_FORM = 'product-template-bulk'
export const SEARCH_ID = 'product-template-filter'
export const RETRY_ID = 'product-list-retry'
/** The island's identity: a new read or URL from the shell is a new list. */
export const PRODUCT_LIST_KEY = ['read', 'href']
