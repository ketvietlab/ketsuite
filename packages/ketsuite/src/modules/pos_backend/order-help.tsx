import { marked } from 'marked'
import type { TemplateResult } from '@ketvietlab/ketjs-view'
import { HelpDrawer, MarkdownContent } from 'faifo-design'
import { HELP } from '../product_backend/screens/help-words.ts'

// The POS order page's guide (Help drawer). It describes orderDetail in ./screens.tsx and the
// order route in ./index.ts; change it with them.

export const posOrderHelp = {
  vi: {
    title: 'Đơn bán tại quầy',
    source: `Trang này là một đơn bán tại quầy: khách hàng, các dòng sản phẩm và thanh toán. Đơn mới ở trạng thái nháp; thêm sản phẩm, thêm thanh toán đủ số tiền rồi bấm **Xác nhận thanh toán** để ghi sổ, xuất kho và lập hoá đơn.

## Thuế theo người mua

Một số sản phẩm có thuế riêng khi bán cho tổ chức, ví dụ trái cây tươi bán cho doanh nghiệp hoặc hợp tác xã là hàng không kê khai, tính nộp thuế (KKKNT), còn bán cho cá nhân, hộ kinh doanh là 5%. Đơn chỉ tính thuế cho tổ chức khi đủ hai điều kiện: khách là tổ chức có mã số thuế doanh nghiệp (10 số, hoặc 13 số của chi nhánh), **và** **Hoá đơn đứng tên** là doanh nghiệp/HTX. Khách lẻ, khách không có mã số thuế, hoặc khách doanh nghiệp không lấy hoá đơn đứng tên doanh nghiệp thì dùng thuế bán thường. Đơn giá giữ nguyên, chỉ thuế khác.

**Hoá đơn đứng tên** mặc định **Theo khách hàng**, tức theo đánh dấu ở hồ sơ khách. Trên đơn nháp, mục **Người mua & hoá đơn** đổi khách hoặc chọn hoá đơn đứng tên ai, rồi bấm **Lưu người mua**: các dòng đang lấy thuế của sản phẩm tính lại thuế theo người mua mới, ở đúng đơn giá cũ; dòng có thuế chọn tay giữ nguyên. Khi đã bắt đầu thanh toán, người mua không đổi được nữa; muốn đổi thì phải huỷ các khoản đã thu trước. Hai thẻ **Hoá đơn đứng tên** và **Thuế theo người mua** cho biết đơn đang tính thế nào, và báo khi chọn doanh nghiệp mà khách chưa có mã số thuế doanh nghiệp.

Hoá đơn của đơn và hoá đơn điện tử phát hành từ quầy mang đúng thuế của từng dòng, cùng tên và mã số thuế của khách. Đơn hoàn hàng và đơn đổi hàng giữ người mua của đơn gốc.`,
  },
  en: {
    title: 'Point of sale order',
    source: `This page is a counter sale: the customer, the product lines and the payments. A new order is a draft; add products, add payments for the full amount, then press **Validate Payment** to post it, deliver the goods and invoice it.

## Tax by who buys

Some products keep a separate tax for organisations: fresh fruit sold to a business or cooperative is not declared or taxed (KKKNT), while sold to a person or household business it is 5%. The order taxes an organisation only when both hold: the customer is an organisation with a business tax code (10 digits, or 13 for a branch), **and** **Invoice issued to** is a business or cooperative. A walk-in customer, a customer without a tax code, or a business that does not take the invoice in its name pays the standard tax. Prices stay as they are; only the tax differs.

**Invoice issued to** starts **As the customer is marked**, from the customer's record. On a draft, **Buyer & invoice** changes the customer or who the invoice is issued to; press **Save buyer**: lines that take the product's tax are taxed again for the new buyer at the price they had, and a tax someone chose stays. Once payment starts the buyer is fixed; the payments taken must be voided first to change it. The **Invoice issued to** and **Tax by who buys** cards show how the order is taxed, and warn when a business was chosen but the customer has no business tax code.

The order's invoice and the e-invoice issued from the counter carry each line's tax and the customer's name and tax code. A return and an exchange keep the buyer of the original sale.`,
  },
} as const

/** The guide's drawer, rendered beside the page so it follows navigation. */
export const PosOrderHelp = ({
  lang,
  id = 'pos-order-help',
}: {
  lang: 'vi' | 'en'
  id?: string
}): TemplateResult => {
  const words = HELP[lang]
  const guide = posOrderHelp[lang]
  return (
    <HelpDrawer
      id={id}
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
