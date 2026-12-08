import { marked } from 'marked'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import { HelpDrawer, MarkdownContent } from 'faifo-design'
import { HELP } from '../../product_backend/screens/help-words.ts'

export const makeToOrderHelp = {
  vi: {
    title: 'Sản phẩm làm theo đơn',
    source: `## Dùng khi nào

Có những sản phẩm làm riêng cho từng đơn mà không có định mức, như giỏ quà mỗi giỏ một kiểu. Đưa sản phẩm đó vào danh sách này thì khi đơn bán có sản phẩm được xác nhận, hệ thống mở sẵn một **lệnh nháp không định mức** cho mỗi dòng đơn.

- Lệnh không định mức không có công đoạn và bắt đầu với lưới nguyên liệu trống. Xưởng thêm nguyên liệu và ghi tiêu hao khi làm.
- Sản phẩm có định mức đang dùng thì lệnh vẫn lấy nguyên liệu theo định mức đó, dù có trong danh sách hay không. Định mức chỉ là mặc định: trên lệnh vẫn thêm, bỏ hay đổi được nguyên liệu chưa ghi.
- Sản phẩm không có trong danh sách và định mức không bật **Làm theo đơn bán** thì đơn bán không tự mở lệnh; vẫn lập lệnh tay được.

## Sửa danh sách

Màn này mở từ bánh răng cấu hình Sản xuất. Người có quyền cấu hình thêm hoặc bỏ sản phẩm; người chỉ xem thấy danh sách nhưng không lưu được.

- Thêm dòng, tìm và chọn sản phẩm. Mỗi sản phẩm chỉ có một dòng.
- Muốn bỏ, chọn dòng rồi xoá. Bỏ khỏi danh sách không đổi lệnh đã mở trước đó.
- Bấm **Lưu danh sách** để lưu cả lưới.`,
  },
  en: {
    title: 'Products made to order',
    source: `## When to use it

Some products are made for each order without a bill of materials, such as gift baskets that are each different. With such a product on this list, confirming a sale of it drafts a **production order without a bill of materials** for each line of the sale.

- An order without a bill of materials has no operations and starts with no components. The floor adds components and records their use as it works.
- A product with a bill of materials in use still takes its components from it, listed or not. The bill of materials is only where the lines start: unused components can still be added, dropped or swapped on the order.
- A product neither listed nor with a bill of materials set to **Make to order** drafts no order from a sale; an order can still be planned by hand.

## Changing the list

Open this screen from Manufacturing settings. Configuration permission allows adding and removing products; viewers see the list but cannot save.

- Add a row, then search for and select the product. Each product has one row.
- To remove one, select its row and delete it. Removing a product does not change orders already drafted.
- **Save list** saves the whole grid.`,
  },
} as const

/** The guide's drawer, rendered in the content slot beside the page. */
export const MakeToOrderHelp = ({ lang }: { lang: 'vi' | 'en' }): TemplateResult => {
  const words = HELP[lang]
  const guide = makeToOrderHelp[lang]
  return (
    <HelpDrawer
      id="manufacturing-make-to-order-help"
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
