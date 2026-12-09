// The flow every report guide draws: quotation, confirmed order, posted invoice.

export const figures = {
  vi: `\`\`\`mermaid
flowchart TD
  A["Báo giá nháp hoặc đã gửi"]:::faifo-warning --> B["Đơn đã xác nhận: Doanh số"]:::faifo-positive
  B --> C["Hoá đơn đã ghi sổ: Đã xuất hoá đơn"]:::faifo-positive
\`\`\``,
  en: `\`\`\`mermaid
flowchart TD
  A["Draft or sent quotation"]:::faifo-warning --> B["Confirmed order: Sales"]:::faifo-positive
  B --> C["Posted invoice: Invoiced"]:::faifo-positive
\`\`\``,
}
