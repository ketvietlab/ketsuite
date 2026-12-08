import type { RelationManager } from 'faifo-design'

/** What the reader may do with payment terms from a picker, read by the page's context route. */
export type PaymentTermAccess = { list: boolean; create: boolean }

type Ask = (fn: string) => Promise<boolean>
type Manifest = { functions: Record<string, unknown> }

/**
 * The payment term functions the reader may call. A function counts only when it is composed
 * as well as allowed, since `allows` is true for a superuser even of a function that is not.
 */
export const paymentTermAccess = async (manifest: Manifest, may: Ask): Promise<PaymentTermAccess> => {
  const can = async (fn: string) => Boolean(manifest.functions[fn]) && (await may(fn))
  const list = await can('account.listPaymentTerms')
  return { list, create: list && (await can('account.createPaymentTerm')) }
}

/**
 * The manager and labels a payment term picker adds to its options: whoever may read the
 * company's terms searches them all, and whoever may also create one is offered a typed name
 * as a new term. A small dialog asks for its name and its days, and `account.createPaymentTerm`
 * makes a term that asks for the whole amount that many days after the document date; the new
 * term is chosen at once and the record runtime reads its context again, keeping what is being
 * entered. The function refuses any change to a term that exists, so the picker sets
 * `editable: false` and offers no Edit command. Terms in instalments, and every change to a
 * term, are set up on the payment terms screen.
 */
export const paymentTermPicker = (
  say: (key: string) => string,
  lang: string,
  access: PaymentTermAccess | undefined,
): {
  manager?: RelationManager
  labels: { createTitle: string; createNamed: string }
  help: string | null
} => {
  const word = (key: string) => say(`sale_backend.paymentTermPicker.${key}`)
  const labels = { createTitle: word('createTitle'), createNamed: word('createNamed') }
  if (!access?.list) return { labels, help: null }
  return {
    manager: {
      listFunction: 'account.listPaymentTerms',
      ...(access.create
        ? {
            saveFunction: 'account.createPaymentTerm',
            editable: false,
            saveDefaults: { lang },
            fields: [
              { name: 'name', label: word('name'), required: true },
              { name: 'nbDays', label: word('days'), required: true },
            ],
          }
        : {}),
    },
    labels,
    help: access.create ? word('help') : null,
  }
}
