import { marked } from 'marked'
import { HelpDrawer, MarkdownContent } from 'faifo-design'
import type { Translator } from '@ketvietlab/ketjs'
import type { JSXChild } from '@ketvietlab/ketjs-view'
import { shell } from '../../../ui/index.ts'
import type { Frame } from '../../../ui/index.ts'
import { HELP } from '../../product_backend/screens/help-words.ts'

// The bill of materials guide (Help drawer), in Markdown. It describes ./bom-view.tsx, its grids
// in ./bom-grid.tsx and the version commands of `manufacturing`; change it with them.
export const bomHelp = {
  vi: {
    title: 'Định mức nguyên liệu',
    source: `Một phiên bản định mức: thành phẩm, cho bao nhiêu (một mẻ), cách xử lý khi dùng quá, các **Công đoạn** và **Nguyên vật liệu** trong hai bảng nhập liệu.

\`\`\`mermaid
flowchart LR
  draft[Nháp] -- Gửi duyệt --> review[Chờ duyệt]
  review -- Người khác duyệt --> active[Đang dùng]
  review -- Trả lại --> draft
\`\`\`

## Đọc trang

- Dưới tiêu đề (mã và phiên bản) là dải **Thành phẩm**, **Biến thể**, **Phiên bản**, **Cho số lượng**. Bấm tên thành phẩm để về trang sản phẩm, bấm biến thể để về trang biến thể (chỉ khi bạn được xem danh mục sản phẩm; đang sửa dở thì trang hỏi trước khi rời).
- Thẻ **Định mức cho** giữ mã, số lượng một mẻ, đơn vị và cách xử lý khi dùng quá; thẻ **Làm theo đơn và kiểm tra** giữ cờ làm theo đơn bán, khối lượng mỗi cái, dung sai và khoảng pH.
- Khung bên phải tóm tắt định mức (tổng thời gian một mẻ, người đề xuất, người duyệt, ngày duyệt) và liệt kê mọi **Phiên bản**. Màn hẹp thì khung này xuống dưới bản ghi để các bảng giữ đủ cột; bảng rộng hơn khung thì cuộn ngang trong chính nó.

## Sửa

- Chỉ phiên bản **Nháp** sửa được. Sửa trong các bảng rồi bấm **Lưu**: hai thẻ trên và mọi bảng lưu cùng lúc; có một dòng sai thì không dòng nào được lưu, và lỗi ghi rõ bảng và số dòng.
- Bạn không sửa được thì các bảng vẫn hiện đủ dòng, chỉ để đọc.
- Mỗi nguyên liệu có số lượng cho một mẻ, **Hao hụt %** (0–50) và công đoạn dùng nó. Cột công đoạn (có khi định mức đã có công đoạn) chỉ có các công đoạn đã lưu: thêm công đoạn mới thì lưu trước rồi mới gán cho nguyên liệu.
- Mỗi công đoạn có khu sản xuất, số phút và cách tính: **Theo sản lượng** nhân số phút theo số lượng lệnh so với mẻ; **Cố định** giữ nguyên số phút cho mỗi lệnh (như ủ).
- Số cần của một nguyên liệu khi xác nhận lệnh = số lượng × (1 + hao hụt) × số lượng lệnh ÷ số lượng mẻ.

## Duyệt và phiên bản

- **Gửi duyệt** cần ít nhất một nguyên liệu và một lý do đổi định mức. Người gửi không tự duyệt. **Trả lại** cần lý do; lý do hiện trên bản nháp.
- Duyệt một phiên bản thì phiên bản đang dùng trước đó chuyển sang lưu trữ và trao lại mã. Lệnh đã xác nhận trên bản cũ giữ nguyên số của bản cũ.
- **Tạo bản mới** chép phiên bản đang dùng thành bản nháp kế tiếp. Khung **Phiên bản** liệt kê mọi bản cùng họ.`,
  },
  en: {
    title: 'Bills of materials',
    source: `One version of a bill of materials: the product, how much one batch makes, what happens when more is used, and its **Operations** and **Components** in two grids.

\`\`\`mermaid
flowchart LR
  draft[Draft] -- Submit --> review[In review]
  review -- Another person approves --> active[In use]
  review -- Send back --> draft
\`\`\`

## Reading the page

- Under the title (code and version) a strip reads **Finished product**, **Variant**, **Version** and **For quantity**. The product's name opens its product page and the variant opens the variant's page (only when you may read the catalogue; with unsaved edits the page asks before leaving).
- The **BOM for** card holds the code, the batch quantity, its unit and what happens when more is used; **Orders and checks** holds made-to-order, the weight of each piece, its tolerance and the pH range.
- The panel beside the record sums it up (time for a batch, requested by, approved by and on) and lists every **Version**. On a narrow screen the panel moves under the record so the grids keep their columns; a grid wider than its frame scrolls inside it.

## Editing

- Only a **Draft** version changes. Edit the grids and press **Save**: both cards and every grid save together; if one row is refused none is saved, and the refusal names the grid and the row.
- If you cannot edit, the grids still show every row, read-only.
- Each component has a quantity for one batch, a **Loss %** (0–50) and the operation that uses it. The operation column (shown once the BOM has operations) offers saved operations only: save a new operation before assigning components to it.
- Each operation has a work center, minutes and how they count: **By quantity** scales the minutes by the order against the batch; **Fixed** keeps them per order (like curing).
- A component's need when an order is confirmed = quantity × (1 + loss) × order quantity ÷ batch quantity.

## Approval and versions

- **Submit** needs at least one component and a reason for the change. Whoever submits does not approve. **Send back** needs a reason, shown on the draft.
- Approving a version archives the one in use, which hands over its code. Orders already confirmed on the old version keep its numbers.
- **New version** copies the version in use into the next draft. The **Versions** panel lists every version of the family.`,
  },
} as const

export function bomPageScreen(_: Translator, frame: Frame, island: JSXChild) {
  const lang = _.locale === 'en' ? 'en' : 'vi'
  const words = HELP[lang]
  return shell(
    _,
    _('manufacturing_backend.boms.title'),
    <>
      {island}
      <HelpDrawer
        id="manufacturing-bom-help"
        label={words.label}
        title={bomHelp[lang].title}
        closeLabel={words.close}
        body={
          <MarkdownContent
            source={bomHelp[lang].source}
            lexer={marked.lexer}
            headingOffset={1}
            labels={words}
          />
        }
      />
    </>,
    {
      ...frame,
      topbar: false,
      titled: false,
      ...(frame.applications ? { applications: { ...frame.applications, helpLabel: words.trigger } } : {}),
    },
  )
}
