/** The collections guide (Help drawer), in Markdown. It describes ./workspace.tsx, ./action-*.tsx and ./proof-*.tsx; change it with them. */
export const collectionsHelp = {
  vi: {
    title: 'Thu tiền và đối soát',
    source: `Mở **Bán hàng → Thu tiền và đối soát** để theo dõi tiền khách trả cho đơn bán: tiền đã ghi nhận, tiền chờ đối soát và phần còn phải thu.

## Ba số đầu trang

- **Đã thu**: tiền đã được ghi nhận vào quỹ hoặc sổ ngân hàng.
- **Chờ đối soát**: chuyển khoản khách đã khai nhưng chưa khớp với sao kê ngân hàng.
- **Còn phải thu / COD**: phần của đơn còn lại sau hai số trên.

## Việc thường làm

1. **Thu tiền**: chọn đơn, quỹ và cách thu. Tiền mặt nhân viên giữ được ghi nhận ngay; chuyển khoản chỉ được ghi nhận khi đối soát khớp sao kê.
2. **Lập lệnh nộp**: nhân viên nộp tiền đang giữ cho quỹ. Nộp thiếu thì phần thiếu vẫn thuộc người giữ tiền.
3. **Đối soát chuyển khoản**: ghép một giao dịch ngân hàng báo Có với các khoản đã khai. Có thể gỡ đối soát khi ghép nhầm.
4. **Quỹ chi nhánh**: cấu hình quỹ, nộp tiền vào ngân hàng, kiểm quỹ và ghi nhận chênh lệch.
5. **COD**: đổi cách thu COD của vận đơn đã bàn giao. Bút toán cũ được đảo; bảng kê COD hoặc phiếu nộp đang hiệu lực phải được xử lý trước.

Mỗi nút chỉ hiện khi bạn có quyền thực hiện. Khoản chờ đối soát có thể rút hoặc từ chối; khoản đã có tiền thực nhận thì chốt theo số thực nhận.`,
  },
  en: {
    title: 'Collections and reconciliation',
    source: `Open **Sales → Collections and reconciliation** to follow the money customers pay for sales orders: money recorded, money waiting to be matched and what is still due.

## The three figures at the top

- **Received**: money already recorded in a fund or bank ledger.
- **Pending**: bank transfers a customer declared that are not yet matched to a bank statement line.
- **Remaining / COD**: what is left of the orders after the two figures above.

## What you usually do

1. **Collect payment**: choose the order, the fund and the way it was paid. Cash held by an employee is recorded at once; a bank transfer is recorded only when it matches the statement.
2. **Submit a hand-in**: an employee hands the cash they hold to the fund. A short hand-in leaves the shortage with the custodian.
3. **Match bank transfers**: pair an incoming bank transaction with the declarations. A wrong match can be reversed.
4. **Branch fund**: configure the fund, deposit cash at the bank, count the cash and post a difference.
5. **COD**: change how COD is collected on a handed-over shipment. The earlier entries are reversed; active COD statements and hand-ins must be resolved first.

A button shows only when you may use it. A pending declaration can be withdrawn or rejected; one with money actually received is closed at that amount.`,
  },
} as const
