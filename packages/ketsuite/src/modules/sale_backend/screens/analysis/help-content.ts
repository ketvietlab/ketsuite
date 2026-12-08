import { figures } from '../period/help-figures.ts'

/** The analysis's guide (Help drawer), in Markdown. It describes ./view.tsx and ./read.ts; change it with them. */
export const analysisHelp = {
  vi: {
    title: 'Phân tích bán hàng',
    source: `Mở **Bán hàng → Phân tích** để xem doanh số theo kỳ. Ba ô chọn cạnh tiêu đề đọc thành một câu, ví dụ "Năm 2026 · Doanh số · Theo tháng": ô đầu chọn kỳ (một năm hoặc một quý), ô giữa chọn số đo (doanh số, số đơn, lợi nhuận gộp nếu bạn được xem giá vốn), ô cuối chọn cách nhóm (theo tháng, người bán, đội, khách hàng, sản phẩm). Đổi một ô là trang cập nhật ngay. Địa chỉ trang giữ lựa chọn nên có thể lưu hoặc gửi cho đồng nghiệp.

## Đọc số liệu

Các ô trên cùng so kỳ đã chọn với kỳ liền trước cùng độ dài. Doanh số là tiền chưa thuế của đơn đã xác nhận có ngày đặt trong kỳ; khi nhóm theo sản phẩm, mỗi sản phẩm cộng tiền các dòng của nó và đếm các đơn có dòng đó, nên tổng các nhóm số đơn có thể lớn hơn tổng số đơn. **Tỷ trọng** là phần doanh số của nhóm trong kỳ.

${figures.vi}

## Mở đơn phía sau một con số

Bấm một hàng hoặc một thanh để mở **Đơn bán hàng** đã lọc theo kỳ và nhóm đó; bộ lọc hiện trên thanh tìm kiếm để bạn bỏ hoặc thêm điều kiện. Nhóm **Không có người bán** và **Không thuộc đội** mở các đơn chưa gán. Lợi nhuận của nhóm chỉ cộng các dòng đã có giá vốn; ô trên cùng cho biết bao nhiêu dòng còn thiếu.`,
  },
  en: {
    title: 'Sales analysis',
    source: `Open **Sales → Analysis** to see sales by period. The three choices beside the title read as one phrase, such as "2026 · Sales · By month": the first picks the period (a year or a quarter), the second the measure (sales, orders, gross profit if you may see costs), the last how to group (by month, salesperson, team, customer, product). Changing one updates the page at once. The page address keeps your choices, so you can bookmark it or send it to a colleague.

## Reading the figures

The tiles at the top compare the chosen period with the one of the same length before it. Sales are the untaxed amounts of confirmed orders dated in the period; grouped by product, each product adds up its lines and counts the orders with such a line, so the groups' orders can add up to more than the total. **Share** is the group's part of the period's sales.

${figures.en}

## Open the orders behind a figure

Choose a row or a bar to open **Sales Orders** filtered to that period and group; the filters show in the search bar so you can lift or add conditions. **No salesperson** and **No team** open the orders not assigned. A group's profit adds only the lines that have a cost; the tile at the top says how many are missing.`,
  },
}
