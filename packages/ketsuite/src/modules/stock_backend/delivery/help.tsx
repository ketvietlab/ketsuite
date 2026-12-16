import { marked } from 'marked'
import { HelpDrawer, MarkdownContent } from 'faifo-design'

export type DeliveryScreen =
  | 'overview'
  | 'dispatch'
  | 'shipments'
  | 'shipment'
  | 'statements'
  | 'statement'
  | 'carriers'

const journey = {
  vi: `\`\`\`mermaid
flowchart TD
  A["Nháp"] -->|Đặt vận chuyển| B["Chờ bàn giao"]
  B -->|Bàn giao, phiếu xuất hoàn tất| C["Đang giao"]
  C -->|Giao thành công| D["Đã giao"]:::faifo-positive
  C -->|Giao không thành công| E["Giao không thành công"]:::faifo-warning
  E -->|Giao lại| C
  E -->|Hoàn hàng| F["Đã hoàn hàng"]:::faifo-danger
\`\`\``,
  en: `\`\`\`mermaid
flowchart TD
  A["Draft"] -->|Book| B["Booked"]
  B -->|Hand over, delivery completed| C["In transit"]
  C -->|Delivered| D["Delivered"]:::faifo-positive
  C -->|Delivery failed| E["Delivery failed"]:::faifo-warning
  E -->|Deliver again| C
  E -->|Return to warehouse| F["Returned"]:::faifo-danger
\`\`\``,
}
const settlement = {
  vi: `\`\`\`mermaid
flowchart TD
  A["Nháp<br>vận đơn đã giao hoặc hoàn<br>tới ngày đối soát"] -->|Ghi sổ| B["Chờ tất toán<br>Nợ 641 / Có 331"]
  B -->|Tất toán| C["Đã tất toán<br>331 và 1388 về 0"]:::faifo-positive
  A -->|Hủy| D["Đã hủy<br>vận đơn vào bảng khác"]:::faifo-danger
\`\`\``,
  en: `\`\`\`mermaid
flowchart TD
  A["Draft<br>shipments delivered or<br>returned up to its date"] -->|Post| B["To settle<br>debit 641, credit 331"]
  B -->|Settle| C["Settled<br>331 and 1388 cleared"]:::faifo-positive
  A -->|Cancel| D["Cancelled<br>shipments free for another"]:::faifo-danger
\`\`\``,
}

