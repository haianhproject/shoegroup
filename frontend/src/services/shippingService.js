// Mục đích: Tải phương thức giao hàng từ API và cung cấp dữ liệu dự phòng khi mất kết nối.
import { api } from './apiClient'

const STANDARD_SHIPPING = {
  code: 'STANDARD',
  name: 'Giao hàng tiêu chuẩn',
  basePrice: 30000,
  pricePerKm: 0,
  eta: '2 - 3 ngày',
  originCity: 'Hai Bà Trưng, Hà Nội',
  desc: 'Giao tiết kiệm, tính theo khu vực nhận hàng.',
}

const toNumber = (value, fallback = 0) => {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

const normalizeShippingMethod = (raw = {}) => {
  const code = String(raw.code ?? raw.MethodCode ?? raw.method_code ?? 'STANDARD').trim().toUpperCase()
  const pricePerKm = Math.max(0, toNumber(raw.pricePerKm ?? raw.PricePerKm, 0))
  return {
    id: raw.id ?? raw.ShippingMethodID ?? raw.shipping_method_id ?? null,
    code,
    name: raw.name ?? raw.MethodName ?? raw.method_name ?? 'Giao hàng tiêu chuẩn',
    basePrice: Math.max(0, toNumber(raw.basePrice ?? raw.BasePrice, 0)),
    pricePerKm,
    eta: raw.eta ?? raw.EstimatedTimeText ?? raw.estimated_time_text ?? '2 - 3 ngày',
    originCity: raw.originCity ?? raw.OriginCity ?? 'Hai Bà Trưng, Hà Nội',
    desc: raw.desc ?? 'Tính theo khoảng cách từ kho Hai Bà Trưng, Hà Nội.',
  }
}

const fallback = () => [normalizeShippingMethod(STANDARD_SHIPPING)]

export const shippingApi = {
  async methods() {
    try {
      const rows = await api.get('/shippingmethods')
      const methods = Array.isArray(rows)
        ? rows.map(normalizeShippingMethod).filter((method) => method.code)
        : []
      return methods.length ? methods : fallback()
    } catch {
      return fallback()
    }
  },

  async quote({ methodCode = 'STANDARD', province = '', district = '', ward = '', address = '' } = {}) {
    const result = await api.post('/shipping/quote', {
      methodCode,
      province,
      district,
      ward,
      address,
    })
    return {
      ...result,
      methodCode: String(result?.methodCode ?? methodCode).trim().toUpperCase(),
      fee: Math.max(0, toNumber(result?.fee, 0)),
      distanceKm: Math.max(0, toNumber(result?.distanceKm, 0)),
      basePrice: Math.max(0, toNumber(result?.basePrice, 0)),
      pricePerKm: Math.max(0, toNumber(result?.pricePerKm, 0)),
    }
  },
}
