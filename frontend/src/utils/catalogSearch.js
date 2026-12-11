export function normalizeCatalogText(value) {
  return String(value ?? '').normalize('NFD')
    .replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').trim()
}

export function catalogSearchText(product) {
  const colors = product.f_colors ?? product.colors
  return normalizeCatalogText([
    product.product_name ?? product.name,
    product.brand_name ?? product.brand,
    product.category_name ?? product.category,
    product.sport,
    product.material_name ?? product.material,
    ...(Array.isArray(colors) ? colors.map(color =>
      color?.name ?? color?.color_name ?? color?.color_label ?? color,
    ) : []),
  ].join(' '))
}
