// The addresses, the record kind and the functions of the sales customers group, in one place.

export const LIST_PATH = '/admin/sales/customers'
/** The paged read behind the list; the browser posts the list's address to it. */
export const CUSTOMER_READ_PATH = `${LIST_PATH}/read`
/** A customer's own page, `new` when creating. */
export const customerPath = (id: string) => `${LIST_PATH}/${encodeURIComponent(id)}`
/** The page's one read: the record or the defaults, the choices, the credit summary and the history. */
export const customerContextPath = (id: string) => `${customerPath(id)}/context`
/** The route patterns of the page and its context read (`{id}` is the route's parameter). */
export const CUSTOMER_ROUTE = `${LIST_PATH}/{id}`
export const CUSTOMER_CONTEXT_ROUTE = `${CUSTOMER_ROUTE}/context`
export const CUSTOMER_KIND = 'sale.customer'
export const CUSTOMER_PAGE_ISLAND = 'sale.customer-page'

export const CUSTOMER_LIST_FN = 'sale.listCustomers'
export const CUSTOMER_GET_FN = 'sale.getCustomer'
export const CUSTOMER_SAVE_FN = 'sale.saveCustomer'
export const CUSTOMER_CREDIT_FN = 'sale.saveCustomerCredit'
export const CUSTOMER_CHOICES_FN = 'sale.getCustomerChoices'
