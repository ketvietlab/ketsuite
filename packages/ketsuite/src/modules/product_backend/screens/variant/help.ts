// The variant page's screen guide (Help drawer), in Markdown. It describes the page in
// page.tsx, the form in form.ts and the reads composed by context.ts; change it with them.

export const variantPageHelp = {
  vi: {
    title: 'Trang biến thể',
    source: `Trang biến thể giữ những gì riêng của một phiên bản sản phẩm: mã, mã vạch, khối lượng, thể tích, giá vốn, đơn vị tính và hình ảnh. Tên, giá bán, nhóm và thuế thuộc mẫu sản phẩm ghi ở đầu trang. Bấm **Quay lại** để về danh sách biến thể của mẫu đó.

## Thông tin chung

Sửa các ô rồi bấm **Lưu** ở đầu trang. Cả biểu mẫu được lưu một lần; trang giữ nguyên vị trí và phần trao đổi bên cạnh.

- **Mã nội bộ** và **Mã vạch** là của riêng biến thể này. Để trống rồi lưu để xoá.
- **Khối lượng** và **Thể tích** là số. Giá trị không phải số được báo ngay dưới ô và chưa lưu gì.
- **Giá vốn** chỉ hiện khi vai trò của bạn được xem giá vốn. Không thấy ô này thì lưu không làm đổi giá vốn.
- **Đơn vị tính** chỉ gồm các đơn vị cùng nhóm với đơn vị của mẫu sản phẩm. Chọn dòng trống để bỏ đơn vị riêng. **Mã vạch theo đơn vị** đi cùng đơn vị đã chọn.

Khi máy chủ từ chối, lý do hiện dưới đúng ô cần sửa và nội dung bạn đã nhập được giữ lại.

## Hình ảnh

Tab **Hình ảnh** giữ ảnh của riêng biến thể, như ô ảnh của biến thể trên trang sản phẩm. Ảnh chọn bằng **Thêm ảnh** được tải lên ngay, không cần bấm Lưu, và thành ảnh dòng biến thể và đơn hàng hiển thị. Ảnh tải lên không được thì báo lỗi ngay trên ô ảnh đó, kèm **Thử lại**. **Gỡ** một ảnh thì được hỏi lại trước. Bấm vào ảnh để xem lớn. Biến thể đã lưu trữ chỉ xem được ảnh.

## Trao đổi và hoạt động

Khung bên cạnh hiện trao đổi và hoạt động của biến thể này khi vai trò của bạn được xem. Chúng thuộc về biến thể, không lẫn với trao đổi của mẫu sản phẩm.`,
  },
  en: {
    title: 'Variant page',
    source: `The variant page holds what belongs to one version of a product: its reference, barcode, weight, volume, cost, unit of measure and images. The name, sales price, category and taxes belong to the product template named at the top. **Go back** returns to that template's variants.

## General information

Edit the fields, then choose **Save** at the top. The whole form is saved at once; the page stays where it is, and so does the conversation beside it.

- **Internal reference** and **Barcode** are this variant's own. Clear a field and save to remove it.
- **Weight** and **Volume** are numbers. A value that is not a number is marked under its field and nothing is saved.
- **Cost** appears only when your role may read costs. Without the field, saving leaves the cost as it is.
- **Unit of measure** offers only the units in the same group as the template's unit. Choose the empty line to remove the variant's own unit. **Unit barcode** goes with the chosen unit.

When the server refuses a save, the reason appears under the field to correct and what you typed is kept.

## Images

The **Images** tab holds this variant's own pictures, as the variant's picture box on the product page does. A picture chosen with **Add image** uploads at once, without Save, and becomes the one the variant's line and its orders show. A picture that fails to upload says so on its own tile, with **Retry**. **Remove** asks first. Select a picture to view it large. An archived variant's pictures can only be viewed.

## Conversation and activities

The panel beside the record shows this variant's conversation and activities when your role may read them. They belong to the variant, apart from the template's own.`,
  },
} as const
