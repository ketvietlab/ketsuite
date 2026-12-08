// A translator for an island: the messages the server sent with the answer, and `{name}` filled
// in as the server's translator does. A key it does not have reads as the key itself, so a gap
// shows in a test rather than as an empty cell.

import type { Translator } from '@ketvietlab/ketjs'

export function messageTranslator(messages: Readonly<Record<string, string>>, locale: string): Translator {
  const translate = ((key: string, params?: Record<string, unknown>) => {
    let value = messages[key] ?? key
    for (const [name, replacement] of Object.entries(params ?? {}))
      value = value.replaceAll(`{${name}}`, String(replacement))
    return value
  }) as Translator
  translate.locale = locale
  translate.has = (key: string) => key in messages
  translate.resolves = translate.has
  return translate
}
