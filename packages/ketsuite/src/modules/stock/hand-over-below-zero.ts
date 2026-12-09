import type { Ctx, FnSpec, Row } from '@ketvietlab/ketjs'
import {
  getShipmentHandler,
  handOverShipmentHandler,
  handOverShipmentsHandler,
  listDispatchQueueHandler,
  SHORT_HAND_OVER_EFFECTS,
  type HandOverBelowZero,
} from './functions/delivery.ts'

export type { HandOverBelowZero }

/** The functions whose hand-over or readiness the policy changes, with the handler each is built on. */
const WRAPPED: Record<string, (ctx: Ctx, args: Row, belowZero: HandOverBelowZero) => Promise<unknown>> = {
  handOverShipment: (ctx, args, belowZero) => handOverShipmentHandler(ctx, args, { belowZero }),
  handOverShipments: (ctx, args, belowZero) => handOverShipmentsHandler(ctx, args, { belowZero }),
  getShipment: (ctx, args, belowZero) => getShipmentHandler(ctx, args, { belowZero }),
  listDispatchQueue: (ctx, args, belowZero) => listDispatchQueueHandler(ctx, args, { belowZero }),
}
const ORIGINAL: Record<string, unknown> = {
  handOverShipment: handOverShipmentHandler,
  handOverShipments: handOverShipmentsHandler,
  getShipment: getShipmentHandler,
  listDispatchQueue: listDispatchQueueHandler,
}

/**
 * Stock whose hand-over may complete a delivery short of stock (owner 22-11-2026): when `belowZero` says
 * yes for the delivery, what its source lacks of a product not tracked by lot is taken below zero through
 * M11's one path (`completeDeliveryBelowZero`), and the parcel shows ready to hand over. The policy is
 * the server's alone: nothing in a request turns it on. A lot-tracked good still waits to be held.
 * `effects` are what the policy reads; a module they name that Stock does not depend on becomes optional.
 * Compose it on the plain Stock module, before any wrapper that runs after these functions (such as
 * `moduleWithSaleDeliveries`): it replaces their handlers.
 */
export function stockWithHandOverBelowZero<
  M extends { functions: Record<string, FnSpec>; depends?: readonly string[]; optional?: readonly string[] },
>(module: M, belowZero: HandOverBelowZero, effects: string[] = []): M {
  const functions = { ...module.functions }
  for (const [name, handler] of Object.entries(WRAPPED)) {
    const spec = functions[name]
    if (!spec) throw new Error(`stockWithHandOverBelowZero: no function ${name}`)
    if (spec.handler !== ORIGINAL[name])
      throw new Error(`stockWithHandOverBelowZero: ${name} is already wrapped; compose this first`)
    functions[name] = {
      ...spec,
      effects: [...new Set([...(spec.effects ?? []), ...SHORT_HAND_OVER_EFFECTS, ...effects])],
      handler: (ctx: Ctx, args: Row) => handler(ctx, args, belowZero),
    }
  }
  // What the policy reads of modules Stock does not know is a soft integration of the deployment's.
  const known = new Set(['stock', ...(module.depends ?? []), ...(module.optional ?? [])])
  const added = effects
    .map((effect) => effect.split(':')[1]?.split('.')[0] ?? '')
    .filter((name) => name && !known.has(name))
  return {
    ...module,
    functions,
    ...(added.length ? { optional: [...new Set([...(module.optional ?? []), ...added])] } : {}),
  } as M
}