const guides: Record<DeliveryScreen, Record<'vi' | 'en', string>> = {
  overview: {
    vi: `## Tổng quan giao hàng
Mỗi dòng là một đơn vị vận chuyển công ty tự làm việc cùng: số vận đơn **chờ bàn giao**, **đang giao**, **không giao được**, **chờ đối soát**, tiền thu hộ trên các vận đơn đang đi đường và tiền hãng đang giữ (đã giao, chưa tất toán).

Mỗi ô số ở đầu trang mở đúng các vận đơn nó đếm: Chờ bàn giao, Đang giao, Không giao được, hoặc COD đang giao (đang giao và không giao được).

## Làm tiếp ở đâu
- **Vận hành giao hàng**: phiếu xuất tới khách chưa bàn giao cho hãng.
- **Danh sách vận đơn**: mọi vận đơn, vận đơn giao không thành công lên đầu.
- **Đối soát vận chuyển**: bảng đối soát với hãng, chỉ kế toán, quản lý kho và kiểm toán nội bộ thấy.

Hãng do nền tảng quản lý (đặt qua tài khoản của nhà cung cấp dịch vụ) chưa có trong đợt này.`,
    en: `## Delivery overview
Each row is a carrier the company deals with itself: shipments **to hand over**, **in transit**, **failed**, **to settle**, the cash on delivery on parcels under way and the cash the carrier holds (delivered, not yet settled).

Each figure at the top opens the shipments it counts: to hand over, in transit, failed, or COD under way (in transit and failed).

## Where to carry on
- **Delivery operations**: deliveries to customers not yet handed to a carrier.
- **Shipments**: every shipment, failed ones first.
- **Carrier statements**: statements with carriers, seen by accountants, stock managers and internal audit.

Carriers managed by the platform (booked through the service provider's own account) are not part of this release.`,
  },
  dispatch: {
    vi: `## Vận hành giao hàng
Danh sách các phiếu giao tới khách đã xác nhận mà chưa bàn giao cho hãng. Mỗi dòng ở một trong bốn tình trạng, theo thứ tự cần làm:

| Tình trạng | Nghĩa là |
|---|---|
| **Chờ bàn giao** | Vận đơn đã đặt, kho giữ đủ hàng (hoặc đơn được giao âm kho): bàn giao được. |
| **Chờ đặt vận chuyển** | Có vận đơn nháp: mở để đặt. |
| **Chưa có vận đơn** | Phiếu xuất chưa có vận đơn. |
| **Chờ đủ hàng** | Vận đơn đã đặt nhưng kho chưa giữ đủ cả phiếu. |

Dòng có vận đơn mở vận đơn; dòng chưa có mở phiếu xuất.

## Tạo nhiều vận đơn
Tick các phiếu rồi bấm **Tạo vận đơn** (tối đa 100 dòng mỗi lần). Mỗi phiếu được một vận đơn nháp với hãng mặc định, 1 kg, và thu hộ phần còn lại của đơn nếu đơn trả ngay khi nhận hàng. Phiếu đã có vận đơn hoặc không còn chờ giao được báo lại kèm lý do.`,
    en: `## Delivery operations
The confirmed deliveries to customers not yet handed to a carrier. Each row is in one of four statuses, in the order they need work:

| Status | Means |
|---|---|
| **To hand over** | Booked, all goods held (or an order allowed below zero): it can be handed over. |
| **To book** | A draft shipment: open it to book it. |
| **No shipment** | The delivery has no shipment yet. |
| **Waiting for goods** | Booked, but the warehouse does not hold the whole delivery yet. |

A row with a shipment opens the shipment; one without opens the delivery.

## Create many shipments
Tick deliveries and select **Create shipments** (up to 100 rows at a time). Each gets a draft with the default carrier, 1 kg and, for an order paid on delivery, what is left of the order as cash on delivery. Deliveries that have a shipment or no longer wait are listed with why.`,
  },
  shipments: {
    vi: `## Danh sách vận đơn
Mọi vận đơn của công ty: **Giao không thành công** lên đầu, rồi chờ bàn giao, nháp, đang giao, đã giao, đã hoàn, đã hủy. Lọc theo kho, hãng và tình trạng; tìm theo số vận đơn, mã vận đơn, khách hoặc phiếu xuất.

## Bàn giao nhiều vận đơn
Tick các vận đơn (tối đa 100, cùng một hãng và cùng một quỹ) rồi bấm **Bàn giao các vận đơn đã chọn**. Màn xác nhận mở ra trước khi ghi gì:

- Nhập **người giao tiền / bàn giao**; người nhận là bạn, lấy từ phiên đăng nhập.
- Với kiện chi nhánh ứng tiền thu hộ, nhập **tiền thực nhận** và phân bổ cho từng kiện. Kiện hãng thu hộ không đổi tiền, để 0.
- Tiền thực nhận khác số dự kiến thì phải ghi **lý do thiếu / thừa**.

Bấm **Xác nhận nhận tiền và bàn giao** thì cả nhóm ghi cùng nhau: phiếu xuất hoàn tất trọn phiếu, đơn bán cập nhật số đã giao và tiền ứng vào quỹ. Chỉ cần một kiện chưa đặt, chưa giữ đủ hàng hoặc vừa bị đổi là cả nhóm không được ghi; màn báo lỗi để bạn bỏ kiện đó ra rồi xác nhận lại. Bấm lại cùng biên bản khi mạng chập chờn không thu tiền hai lần.

${journey.vi}`,
    en: `## Shipments
Every shipment of the company: **Delivery failed** first, then booked, draft, in transit, delivered, returned and cancelled. Filter by warehouse, carrier and status; search by number, tracking code, customer or delivery.

## Hand many over
Tick shipments (up to 100, one carrier and one fund) and select **Hand over selected**. A confirmation screen opens before anything is written:

- Enter the **cash sender / handing person**; you are the receiver, taken from your session.
- For parcels whose cash the branch advanced, enter the **cash received** and split it across them. Parcels the carrier collects for move no cash and stay at 0.
- When the cash received differs from what was planned, give a **shortage / excess reason**.

**Confirm receipt and handover** writes the whole batch together: each delivery completes whole, the sales order counts it delivered and the advance reaches the fund. If a single parcel is not booked, not fully held or has just changed, nothing in the batch is written; the screen says which, so you can leave it out and confirm again. Sending the same receipt again on a flaky connection never collects twice.

${journey.en}`,
  },
  shipment: {
    vi: `## Người nhận
Tên, số điện thoại và địa chỉ được sao chép khi tạo vận đơn. Chọn Tỉnh/Thành phố rồi Phường/Xã và nhập số nhà/đường. Chỉ người có quyền vận đơn sửa được khi nháp. Thay đổi không sửa khách hàng hay đơn bán. Đặt vận chuyển chốt người nhận; muốn đổi hãy hủy rồi tạo vận đơn mới.

## Vận đơn
Một vận đơn chở một phiếu xuất tới khách. Vận đơn nháp chọn **đơn vị vận chuyển**, **khối lượng** (lớn hơn 0, tối đa 50 kg) và **thu hộ (COD)**, không quá phần còn lại của đơn bán sau các vận đơn khác. Phí hiện theo biểu phí của hãng.

## Các bước
1. **Đặt vận chuyển** khi phiếu xuất còn chờ giao: nhập mã vận đơn hãng cấp, hoặc bỏ trống để lấy số kế tiếp của hãng. Phí chốt từ đây; vận đơn chỉ còn đọc.
2. **Bàn giao** khi kho giữ đủ hàng: phiếu xuất hoàn tất trọn phiếu (không tách phiếu), hàng rời kho và giá vốn được ghi.
3. **Giao thành công**: tiền thu hộ lớn hơn 0 thì sổ ghi Nợ tiền hãng giữ hộ (1388, theo hãng) / Có phải thu khách (131) hôm nay.
4. **Giao không thành công** hỏi lý do; sau đó **Giao lại** hoặc **Hoàn hàng** (mở phiếu nhập trả của phiếu xuất, bỏ phí thu hộ).

**Hủy vận đơn** được khi chưa bàn giao: không tính phí, phiếu xuất quay lại hàng chờ giao. Kỳ kế toán đã khoá thì không ghi nhận giao thành công được.

## Giao âm kho
Đơn bán tạo từ hội thoại chat không bao giờ phải chờ kho: **Bàn giao** vận đơn của đơn này vẫn hoàn tất trọn phiếu dù kho thiếu hàng. Phần thiếu ghi trên một dòng riêng của phiếu (mã dòng kết thúc bằng \`:below-zero\`), tồn kho xuống dưới 0 và giá vốn ghi theo giá vốn hiện tại. Lần nhập hàng sau đó bù lại cả số lượng lẫn giá trị.
- Chỉ máy chủ quyết đơn nào được giao âm kho, theo nguồn của đơn; không có nút hay tuỳ chọn nào trên màn hình bật được.
- Sản phẩm theo lô vẫn phải giữ đủ hàng mới bàn giao được.
- Đơn bán tạo cách khác (nhân viên nhập, kênh bán khác) vẫn chờ đủ hàng như trước.
- Bàn giao nhiều vận đơn và nhận tiền ứng vẫn ghi cả nhóm cùng nhau: một kiện bị từ chối thì không kiện nào xuống âm.

## Mất hoặc hư hàng
Khi vận đơn **đang giao** hoặc **giao không thành công** mà hãng làm mất hay làm hư hàng, chọn **Báo mất/hư hàng**: ghi sự cố, mô tả, bên chịu trách nhiệm, số tiền đòi và **người xử lý** (bỏ trống thì là người báo). Thủ kho và quản lý kho báo, sửa, gửi hãng và ghi kết quả hãng trả lời. Kế toán và nhân viên bán hàng chỉ xem khiếu nại và bằng chứng.

- Từ lúc báo, vận đơn **khoá** giao thành công, giao lại, hoàn hàng, giao một phần và đổi cách thu. Hệ thống **không** tự ghi đã giao và **không** tự hoàn tiền.
- Nếu tài xế đã **ứng COD** cho công ty, khiếu nại ghi lại số đã ứng và bút toán ứng. Tiền ứng **vẫn treo** ở tài khoản ứng của hãng (3388) cho tới khi hãng trả lời, và phải thu khách (131) vẫn mở.
- **Đính kèm bằng chứng**: ảnh PNG, JPEG, WebP hoặc PDF, tối đa 5 MB mỗi tệp, 10 tệp. Tệp chỉ mở được qua khiếu nại.
- **Gửi hãng** ghi mã khiếu nại hãng cấp. **Ghi kết quả của hãng**: chấp nhận (số đồng ý không quá số đòi, trách nhiệm thuộc hãng) hoặc từ chối, kèm ghi chú.
- **Rút khiếu nại** khi tìm thấy hàng hoặc báo nhầm: vận đơn mở lại các bước như trước, giao thành công sau đó mới tất toán 3388.
- Hãng **từ chối** nghĩa là hãng không chịu trách nhiệm: vận đơn cũng mở lại như khi rút, để nhận hàng hoàn hoặc giao tiếp theo đường thường; 3388 tất toán đúng một lần ở bước đó.

Báo, gửi hãng, từ chối hay rút khiếu nại **không tạo bút toán**. Khi hãng **chấp nhận** bồi thường X, vận đơn giữ khoá và Kho ghi sổ ngay, đúng một lần, vào sổ nhật ký kho:
- **Bút toán bồi thường**: giá vốn hàng mất/hư chuyển sang **Hàng mất/hư chờ xử lý** (1381), lấy từ tài khoản đang giữ giá vốn (632 khi phiếu xuất đã ghi sổ, 156 khi chưa); hãng nợ X ở **Phải thu bồi thường** (1388, theo hãng); giá vốn lớn hơn X thì phần lỗ vào 811, X lớn hơn giá vốn thì phần dư vào 711.
- **Bút toán bù trừ**: tiền tài xế đã ứng (3388) bù trừ với phải thu bồi thường theo số nhỏ hơn; phần chênh còn lại đối soát với hãng.
- Phải thu khách (131) không đổi vì đơn không giao được. Thiếu tài khoản ở **Kế toán kho** thì Kho từ chối ghi kết quả chấp nhận và không ghi gì.

${journey.vi}`,
    en: `## Recipient
Name, phone and delivery address are copied when the shipment is created. Choose the province/city, its ward/commune and enter the street address. Only shipment operators may edit a draft. Changes never update the customer or sales order. Booking freezes the recipient; cancel and create a new shipment to change it.

## Shipment
A shipment carries one delivery to a customer. A draft chooses the **carrier**, the **weight** (above 0, at most 50 kg) and the **cash on delivery**, no more than what is left of the sales order after its other shipments. Fees follow the carrier's tariff.

## Steps
1. **Book** while the delivery waits: type the tracking code the carrier gave, or leave it empty for the carrier's next number. Fees are fixed from here; the shipment is read-only.
2. **Hand over** once all goods are held: the delivery completes whole (no backorder), the goods leave and their cost is posted.
3. **Delivered**: cash on delivery above 0 debits the cash held by the carrier (1388, by carrier) and credits the customer receivable (131) today.
4. **Delivery failed** asks why; then **Deliver again** or **Return to warehouse** (opens the return of the delivery and drops the COD fee).

**Cancel shipment** works until it is handed over: nothing is charged and the delivery is back in the queue. A locked accounting period refuses recording a delivery.

## Below zero
A sales order taken from a chat conversation never waits on the warehouse: **Hand over** of its shipment still completes the whole delivery when stock is short. What is missing goes on a line of its own (its id ends in \`:below-zero\`), stock goes below zero and its cost is posted at the current cost. A later receipt levels both quantity and value.
- Only the server decides which orders may go below zero, from where the order came; no button or option on the screen turns it on.
- A product tracked by lot must still be fully held to be handed over.
- Orders taken any other way (entered by staff, another sales channel) still wait for their goods as before.
- Handing over many shipments with a driver's advance still writes the batch together: if one parcel is refused, none goes below zero.

## Lost or damaged parcels
When a shipment **in transit** or **delivery failed** is lost or damaged by the carrier, select **Report lost or damaged**: record what happened, a description, who is responsible, the amount claimed and the **handler** (left empty, the reporter). Storekeepers and warehouse managers report, edit, send the claim and record the carrier's answer. Accounting and Sales only read the claim and its evidence.

- From the report on, the shipment **locks** delivering, delivering again, returning, partial delivery and changing how it collects. Nothing marks the parcel delivered and nothing refunds on its own.
- When the driver **advanced the COD** to the company, the claim records the advance and its entry. The advance **stays** on the carrier's advance account (3388) until the carrier answers, and the customer receivable (131) stays open.
- **Attach evidence**: PNG, JPEG, WebP or PDF, up to 5 MB each and 10 files. A file only opens through its claim.
- **Send to carrier** notes the carrier's claim number. **Record the carrier's answer**: accepted (the agreed amount at most the claimed one, the carrier responsible) or rejected, with a note.
- **Withdraw claim** when the parcel turns up or was reported by mistake: the shipment's steps open again, and delivering it then clears 3388.
- A **rejected** claim means the carrier answers for nothing: the shipment opens again as after a withdrawal, so the return is received or delivery goes on the usual way, and that step clears 3388 exactly once.

Reporting, sending, rejecting or withdrawing a claim **posts nothing**. When the carrier **accepts** compensation X, the shipment stays locked and stock posts at once, exactly once, in the stock journal:
- **Compensation entry**: the cost of the lost or damaged goods moves to **Lost or damaged goods pending** (1381) out of the account holding it (632 when the delivery posted, 156 when it did not); the carrier owes X on **Compensation receivable** (1388, by carrier); cost above X is a loss on 811, X above cost is income on 711.
- **Offset entry**: the driver's advance (3388) offsets the compensation receivable by the smaller amount; what is left settles with the carrier.
- The customer receivable (131) does not change, as the order was not delivered. With an account missing in **Stock accounting**, stock refuses the acceptance and writes nothing.

${journey.en}`,
  },
  statements: {
    vi: `## Đối soát vận chuyển
Các bảng đối soát với hãng: nháp, chờ tất toán, đã tất toán, đã hủy; mới nhất trước trong mỗi tình trạng. Mỗi dòng cho số vận đơn, tiền thu hộ, tổng phí và **COD trừ phí**.

Kế toán và chủ doanh nghiệp lập, ghi sổ và tất toán; quản lý kho và kiểm toán nội bộ chỉ xem. Thủ kho và bán hàng không thấy màn này.

${settlement.vi}`,
    en: `## Carrier statements
Statements with carriers: draft, to settle, settled and cancelled; the latest first within each. Each row gives its shipments, cash on delivery, fees and **COD less fees**.

Accountants and the owner draw them up, post and settle them; stock managers and internal audit read them. Storekeepers and sales do not see this screen.

${settlement.en}`,
  },
  statement: {
    vi: `## Bảng đối soát
Chọn **đơn vị vận chuyển** và **ngày đối soát** (không sau hôm nay): bảng lấy mọi vận đơn của hãng đã giao hoặc đã hoàn tới ngày đó và chưa nằm trên bảng nào khác. Vận đơn hoàn hàng không thu hộ, chỉ tính phí vận chuyển. Lưu lại bảng nháp thì thêm vận đơn mới phát sinh; trang báo số vận đơn đang chờ.

## Ghi sổ và tất toán
- **Ghi sổ**: phí lớn hơn 0 thì ghi Nợ chi phí vận chuyển (641) / Có phải trả hãng (331) ngày đối soát.
- **Tất toán** vào một ngày từ ngày đối soát tới hôm nay, qua sổ ngân hàng hoặc tiền mặt: phí trừ vào tiền thu hộ (Nợ 331 / Có 1388); hãng chuyển phần còn lại vào ngân hàng, hoặc công ty trả hãng khi phí lớn hơn tiền thu hộ.
- **Hủy** bảng nháp hỏi lý do; vận đơn trên bảng được đưa vào bảng khác.

Kỳ đã khoá thì không ghi sổ hay tất toán được; không có gì được ghi.

${settlement.vi}`,
    en: `## Carrier statement
Choose the **carrier** and the **statement date** (not after today): the statement takes every shipment of the carrier delivered or returned up to that day and on no other. A returned shipment collects nothing; only its carrying is charged. Saving a draft again adds what came since; the page counts what is waiting.

## Post and settle
- **Post**: fees above 0 debit carrying cost (641) and credit the carrier payable (331) on the statement date.
- **Settle** on a day from the statement date to today, through a bank or cash journal: the fees come off the cash collected (debit 331, credit 1388); the carrier pays the rest into the bank, or the company pays the carrier when the fees are more.
- **Cancel** asks why and only drops a draft; its shipments go on another statement.

A locked period refuses posting and settling; nothing is written.

${settlement.en}`,
  },
  carriers: {
    vi: `## Đơn vị vận chuyển
Các hãng công ty tự làm việc cùng, mỗi hãng có **mã** (2 đến 10 chữ cái hoặc chữ số, cố định sau khi tạo), **tên** và **biểu phí**: phí kg đầu, phí mỗi kg bắt đầu thêm và phí thu hộ (%, tối đa 10%).

- Luôn có một **hãng mặc định**, được chọn sẵn cho vận đơn mới; hãng đầu tiên là mặc định. Không ngừng dùng hãng mặc định.
- Mỗi hãng là một đối tác trên sổ: tiền thu hộ hãng giữ và phí hãng tính đều theo tên hãng.
- **Ngừng dùng** thì hãng không nhận vận đơn mới và rời ô chọn; vận đơn đang giao và bảng đối soát của hãng vẫn làm tiếp. **Dùng lại** khi cần.
- Biểu phí mới áp cho vận đơn đặt sau; vận đơn đã đặt giữ phí lúc đặt.
- Mỗi công ty luôn có hãng **Shop tự giao** cho kiện người của công ty tự đi giao: hệ thống tạo sẵn, phí 0, tiền thu hộ do **nhân viên giao hàng giữ rồi nộp về quỹ chi nhánh** (bàn giao kiện có thu hộ cần chọn quỹ chi nhánh và người giữ tiền; kiện không thu hộ thì không cần quỹ). Chưa có hãng nào khác thì đây là hãng mặc định. Sửa được tên, biểu phí, cách thu hộ và chọn hãng khác làm mặc định, nhưng **không ngừng dùng** được.

Quản lý kho và chủ doanh nghiệp sửa được; vai trò khác chỉ xem.`,
    en: `## Carriers
The carriers the company deals with itself, each with a **code** (2 to 10 letters or digits, fixed once added), a **name** and a **tariff**: the first kilogram, each kilogram begun after it and the COD fee (%, at most 10%).

- There is always one **default carrier**, chosen for every new shipment; the first carrier is the default. The default cannot be archived.
- Each carrier is a partner on the books: the cash it holds and the fees it charges are under its name.
- **Archive** takes it out of the choices and off new shipments; its shipments under way and its statements carry on. **Use again** when needed.
- A new tariff applies to shipments booked after; booked ones keep their fees.
- Every company always has a **Self delivery** carrier for parcels its own people deliver: the system adds it, it charges nothing, and the **employee who delivers holds** its cash on delivery **and hands it in to the branch fund** (handing over a parcel that collects needs the branch fund and who holds the cash; one that collects nothing needs no fund). With no other carrier it is the default. Its name, tariff and collection modes can be edited and another carrier can become the default, but it **cannot be archived**.

Stock managers and the owner edit; other roles read.`,
  },
}

