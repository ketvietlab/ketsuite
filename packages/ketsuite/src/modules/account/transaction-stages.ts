import type { Ctx, Row } from '@ketvietlab/ketjs'

/** Escape the owning transaction before returning a business refusal to the caller. */
export class AccountingCommandRefused extends Error {
  readonly result: unknown
  constructor(result: unknown) {
    super('accounting command refused')
    this.result = result
  }
}

/**
 * Join accounting stages to an ALREADY OPEN transaction. This helper neither opens
 * nor commits a transaction; the caller owns rollback, locking and refusal mapping.
 * A stage's ctx.tx callback uses the same context/database, without a savepoint or
 * independent rollback. Every callback must be awaited. After writes, a handler
 * must propagate errors or return a refusal, never catch them and report success.
 *
 * A failure observed at a joined boundary poisons the whole command, even if its
 * handler later ignores it. Errors swallowed entirely inside a callback cannot be
 * observed here: the handler contract still applies. No adapter/KetJS nesting is
 * assumed. This local Ctx facade must be re-evaluated if Ctx gains hidden state.
 */
export async function joinAccountingTransaction(
  tx: Ctx,
  body: (joined: Ctx) => Promise<unknown>,
): Promise<Row> {
  let failed: { error: unknown } | undefined
  const joined: Ctx = {
    ...tx,
    tx: async <T>(stage: (ctx: Ctx) => Promise<T>): Promise<T> => {
      try {
        const result = await stage(joined)
        if ((result as Row | null)?.ok === false) failed ??= { error: new AccountingCommandRefused(result) }
        return result
      } catch (error) {
        failed ??= { error }
        throw error
      }
    },
  }
  const result = await body(joined)
  // Preserve the handler's business refusal when it translates a stage error.
  if ((result as Row | null)?.ok !== true) throw new AccountingCommandRefused(result)
  if (failed) throw failed.error
  return result as Row
}
