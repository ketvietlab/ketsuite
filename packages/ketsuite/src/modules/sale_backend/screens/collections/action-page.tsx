// The page of one action: what the reader should know, the record it is about, and the form.

import type { Row, Translator } from '@ketvietlab/ketjs'
import { Link, Notice, QrCode, Stack, Text } from 'faifo-design'
import { RecordForm, RecordScreen, Surface } from '../../../../ui/index.ts'
import type { Frame, FormField } from '../../../../ui/index.ts'
import { inLocale } from '../../../backend/screen.ts'
import type { CollectionAction } from './forms.ts'
import { COLLECTION_PATH } from './paths.ts'

const str = (value: unknown) => String(value ?? '')

export type ActionPageInput = {
  _: Translator
  frame: Frame
  url: URL
  action: CollectionAction
  fields: FormField[]
  errors: string[]
  hidden: Record<string, string>
  current: Row | undefined
  choices: Row
  /** The payment QR the command answered, when this is the QR action. */
  qr: Row | undefined
}

/** What the payment-evidence rules say, as a warning above the collect form. */
function guidanceNotice({ _, action, choices }: ActionPageInput, label: (key: string) => string) {
  const guidance = choices.paymentGuidance as Row | undefined
  const text = (guidance?.[_.locale] ?? guidance?.en) as Row | undefined
  if (action !== 'collect' || !guidance || !text) return null
  return (
    <Surface
      body={
        <Stack
          items={[
            <Notice tone="warning" title={str(text.title)} message={str(text.message)} />,
            <Link href={str(guidance.source)} label={label('paymentGuidanceSource')} />,
          ]}
        />
      }
    />
  )
}

/** The QR the command made, or the notice that the account has none. */
function qrBlock(qr: Row | undefined, label: (key: string) => string) {
  if (!qr) return null
  return qr.available ? (
    <QrCode
      value={str(qr.payload)}
      label={label('qr')}
      caption={[qr.bank, qr.number, qr.holder, qr.amount, qr.content].filter(Boolean).join(' · ')}
    />
  ) : (
    <Notice tone="info" title={label('qr')} message={label('qrUnavailable')} />
  )
}

/** The page of the action. */
export function actionPage(input: ActionPageInput) {
  const { _, frame, url, action, fields, errors, hidden, current } = input
  const label = (key: string) => _(`sale_backend.collection.${key}`)
  return (
    <RecordScreen
      translator={_}
      title={label(action)}
      frame={frame}
      body={
        <Stack
          items={[
            guidanceNotice(input, label),
            qrBlock(input.qr, label),
            current ? (
              <Text variant="bodyMd">
                {str(current.name ?? current.reference ?? current.id)} ·{' '}
                {str(current.amount ?? current.cod ?? '')}
              </Text>
            ) : null,
            action === 'reverse' || action === 'cod' ? (
              <Notice tone="warning" title={label(action)} message={label('dangerHelp')} />
            ) : null,
            <Surface
              body={
                <RecordForm
                  inPlace={{ unknownResult: label('unknownResult') }}
                  errorTitle={label('saveFailed')}
                  id="collection-action"
                  action={`${url.pathname}${url.search}`}
                  submit={label('save')}
                  submitVariant="primary"
                  fields={fields}
                  hidden={hidden}
                  errors={errors}
                  cancelHref={inLocale(url, COLLECTION_PATH)}
                  cancelLabel={label('back')}
                />
              }
            />,
          ]}
        />
      }
    />
  )
}
