import { marked } from 'marked'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import { HelpDrawer, MarkdownContent } from 'faifo-design'
import { HELP } from '../../product_backend/screens/help-words.ts'

export const productionOrderHelp = {
  vi: {
    title: 'Lệnh sản xuất',
    source: `## Trang lệnh

Trang cho biết lệnh làm sản phẩm gì, bao nhiêu, đang ở trạng thái nào, nguyên liệu đã dùng và các thao tác còn làm được. Khối **Làm gì** chỉ để đọc: thành phẩm, số lượng, **Đã làm** và ngày bắt đầu. Mỗi thao tác chỉ hiện với người có quyền làm nó.

## Nguyên liệu của lệnh nháp

Lệnh nháp có khối **Nguyên liệu**: số cần của từng nguyên liệu cho số lượng của lệnh, đã gồm hao hụt. Sản phẩm có định mức thì các dòng điền sẵn theo định mức; chưa có thì nhập tay. Sửa, thêm hoặc xoá dòng rồi bấm **Lưu thay đổi**, hoặc bấm thẳng **Xác nhận**.

- Sản phẩm **chưa có định mức**: xác nhận lệnh có nguyên liệu thì các dòng đó thành định mức đang dùng của sản phẩm (Linh hoạt, tính cho số lượng của lệnh). Lệnh xác nhận không có dòng nào thì không tạo định mức; nguyên liệu thêm khi làm.
- Sản phẩm **có định mức**: lệnh lấy đúng các dòng đã sửa. Định mức của sản phẩm chỉ đổi khi đánh dấu **Cập nhật định mức theo lệnh này** lúc xác nhận (cần quyền sửa định mức), với mọi loại định mức.

\`\`\`mermaid
flowchart TD
  A["Lệnh nháp"] --> N["Nguyên liệu: sửa, thêm, xoá"]
  N --> C["Xác nhận"]:::faifo-positive
  C --> Q("Sản phẩm có định mức?"):::faifo-decision
  Q -->|"Chưa"| S["Lưu các dòng thành định mức của sản phẩm"]
  Q -->|"Có"| U("Đánh dấu Cập nhật định mức?"):::faifo-decision
  U -->|"Có"| W["Ghi đè dòng của định mức đang dùng"]
  U -->|"Không"| K["Định mức giữ nguyên"]
\`\`\`

## Nguyên liệu thực dùng

Khi lệnh đang làm, khối **Nguyên vật liệu** là bảng nhập nhiều dòng: nhập số **Đã dùng** rồi bấm **Lưu nguyên liệu đã dùng** ngay dưới bảng. Số đã ghi chỉ tăng; nguyên liệu dư trả lại kho là thao tác riêng.

- Với mọi định mức: thêm nguyên liệu khác bằng **Thêm dòng**, xoá dòng chưa dùng bằng **Xóa dòng**. Dòng thêm cần 0 nên không bị Cảnh báo hay Chặn xét.
- Lệnh không có định mức và lệnh theo định mức **Linh hoạt**: lần ghi đầu, các dòng điền sẵn số định mức; đổi được sản phẩm của dòng chưa ghi. Dòng để nguyên được ghi đúng số đang hiện.
- Định mức **Cảnh báo** hoặc **Chặn**: dòng của định mức giữ sản phẩm. Cảnh báo cần đánh dấu xác nhận khi dùng quá định mức; Chặn từ chối.
- Số đã gõ chỉ thay **trên lệnh này**. Định mức của sản phẩm không đổi.

## Nhập kho thành phẩm

Khối **Thành phẩm** ghi **Đã làm x / y**. Nhập từng mẻ bằng **Nhập kho thành phẩm**; mỗi mẻ hàng theo lô có lô riêng.

## Nhập theo số cái

Nguyên liệu có quy đổi đếm trên biến thể (ví dụ 10 quả = 1,5 kg) nhập ở cột **Cái**. Máy chủ quy ra đơn vị kho theo quy đổi đang hiệu lực, làm tròn theo độ chính xác của đơn vị, và lưu số cái đã gõ cùng lần ghi. Số cái đã ghi không giảm được. Nguyên liệu không có quy đổi thì ô **Cái** khoá, nhập thẳng ở **Đã dùng**.

## Bán hàng ghi tiêu hao

Bán hàng đọc được danh sách và trang lệnh sản xuất nhưng không xem định mức, công đoạn, giá thành hay truy xuất lô. Bán hàng chỉ ghi tiêu hao trên lệnh mở từ đơn mình là người bán; trưởng bán hàng ghi trên mọi lệnh của đơn bán có người bán. Lệnh khác chỉ đọc, và máy chủ từ chối nếu vẫn gửi.

## Lệnh mở từ đơn bán

Đơn bán có sản phẩm làm theo đơn (như giỏ quà) mở một lệnh cho mỗi dòng khi xác nhận. Khối **Nguồn lệnh** ghi đơn bán đã mở lệnh. Mở lệnh từ khối **Sản xuất theo đơn** của đơn bán thì trang có nút **Quay lại** về đúng đơn đó, kể cả sau khi đã ghi tiêu hao hay đổi trạng thái lệnh.

## Thiếu tồn

Kho không đủ vẫn ghi được tiêu hao: phần thiếu lấy xuống dưới 0, tồn kho thành âm, và dòng nguyên liệu đó gắn **Thiếu tồn**. Lệnh vẫn làm và giao tiếp. Đơn bán của lệnh cũng thấy cờ **Thiếu tồn** trên lệnh, để kho bổ sung hoặc điều chỉnh tồn sau.

## Báo số

Mỗi lần ghi tiêu hao thêm một dòng vào **Các lần báo số**: ai ghi, ai ở xưởng báo số và số đã ghi của từng nguyên liệu. Bán hàng ghi thay xưởng phải chọn ai ở xưởng đã báo số; xưởng tự ghi thì người ghi là người báo. Lệnh chưa có lần nào hiện **Chưa báo số** trên đơn bán của nó; lệnh đã hủy thì không.`,
  },
  en: {
    title: 'Production order',
    source: `## The order's page

The page shows what the order makes and how many, its state, the components used and what can still be done. The **What to make** block is read-only: the product, the quantity, **Made** and the start date. Each action shows only to whoever may take it.

## A draft's materials

A draft has a **Materials** block: what each material is needed for the order's quantity, loss included. A product with a BOM starts from it; one without is typed in. Change, add or delete lines, then choose **Save changes**, or go straight to **Confirm**.

- A product **without a BOM**: confirming an order with materials makes them the product's BOM in use (Flexible, for the order's quantity). An order confirmed with no lines makes no BOM; its materials are added as it is made.
- A product **with a BOM**: the order takes the lines as changed. The product's BOM changes only when **Update the BOM from this order** is ticked on confirmation (BOM editors only), under every policy.

\`\`\`mermaid
flowchart TD
  A["Draft order"] --> N["Materials: change, add, delete"]
  N --> C["Confirm"]:::faifo-positive
  C --> Q("Has the product a BOM?"):::faifo-decision
  Q -->|"No"| S["The lines become the product's BOM"]
  Q -->|"Yes"| U("Update the BOM ticked?"):::faifo-decision
  U -->|"Yes"| W["The BOM in use takes the lines"]
  U -->|"No"| K["The BOM stays as it was"]
\`\`\`

## Components really used

While the order runs, the **Components** block is a grid: enter what was **Used**, then choose **Save materials used** right under it. Recorded use only grows; giving the excess back to stock is its own action.

- Under every BOM: add another material with **Add row**, and remove an unused line with **Remove rows**. An added line needs nothing, so neither Warn nor Block judges it.
- An order without a BOM or under a **Flexible** BOM: before the first record, its lines start from the BOM's figures, and a line nothing was recorded on may take another product. A line left alone is recorded as shown.
- A **Warn** or **Block** BOM's own lines keep their product. Warn asks for a confirmation when use exceeds the BOM; Block refuses it.
- What is typed changes **this order only**. The product's BOM does not change.

## Receiving finished goods

The **Finished goods** block reads **Made x / y**. Receive each batch with **Receive finished goods**; a lot-tracked product gets one lot per batch.

## Entering pieces

A component with a count conversion on its variant (for example 10 pieces = 1.5 kg) is entered in the **Pieces** column. The server converts it to the stock unit under the conversion in effect, rounded to the unit's precision, and keeps the pieces typed with the record. Recorded pieces cannot go down. A component without a conversion has **Pieces** locked and is entered under **Used**.

## Sales recording use

Sales reads the list and the pages of production orders, but not BOMs, operations, costs or lot tracing. A salesperson records use only on the orders of sales they are the salesperson of; a sales lead on every order of a sale that names a salesperson. Other orders are read-only, and the server refuses a record posted anyway.

## Orders opened by a sale

A sale of a product made to order (such as a gift basket) opens an order for each line when it is confirmed. The **Order source** card names the sale. Opened from the sale's **Made for this order** card, the page has a **Back** button to that sale, also after use is recorded or the order changes state.

## Short of stock

Use can be recorded when stock is short: what is missing is taken below zero, stock goes negative, and the component's line is marked **Short**. The order is still made and delivered. Its sale shows **Short of stock** on the order too, so stock can be replenished or adjusted afterwards.

## Use reports

Each record of use adds a row to **Use reports**: who recorded it, who on the floor reported the figures and what was recorded for each component. Sales recording for the floor must choose who on the floor reported the figures; the floor recording for itself reports its own figures. An order with no record yet shows **Not reported yet** on its sale; a cancelled one does not.`,
  },
} as const

/** The guide's drawer, rendered in the content slot beside the page. */
export const ProductionOrderHelp = ({ lang }: { lang: 'vi' | 'en' }): TemplateResult => {
  const words = HELP[lang]
  const guide = productionOrderHelp[lang]
  return (
    <HelpDrawer
      id="manufacturing-order-help"
      label={words.label}
      title={guide.title}
      closeLabel={words.close}
      body={
        <MarkdownContent
          source={guide.source}
          lexer={marked.lexer}
          headingOffset={1}
          labels={{
            diagram: words.diagram,
            table: words.table,
            source: words.source,
            loading: words.loading,
            error: words.error,
          }}
        />
      }
    />
  )
}