const TITLES: Record<DeliveryScreen, Record<'vi' | 'en', string>> = {
  overview: { vi: 'Tổng quan giao hàng', en: 'Delivery overview' },
  dispatch: { vi: 'Vận hành giao hàng', en: 'Delivery operations' },
  shipments: { vi: 'Danh sách vận đơn', en: 'Shipments' },
  shipment: { vi: 'Vận đơn', en: 'Shipment' },
  statements: { vi: 'Đối soát vận chuyển', en: 'Carrier statements' },
  statement: { vi: 'Bảng đối soát', en: 'Carrier statement' },
  carriers: { vi: 'Đơn vị vận chuyển', en: 'Carriers' },
}

/** K45–K48: each shipping screen's guide, in the content slot of its page. */
export function DeliveryHelp({
  lang,
  screen,
  id,
}: {
  lang: 'vi' | 'en'
  screen: DeliveryScreen
  id?: string
}) {
  const vi = lang === 'vi'
  return (
    <HelpDrawer
      id={id ?? `stock-delivery-${screen}-help`}
      label={vi ? 'Hướng dẫn màn hình' : 'Screen help'}
      title={TITLES[screen][lang]}
      closeLabel={vi ? 'Đóng' : 'Close'}
      body={
        <MarkdownContent
          source={guides[screen][lang]}
          lexer={marked.lexer}
          headingOffset={1}
          labels={{
            diagram: vi ? 'Sơ đồ' : 'Diagram',
            table: vi ? 'Bảng' : 'Table',
            source: vi ? 'Nguồn' : 'Source',
            loading: vi ? 'Đang tải' : 'Loading',
            error: vi ? 'Không tải được' : 'Failed to load',
          }}
        />
      }
    />
  )
}

/** The carriers guide, for the list and the carrier's record, each with its own `id`. */
export const CarrierHelp = ({ lang, id = 'stock-carrier-help' }: { lang: 'vi' | 'en'; id?: string }) => (
  <DeliveryHelp lang={lang} screen="carriers" id={id} />
)
