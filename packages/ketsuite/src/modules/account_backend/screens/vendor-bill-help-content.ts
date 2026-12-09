// The vendor bills guide (Help drawer) in Markdown, kept apart from ./vendor-bill-help.tsx, which
// draws it. It describes ./vendor-bills-list.tsx and a vendor bill's ./move-detail.tsx, with the
// purchase order matching of ./bill-match.tsx when Purchase is composed.
export const vendorBillHelp = {
  vi: {
    title: 'Hoá đơn nhà cung cấp',
    source: `Hoá đơn và phiếu giảm của nhà cung cấp trong công ty đang chọn. Bấm một dòng để mở.

## Tiền tệ

Chứng từ, thu chi, tài khoản ngân hàng, sao kê và số dư đầu kỳ dùng **tiền tệ của sổ công ty**. Chưa hỗ trợ ngoại tệ, tỷ giá theo ngày, đối soát ngoại tệ hoặc đánh giá lại cuối kỳ. Chứng từ và tài khoản ngân hàng khác tiền tệ sổ công ty bị từ chối; không đổi nhãn tiền tệ để nhập dữ liệu ngoại tệ.

## Lập hoá đơn

- Từ đơn mua đã xác nhận: mở đơn mua rồi bấm **Tạo hoá đơn**. Hoá đơn lấy số đã nhận (hoặc số đã đặt, với hàng lập hoá đơn theo số đặt) và giá trên đơn mua.
- **Tạo mới** lập hoá đơn tay, không gắn đơn mua.

## Sửa dòng hoá đơn nháp từ đơn mua

Người có quyền cấu hình mua hàng chọn **Sửa dòng hoá đơn NCC**. Trong FaifoGrid, sửa số lượng, đơn giá trước chiết khấu và tỷ lệ chiết khấu. Số lượng, đơn giá lớn hơn 0; chiết khấu từ 0 đến dưới 100%. Không thay sản phẩm, tài khoản, đơn vị, không thêm/xoá dòng. Hoá đơn có dòng kế toán thêm riêng không được dựng lại qua lưới này.

Bấm **Xem trước đối chiếu** để xem thuế, tổng tiền, Vượt số lượng hoặc Lệch giá theo số vừa sửa; chưa lưu dữ liệu. **Lưu dòng** cập nhật cả dòng hàng, thuế và công nợ trong một lần. Ghi sổ vẫn kiểm dung sai và số đã nhận/được lập theo đơn mua. Nếu hoá đơn đã đổi, đóng rồi mở lại lưới và nhập lại; không ghi đè người khác. Hoá đơn đã ghi sổ không sửa được.

## Đọc danh sách

- **Trạng thái**: Nháp, Đã ghi sổ hoặc Đã huỷ. **Thanh toán**: Chưa thanh toán, Thanh toán một phần, Đã thanh toán hoặc Đã đảo.
- **Đối chiếu** (khi công ty dùng Mua hàng và bạn được xem đơn mua): **Khớp**, **Lệch đơn mua** hoặc **Đang tạm giữ**. Dấu — là hoá đơn không gắn đơn mua.

## Sửa hoá đơn lập tay

Sửa mặt hàng, ĐVT, số lượng, đơn giá, chiết khấu, thuế và tài khoản bằng FaifoGrid, rồi **Lưu bảng dòng**. Thành tiền, tổng theo thuế suất và bút toán dự kiến là số máy chủ tính ở lần lưu gần nhất. Lưu trước khi ghi sổ; sau ghi sổ dòng chỉ đọc. Lỗi chỉ ra số dòng và giữ dữ liệu đang nhập. Nếu người khác đã sửa, đối chiếu phần đang nhập rồi tải lại để lấy revision mới. Rail công nợ và quá hạn chỉ hiện khi có quyền đọc.

## Trên trang hoá đơn

- Hoá đơn nháp có **Ghi sổ**, **Huỷ** và **Lưu bảng dòng** cho chứng từ lập tay.
- Mục **Đối chiếu đơn mua** so từng dòng với đơn mua: số trên hoá đơn này với số được lập (bên dưới là số đã đặt và số đã lập hoá đơn trước), rồi giá đơn mua với giá hoá đơn (đều sau chiết khấu).
- Hoá đơn lệch thì **Ghi sổ** bị từ chối, câu báo nêu dòng lệch. Khi cần trao đổi với nhà cung cấp, bấm **Tạm giữ hoá đơn** và nêu lý do; xong thì **Bỏ tạm giữ**. Ghi sổ cũng tự bỏ tạm giữ.
- Dung sai giá đặt ở **Cài đặt → Cấu hình mua hàng**; để trống thì không so đơn giá.

\`\`\`mermaid
flowchart TD
  post("Bấm Ghi sổ") --> linked("Có dòng gắn<br>đơn mua?"):::faifo-decision
  linked -->|Không| done("Đã ghi sổ"):::faifo-positive
  linked -->|Có| match("Khớp số lượng<br>và đơn giá?"):::faifo-decision
  match -->|Có| done
  match -->|Không| refused("Bị từ chối, vẫn là nháp"):::faifo-danger
  refused --> hold("Tạm giữ, trao đổi<br>với nhà cung cấp"):::faifo-warning
\`\`\``,
  },
  en: {
    title: 'Vendor bills',
    source: `The active company's vendor bills and credit notes. Choose a line to open it.

## Currency

Documents, payments, bank accounts, statements and opening balances use the **company ledger currency**. Foreign currencies, daily exchange rates, foreign-currency reconciliation and period-end revaluation are not supported. Documents and bank accounts in another currency are refused; do not relabel foreign-currency data to import it.

## Creating a bill

- From a confirmed purchase order: open the order and choose **Create Bill**. The bill takes the received quantity (or the ordered one, for products billed on ordered quantities) and the order's price.
- **Create** enters a bill by hand, without a purchase order.

## Editing draft lines from a purchase order

With purchasing configuration permission, choose **Edit vendor bill lines**. Use FaifoGrid to edit quantity, unit price before discount and discount percentage. Quantity and price must be positive; discount is from 0 to below 100%. Products, accounts and units remain fixed; rows cannot be added or removed. Bills with manually added journal lines cannot be rebuilt by this grid.

Choose **Preview matching** to check taxes, totals, over-quantity and price mismatches without writing. **Save lines** updates goods, taxes and payable together. Posting still checks the order quantities and price tolerance. If another person changed the bill, close and reopen the grid, then enter your changes again. Posted bills cannot be edited.

## Reading the list

- **State**: Draft, Posted or Cancelled. **Payment**: Not Paid, Partially Paid, Paid or Reversed.
- **Matching** (when the company uses Purchase and you may read its orders): **Matches**, **Does not match** or **On hold**. A dash is a bill without a purchase order.

## Editing a manual bill

Edit product, unit, quantity, unit price, discount, tax and account in FaifoGrid, then **Save lines**. Line amounts, totals by tax rate and the expected entry reflect the last server save. Save before posting; posted lines are read-only. Refusals identify the row and retain your input. After a concurrent edit, compare your draft and reload for the new revision. Partner balances and overdue amounts require accounting read permission.

## On a bill

- A draft bill offers **Post**, **Cancel** and **Save lines** for manual bills.
- **Purchase order matching** compares each line with its order: this bill's quantity against the billable one (with what was ordered and billed before beneath it), then the order's price against the bill's (both after discount).
- A bill that does not match cannot be posted, and the message names the line. While you sort it out with the vendor, choose **Hold Bill** with a reason, then **Release Hold** when done. Posting also releases the hold.
- The price tolerance is set in **Settings → Purchasing settings**; leave it empty and prices are not compared.

\`\`\`mermaid
flowchart TD
  post("Post") --> linked("Lines from a<br>purchase order?"):::faifo-decision
  linked -->|No| done("Posted"):::faifo-positive
  linked -->|Yes| match("Quantity and<br>price match?"):::faifo-decision
  match -->|Yes| done
  match -->|No| refused("Refused, stays a draft"):::faifo-danger
  refused --> hold("Hold it while the<br>vendor corrects it"):::faifo-warning
\`\`\``,
  },
}
