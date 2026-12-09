// The page that attaches a payment proof to one collection: one file, one save.

import type { Translator } from '@ketvietlab/ketjs'
import { FileUpload, Notice, Stack } from 'faifo-design'
import { RecordForm, RecordScreen, Surface } from '../../../../ui/index.ts'
import type { Frame } from '../../../../ui/index.ts'
import { inLocale } from '../../../backend/screen.ts'
import { COLLECTION_PATH } from './paths.ts'

export function proofPage(_: Translator, frame: Frame, url: URL, failed: boolean) {
  const label = (key: string) => _(`sale_backend.collection.${key}`)
  return (
    <RecordScreen
      translator={_}
      title={label('uploadProof')}
      frame={frame}
      body={
        <Stack
          items={[
            failed ? (
              <Notice tone="warning" title={label('uploadProof')} message={label('proofFailed')} />
            ) : null,
            <Surface
              body={
                <RecordForm
                  action={`${url.pathname}${url.search}`}
                  enctype="multipart/form-data"
                  submit={label('save')}
                  submitVariant="primary"
                  cancelHref={inLocale(url, COLLECTION_PATH)}
                  cancelLabel={label('back')}
                  fields={[
                    {
                      name: 'file',
                      standaloneControl: true,
                      label: label('uploadProof'),
                      control: (
                        <FileUpload
                          id="collection-proof"
                          span="full"
                          name="file"
                          label={label('uploadProof')}
                          accept="image/png,image/jpeg,image/webp,application/pdf"
                          required
                          help={label('proofHelp')}
                        />
                      ),
                    },
                  ]}
                />
              }
            />,
          ]}
        />
      }
    />
  )
}
