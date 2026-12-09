import { VendorPricelistHelp } from '../screens/vendor-pricelist-help.tsx'
import {
  AppSwitcherHelp,
  Button,
  DropZone,
  Field,
  Notice,
  RecordActions,
  Stack,
  DataTable,
  Text,
} from 'faifo-design'
import type { IslandProps } from '@ketvietlab/ketjs-view'
import { createRecordModal, type RecordDefinition } from '../../../ui/client/record-runtime.tsx'
import { RecordCloseTrigger, RecordFieldForm } from '../../../ui/client/record-form.tsx'
import { PRODUCT_RECORD_LABELS } from '../../product_backend/record-labels.ts'
const words = {
  vi: {
    title: 'Nhập bảng giá',
    data: 'Dán CSV hoặc bảng tính',
    file: 'Tệp CSV/XLSX',
    hint: 'Tối đa 500 dòng. Cột: vendor, product, minQty, price, lead, validFrom, validTo, vendorCode, id. Mã NCC và SKU, không dùng tên. Tệp tối đa 96 KB; bảng dán 64 KiB. Chọn tệp sẽ ưu tiên tệp thay cho bảng dán.',
    preview: 'Xem trước',
    save: 'Lưu bảng giá',
    cancel: 'Đóng',
    valid: 'Bảng giá hợp lệ. Kiểm tra các dòng rồi lưu.',
    invalid: 'Sửa các dòng lỗi rồi xem trước lại.',
    row: 'Dòng',
    action: 'Thao tác',
    create: 'Tạo mới',
    update: 'Cập nhật',
    saved: 'Đã nhập bảng giá.',
    columnLabels: [
      'Mã NCC',
      'SKU',
      'Số lượng tối thiểu',
      'Đơn giá',
      'Ngày giao',
      'Từ ngày',
      'Đến ngày',
      'Mã hàng NCC',
      'ID',
    ],
    fileError: 'Không đọc được tệp hoặc tệp vượt 96 KB.',
  },
  en: {
    title: 'Import supplier prices',
    data: 'Paste CSV or spreadsheet',
    file: 'CSV/XLSX file',
    hint: 'At most 500 rows. Columns: vendor, product, minQty, price, lead, validFrom, validTo, vendorCode, id. Supplier codes and SKUs, not names. File limit 96 KB; paste 64 KiB. A selected file takes precedence over pasted data.',
    preview: 'Preview',
    save: 'Save prices',
    cancel: 'Close',
    valid: 'Prices are valid. Review the rows before saving.',
    invalid: 'Correct the errors and preview again.',
    row: 'Row',
    action: 'Action',
    create: 'Create',
    update: 'Update',
    saved: 'Supplier prices imported.',
    columnLabels: [
      'Supplier code',
      'SKU',
      'Minimum quantity',
      'Unit price',
      'Lead days',
      'Valid from',
      'Valid to',
      'Supplier item code',
      'ID',
    ],
    fileError: 'The file could not be read or exceeds 96 KB.',
  },
}
type Data = { lang: 'vi' | 'en' }
type Preview = {
  valid: boolean
  revision: string
  data: string
  fileName: string
  rows: { row: number; cells: string[] }[]
  errors: { row: number; column: string; code: string }[]
}
const submitted = (form: FormData) => ({
  data: String(form.get('fileData') || form.get('data') || ''),
  fileName: String(form.get('fileName') || ''),
})
const columns = ['vendor', 'product', 'minQty', 'price', 'lead', 'validFrom', 'validTo', 'vendorCode', 'id']
const formId = 'supplier-import-form'
export const supplierImportDefinition: RecordDefinition<Data> = {
  kind: 'purchase.supplierImport',
  observeDrafts: ['data', 'fileData', 'fileName'],
  size: 'large',
  cache: false,
  context: {
    route: () => '/admin/purchase/supplier-import/new/context',
    query: ['company', 'branch', 'lang'],
  },
  labels: () => {
    const lang = typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'vi'
    return { ...PRODUCT_RECORD_LABELS[lang], 'recordModal.saved': words[lang].saved }
  },
  title: (c) => words[c.data.lang].title,
  // The file is read in the browser into the hidden fileData/fileName fields. The record runtime keeps
  // no draft of hidden fields; their observed changes land in view state, so the view reads them there.
  body: (c) => {
    const w = words[c.data.lang],
      preview = c.outcome<Preview>('preview')
    return (
      <>
        <RecordFieldForm
          kind={c.kind}
          id={formId}
          command="preview"
          fields={[]}
          hidden={{ fileData: c.state('fileData', ''), fileName: c.state('fileName', '') }}
          body={
            <Stack
              items={[
                <DropZone
                  id="supplier-import-file"
                  name="file"
                  label={w.file}
                  accept=".csv,.xlsx"
                  disabled={c.busy}
                />,
                <Text>{c.state('fileName', '')}</Text>,
                <Field
                  id="supplier-import-data"
                  name="data"
                  type="textarea"
                  rows={8}
                  label={w.data}
                  help={w.hint}
                  value={c.draft('data', '')}
                  error={c.fieldError('data')}
                  disabled={c.busy}
                />,
                preview ? (
                  <Notice
                    tone={preview.valid ? 'positive' : 'warning'}
                    title={preview.valid ? w.valid : w.invalid}
                    message=""
                  />
                ) : null,
                ...(preview?.errors ?? []).map((error) => (
                  <Text tone="danger">{`${w.row} ${error.row} · ${error.column}: ${c.t(error.code).replaceAll('{row}', String(error.row)).replaceAll('{column}', error.column)}`}</Text>
                )),
                preview ? (
                  <DataTable
                    id={(row) => String(row.row)}
                    rows={preview.rows}
                    columns={[
                      { key: 'row', label: w.row, cell: (row) => String(row.row) },
                      ...columns.map((key, index) => ({
                        key,
                        label: w.columnLabels[index]!,
                        cell: (row: Preview['rows'][number]) => row.cells[index] ?? '',
                      })),
                      { key: 'action', label: w.action, cell: (row) => (row.cells[8] ? w.update : w.create) },
                    ]}
                  />
                ) : null,
              ]}
            />
          }
        />
        <VendorPricelistHelp lang={c.data.lang} id="supplier-import-help" />
      </>
    )
  },
  actions: (c) => {
    const w = words[c.data.lang]
    return (
      <RecordActions
        actions={[
          <AppSwitcherHelp label={c.data.lang === 'en' ? 'Help' : 'Hướng dẫn'} />,
          <RecordCloseTrigger>
            <Button label={w.cancel} variant="secondary" />
          </RecordCloseTrigger>,
          <Button
            type="submit"
            form={formId}
            name="__command"
            value="preview"
            label={w.preview}
            variant="secondary"
            disabled={c.busy}
          />,
          <Button
            type="submit"
            form={formId}
            name="__command"
            value="save"
            label={w.save}
            variant="primary"
            disabled={
              c.busy ||
              !c.outcome<Preview>('preview')?.valid ||
              c.outcome<Preview>('preview')?.data !== (c.state('fileData', '') || c.draft('data', '')) ||
              c.outcome<Preview>('preview')?.fileName !== c.state('fileName', '')
            }
          />,
        ]}
      />
    )
  },
  commands: {
    preview: { fn: 'purchase.previewSupplierImport', preview: true, input: submitted },
    save: {
      fn: 'purchase.importSupplierInfo',
      input: (form, c) => {
        const p = c.outcome<Preview>('preview'),
          current = submitted(form)
        return {
          ...current,
          expectedRevision: p?.data === current.data && p.fileName === current.fileName ? p.revision : '',
        }
      },
      after: 'close',
    },
  },
}
const modal = createRecordModal(supplierImportDefinition)
/** File decoding is disposable client work; the native record runtime owns drafts and commands. */
export const supplierImportModal = (props: IslandProps = {}) => {
  const controller = modal(props),
    mount = controller.mount
  return {
    ...controller,
    mount: (context: Parameters<NonNullable<typeof mount>>[0]) => {
      mount?.(context)
      let version = 0
      ;(context.root as unknown as HTMLElement).addEventListener(
        'change',
        async (event: Event) => {
          const input = event.target
          if (!(input instanceof HTMLInputElement) || input.id !== 'supplier-import-file') return
          const current = ++version,
            file = input.files?.[0],
            form = input.form
          if (!form) return
          const set = (name: string, value: string) => {
            const field = form.elements.namedItem(name)
            if (field instanceof HTMLInputElement) {
              field.value = value
              field.dispatchEvent(new Event('change', { bubbles: true }))
            }
          }
          set('fileData', '')
          set('fileName', '')
          if (!file) return
          const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>(`button[form="${formId}"]`))
          buttons.forEach((button) => {
            button.disabled = true
          })
          try {
            if (file.size > 96000) throw new Error('limit')
            const bytes = new Uint8Array(await file.arrayBuffer())
            if (current !== version || context.lifetime.aborted) return
            let binary = ''
            for (const byte of bytes) binary += String.fromCharCode(byte)
            set('fileData', btoa(binary))
            set('fileName', file.name)
          } catch {
            set('fileData', '!invalid')
            set('fileName', file.name)
          } finally {
            if (current === version) {
              const preview = document.querySelector<HTMLButtonElement>(
                `button[form="${formId}"][value="preview"]`,
              )
              if (preview) preview.disabled = false
            }
          }
        },
        { signal: context.lifetime },
      )
    },
  }
}
