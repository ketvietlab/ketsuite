type Row = Record<string, unknown>

/**
 * The carrier every company keeps for the parcels its own people take to customers. Provision gives each
 * company one, and a migration gives one to a company that has none, so a company always has a carrier to
 * start a parcel or a chat order with: with no other carrier it is the default. Its id is fixed per company
 * (`<prefix>-<companyId>`), so a rerun finds it after a rename, and Stock never archives it. It charges
 * nothing, and the employee who delivers holds the cash on delivery and hands it in to the branch fund
 * (`staff`, owner 13-12-2026): its only mode, so its parcels take it whatever the company's default mode,
 * and handing one over that collects needs the branch's fund and its custodian. The name, tariff and modes stay editable like any carrier's, and another
 * carrier can become the default.
 */
export const SELF_DELIVERY_CARRIER = {
  idPrefix: 'stock-self-delivery',
  names: { vi: 'Shop tự giao', en: 'Self delivery' },
  codes: { vi: 'TUGIAO', en: 'SELF' },
  codModes: ['staff'],
} as const

/** The id of a company's self-delivery carrier. */
export const selfDeliveryCarrierId = (companyId: string) => `${SELF_DELIVERY_CARRIER.idPrefix}-${companyId}`

/** True for a company's self-delivery carrier, the one carrier Stock does not archive. */
export const isSelfDeliveryCarrier = (carrier: Row): boolean =>
  Boolean(carrier.companyId) && carrier.id === selfDeliveryCarrierId(String(carrier.companyId))

export type SelfDeliveryCarrierPlan =
  /** The company has it already, renamed or edited included: nothing is rewritten. */
  | { status: 'exists' }
  /** Another carrier of the company already has its code or name: nothing is added beside it. */
  | { status: 'conflict'; field: 'code' | 'name' }
  /** What `stock.saveCarrier` is given. */
  | {
      status: 'create'
      carrier: {
        id: string
        code: string
        name: string
        baseFee: string
        extraKgFee: string
        codFeeRate: string
        codModes: string[]
        management: 'tenant'
      }
    }

/** What provision or a migration does for a company whose carriers (archived included) are `existing`. */
export const planSelfDeliveryCarrier = (
  companyId: string,
  existing: readonly Row[],
  locale: string,
): SelfDeliveryCarrierPlan => {
  const id = selfDeliveryCarrierId(companyId)
  if (existing.some((row) => row.id === id)) return { status: 'exists' }
  const lang = locale === 'en' ? 'en' : 'vi'
  const code = SELF_DELIVERY_CARRIER.codes[lang]
  const name = SELF_DELIVERY_CARRIER.names[lang]
  if (existing.some((row) => String(row.code ?? '').toUpperCase() === code))
    return { status: 'conflict', field: 'code' }
  if (existing.some((row) => String(row.name ?? '').toLowerCase() === name.toLowerCase()))
    return { status: 'conflict', field: 'name' }
  return {
    status: 'create',
    carrier: {
      id,
      code,
      name,
      baseFee: '0',
      extraKgFee: '0',
      codFeeRate: '0',
      codModes: [...SELF_DELIVERY_CARRIER.codModes],
      management: 'tenant',
    },
  }
}
