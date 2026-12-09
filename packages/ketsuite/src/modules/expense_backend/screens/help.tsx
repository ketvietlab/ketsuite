import { HelpDrawer, MarkdownContent } from 'faifo-design'
import { marked } from 'marked'
import { HELP } from '../../product_backend/screens/help-words.ts'

const guide = {
  vi: {
    title: 'Khoản chi',
    source: `Mở **Bán hàng → Khoản chi** để ghi lại tiền chi nhánh chi cho việc vận hành: hoa, vật tư, nước uống, sửa chữa, vận chuyển. Mỗi khoản chi trả lời ba câu hỏi: chi cho việc gì (danh mục và chi nhánh), tiền từ đâu (quỹ chi nhánh, ngân hàng, nhân viên chi hộ hoặc tiền tạm ứng) và chứng từ nào chứng minh.

**Lập khoản chi.** Bấm **Tạo khoản chi**, nhập ngày (không sau hôm nay), chi nhánh, danh mục, nội dung và số tiền chưa thuế. Chọn nguồn tiền và chứng từ. Có hoá đơn thì chọn thuế GTGT đầu vào và nhập số hoá đơn. Không có hoá đơn thì chọn **Bảng kê 02/TNDN** (bắt buộc tên và số CCCD người bán) hoặc **Chi phí không được trừ**. Bấm **Lưu nháp** để sửa tiếp, hoặc **Gửi duyệt**.

**Chọn hoặc tạo danh mục.** Ô **Danh mục** tìm theo tên danh mục chi đang dùng; mỗi danh mục kèm số tài khoản chi phí. Người được thiết lập khoản chi gõ một tên chưa có thì chọn **Tạo “…”**, chọn **TK chi phí** rồi lưu: danh mục mới được chọn ngay, phần đang nhập của khoản chi vẫn giữ. Gõ tên đã có thì dùng lại danh mục đó, không tạo trùng. Người khác chỉ chọn được danh mục có sẵn; công ty chưa có danh mục nào thì màn báo cần người quản lý thêm.

**Duyệt.** Người có quyền duyệt mở khoản chi **Chờ duyệt** rồi bấm **Duyệt** hoặc **Từ chối** kèm lý do. Người lập không tự duyệt khoản chi của mình. Chưa có duyệt tự động theo hạn mức.

**Chi và ghi sổ.** Kế toán hoặc thủ quỹ mở khoản chi **Đã duyệt**, xem **Bút toán dự kiến** rồi bấm **Chi và ghi sổ**. Bút toán ghi Nợ tài khoản của danh mục và thuế GTGT đầu vào, ghi Có nguồn tiền:

| Nguồn tiền | Ghi Có |
| --- | --- |
| Quỹ chi nhánh | Tài khoản tiền của quỹ; tồn quỹ giảm ngay |
| Ngân hàng | Tài khoản tiền gửi của tài khoản ngân hàng |
| Nhân viên chi hộ | TK phải trả nhân viên (3388), theo nhân viên |
| Tiền tạm ứng | TK tạm ứng (141), theo nhân viên |

Chi từ quỹ bị chặn khi tồn quỹ không đủ. Kỳ kế toán đã khoá thì không ghi sổ được. Bấm lại khi mạng chập chờn không tạo bút toán thứ hai.

**Chờ hoá đơn.** Khoản chi đã ghi sổ với chứng từ **Chờ hoá đơn** hiện trong bộ lọc **Chờ hoá đơn**. Khi có hoá đơn, bấm **Bổ sung chứng từ**; bút toán đã ghi giữ nguyên.

**Cảnh báo.** Trang báo khi có khoản chi khác cùng số tiền, cùng ngày ở cùng chi nhánh hoặc cùng người bán, và khi tổng chi tiền mặt cho một người bán trong ngày từ 5.000.000 ₫.

**Huỷ.** Người lập huỷ khoản chi nháp hoặc đang chờ duyệt, kèm lý do. Khoản chi đã ghi sổ chỉ sửa bằng bút toán đảo ở Kế toán.

**Thiết lập.** Người quản lý mở **Cài đặt → Thiết lập khoản chi** để khai báo danh mục chi với tài khoản chi phí, sổ nhật ký chung, TK phải trả nhân viên và TK tạm ứng. Quỹ chi nhánh thiết lập ở **Thu tiền**.

Bạn chỉ thấy khoản chi của chi nhánh mình làm việc. Thiếu quyền thì trang báo bị từ chối quyền thay vì hiện dữ liệu.`,
  },
  en: {
    title: 'Expenses',
    source: `Open **Sales → Expenses** to record what a branch spends on running itself: flowers, supplies, drinking water, repairs, transport. Each expense answers three questions: what it was for (a category and a branch), where the money came from (the branch fund, a bank, an employee who paid, or an advance) and what document proves it.

**Record an expense.** Choose **New expense**, enter the date (not after today), branch, category, purpose and the amount before tax. Choose where the money came from and the document. With an invoice, choose the input VAT rate and enter the invoice number. Without one, choose **Purchase list 02/TNDN** (the seller name and ID number are required) or **Non-deductible cost**. Choose **Save draft** to keep editing, or **Send for approval**.

**Choose or create a category.** The **Category** field searches the active expense categories by name; each shows its expense account. Whoever may set up expenses can type a name that does not exist, choose **Create “…”**, pick the **Expense account** and save: the new category is chosen at once and the rest of the expense stays as typed. Typing a name in use reuses that category instead of creating a second one. Anyone else can only choose an existing category; while the company has none, the screen says a manager needs to add one.

**Approve.** Someone allowed to approve opens an expense **Awaiting approval** and chooses **Approve**, or **Refuse** with a reason. The requester cannot approve their own expense. There is no automatic approval below a threshold yet.

**Pay and post.** Accounting or the cashier opens an **Approved** expense, reads **Entry to post** and chooses **Pay and post**. The entry debits the category's account and input VAT, and credits the source of the money:

| Paid from | Credited |
| --- | --- |
| Branch fund | The fund's cash account; the fund balance drops at once |
| Bank | The bank account's liquidity account |
| Paid by an employee | Payable to employees (3388), by employee |
| Employee advance | Employee advances (141), by employee |

Paying from a fund is refused when the fund does not hold enough. A locked accounting period cannot be posted to. Pressing again on a flaky connection never writes a second entry.

**Invoice to come.** A posted expense whose document is **Invoice to come** appears under the **Invoice to come** filter. When the invoice arrives, choose **Record the document**; the posted entry stays as booked.

**Warnings.** The page warns when another expense has the same amount on the same day in the same branch or with the same seller, and when cash paid to one seller in a day reaches 5,000,000 ₫.

**Cancel.** The requester cancels a draft or an expense awaiting approval, with a reason. A posted expense is corrected only by a reversal in Accounting.

**Settings.** A manager opens **Settings → Expense settings** to declare categories with their expense accounts, the general journal, the payable-to-employees account and the advances account. Branch funds are set up in **Collections**.

You only see expenses of the branches you work in. Without permission the page says access is denied instead of showing data.`,
  },
}

export const ExpenseHelp = ({ lang }: { lang: 'vi' | 'en' }) => {
  const words = HELP[lang],
    content = guide[lang]
  return (
    <HelpDrawer
      id="expense-help"
      label={words.label}
      title={content.title}
      closeLabel={words.close}
      body={
        <MarkdownContent
          source={content.source}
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
