import { figures } from '../period/help-figures.ts'

/** The overview's guide (Help drawer), in Markdown. It describes ./view.tsx and ./read.ts; change it with them. */
export const overviewHelp = {
  vi: {
    title: 'Tổng quan bán hàng',
    source: `Mở **Bán hàng → Tổng quan** để biết hôm nay cần làm gì và tháng đang bán ra sao. Bốn ô trên cùng đếm báo giá nháp, báo giá đã gửi, đơn bán và đơn cần xuất hoá đơn; bấm ô nào thì mở danh sách đã lọc sẵn.

## Số liệu của tháng

Chọn một tháng ở hàng tab. Mỗi số so với tháng liền trước (mũi tên xanh là tăng):

- **Doanh số**: tổng tiền chưa thuế của đơn bán đã xác nhận có ngày đặt trong tháng, theo lịch của công ty. Báo giá và đơn đã huỷ không tính. Bấm để mở các đơn đó.
- **Đã xuất hoá đơn**: hoá đơn khách hàng đã ghi sổ trong tháng từ đơn bán, trừ hoá đơn hoàn tiền; hoá đơn đã đảo không tính.
- **Lợi nhuận gộp**: doanh số trừ giá vốn từng dòng, chỉ hiện với người được xem giá vốn. Dòng chưa có giá vốn không cộng vào và được đếm riêng.

${figures.vi}

## Đội, người bán và việc cần làm

**Chỉ tiêu đội** so số đã xuất hoá đơn của đơn thuộc đội với chỉ tiêu tháng đặt ở **Cấu hình → Đội bán hàng**; đội chưa đặt chỉ tiêu không có thanh tiến độ. **Doanh số theo người bán** xếp từ cao xuống; bấm một người hoặc một đội để mở đơn của họ trong tháng. **Báo giá sắp hết hạn** là báo giá đã gửi hết hạn trong 7 ngày tới hoặc đã hết hạn mà chưa xác nhận; mở báo giá để gia hạn hoặc chốt với khách.

Bấm **Phân tích** để xem theo quý, năm hoặc theo khách hàng, sản phẩm.`,
  },
  en: {
    title: 'Sales overview',
    source: `Open **Sales → Overview** to see what needs doing today and how the month is selling. The four tiles at the top count draft quotations, sent quotations, sales orders and orders to invoice; choose a tile to open its list already filtered.

## The month's figures

Choose a month in the tabs. Each figure is compared with the month before (a green arrow is a rise):

- **Sales**: the untaxed total of confirmed sales orders dated in the month, in the company's calendar. Quotations and cancelled orders do not count. Choose it to open those orders.
- **Invoiced**: customer invoices posted in the month from sales orders, less refunds; reversed invoices do not count.
- **Gross profit**: sales less each line's cost, shown only to readers who may see costs. Lines with no cost yet add nothing and are counted apart.

${figures.en}

## Teams, salespeople and to-dos

**Team targets** compare what a team's orders invoiced with the monthly target set under **Configuration → Sales teams**; a team without a target has no progress bar. **Sales by salesperson** runs from highest to lowest; choose a person or a team to open their orders of the month. **Quotations about to expire** are sent quotations expiring in the next 7 days, or already expired without being confirmed; open one to extend it or close the deal.

Choose **Analysis** to look by quarter, by year, or by customer and product.`,
  },
}
