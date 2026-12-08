import { defineModule } from '@ketvietlab/ketjs'
import { channelRoutes } from './channel-routes.ts'

export default defineModule({
  name: 'manufacturing_staff_channel',
  version: '0.1.0',
  depends: ['channel_api', 'manufacturing', 'product'],
  compatible: { channel_api: '^1' },
  title: 'Manufacturing Staff Channel',
  summary: 'Versioned manufacturing orders and shop-floor operations for staff clients.',
  category: 'Manufacturing',
  routes: channelRoutes,
  messages: {
    vi: {
      'app.title': 'Kênh nhân viên sản xuất',
      'app.summary': 'Lệnh sản xuất, tiêu hao, thành phẩm, kiểm lô và công đoạn cho ứng dụng nhân viên.',
      'error.notFound': 'Không tìm thấy lệnh sản xuất hoặc công đoạn.',
      'error.versionConflict': 'Lệnh sản xuất vừa thay đổi. Tải lại rồi thử lại.',
      'error.invalid': 'Không thực hiện được thao tác sản xuất với dữ liệu hiện tại.',
      'error.consumedOrPieces': 'Mỗi dòng tiêu hao ghi đúng một trong hai: số đã dùng hoặc số cái.',
      'error.wholePieces': 'Số cái phải là số nguyên không âm.',
    },
    en: {
      'app.title': 'Manufacturing staff channel',
      'app.summary':
        'Manufacturing orders, consumption, output, lot checks and operations for staff applications.',
      'error.notFound': 'Manufacturing order or operation not found.',
      'error.versionConflict': 'The manufacturing order changed. Reload it and try again.',
      'error.invalid': 'The manufacturing operation cannot be completed with the current data.',
      'error.consumedOrPieces': 'Each line of use gives exactly one of: the quantity used or the pieces.',
      'error.wholePieces': 'Pieces must be a whole number, zero or more.',
    },
  },
})

export { channelRoutes }
