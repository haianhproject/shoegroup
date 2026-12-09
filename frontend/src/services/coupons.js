export function couponType(coupon) {
  const type = String(coupon.discount_type ?? coupon.DiscountType ?? coupon.type ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
  if (['phan tram', 'theo phan tram', 'percent'].includes(type)) return 'percent'
  if (['co dinh', 'fixed'].includes(type)) return 'fixed'
  if (type === 'freeship') return 'freeship'
  return ''
}

export function couponStatus(coupon, now = new Date()) {
  const start = coupon.start_date ?? coupon.StartDate
  const expiry = coupon.expiry ?? coupon.ExpiryDate ?? coupon.Expiry
  const active = coupon.active ?? coupon.IsActive
  if (expiry && new Date(expiry) < now) return 'expired'
  if ([false, 0, '0'].includes(active)) return 'inactive'
  if (start && new Date(start) > now) return 'upcoming'

  const limit = coupon.limit ?? coupon.UsageLimit ?? coupon.quantity
  const used = Number(coupon.used ?? coupon.UsedCount ?? 0)
  return limit != null && used >= Number(limit) ? 'exhausted' : 'available'
}
