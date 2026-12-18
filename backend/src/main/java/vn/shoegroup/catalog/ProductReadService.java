// Mục đích: Truy vấn sản phẩm, giá bán, khuyến mãi và tồn kho theo hợp đồng dữ liệu của Vue.
package vn.shoegroup.catalog;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.core.io.ClassPathResource;
import vn.shoegroup.api.ApiException;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import vn.shoegroup.api.Values;

@Service
public class ProductReadService {
    private final NamedParameterJdbcTemplate jdbc;
    private final Map<String, List<String>> queries;
    public ProductReadService(NamedParameterJdbcTemplate jdbc, ObjectMapper mapper) throws IOException {
        this.jdbc = jdbc;
        try (var input = new ClassPathResource("read-queries.json").getInputStream()) { queries = mapper.readValue(input, new TypeReference<>() {}); }
    }
    private String sql(String route, int index) { return queries.get(route).get(index); }
    private static long number(Object value) { return value instanceof Number n ? n.longValue() : 0; }
    private static double price(Object value) { return value instanceof Number n ? n.doubleValue() : 0; }
    public List<Map<String, Object>> products() {
        return products(false);
    }
    public List<Map<String, Object>> products(boolean allVariants) {
        return loadProducts(allVariants, null, List.of(), Map.of());
    }

    String pricedVariants() {
        return sql("/api/products", 1) + " WHERE ISNULL(v.IsActive,1)=1 AND v.SalePrice>0";
    }

    public Map<String, Object> detail(int id) {
        return storefront(List.of(id), List.of(), Map.of()).stream().findFirst()
            .orElseThrow(() -> new ApiException(404, "Không tìm thấy sản phẩm."));
    }

    List<Map<String,Object>> storefront(List<Integer> ids, List<Integer> variantIds, Map<Long,Long> previews) {
        return loadProducts(false, ids, variantIds, previews);
    }

    private static double effectivePrice(Map<String,Object> variant) {
        double sale = price(variant.get("sale_price"));
        double base = price(variant.get("price"));
        return sale > 0 && sale < base ? sale : base;
    }

    // Keep both prices on the same SKU, including filtered pages where the cheapest color may not match.
    private static void setPreview(Map<String,Object> product, List<Map<String,Object>> variants, Long requested) {
        var order = Comparator.comparing((Map<String,Object> v) -> requested != null && number(v.get("id")) != requested)
            .thenComparing(v -> number(v.get("stock")) <= 0)
            .thenComparingDouble(ProductReadService::effectivePrice)
            .thenComparingLong(v -> number(v.get("id")));
        variants.stream().min(order).ifPresent(v -> {
            product.put("preview_id", v.get("id"));
            product.put("price", v.get("price"));
            product.put("sale_price", v.get("sale_price"));
        });
    }

    private List<Map<String,Object>> loadProducts(boolean allVariants, List<Integer> ids,
                                                   List<Integer> variantIds, Map<Long,Long> previews) {
        if (ids != null && ids.isEmpty()) return List.of();
        var params = new HashMap<String,Object>();
        if (ids != null) params.put("ids", ids);
        String productFilter = ids == null ? "" : " WHERE p.ProductID IN (:ids) AND ISNULL(p.IsActive,1)=1";
        String variantQuery = ids == null
            ? sql("/api/products", 1) + (allVariants ? "" : " WHERE ISNULL(v.IsActive,1)=1")
            : pricedVariants() + " AND v.ProductID IN (:ids)";
        if (!variantIds.isEmpty()) {
            params.put("variants", variantIds);
            variantQuery += " AND v.ProductVariantID IN (:variants)";
        }
        String imageFilter = ids == null ? "" : " WHERE ProductID IN (:ids)";
        var products = jdbc.queryForList(sql("/api/products", 0) + productFilter + " ORDER BY p.ProductID DESC", params);
        var variants = jdbc.queryForList(variantQuery + " ORDER BY v.ProductVariantID", params);
        var images = jdbc.queryForList(sql("/api/products", 2) + imageFilter, params);
        Map<String, Object> imageByColor = new HashMap<>();
        for (var image : images) {
            String key = number(image.get("product_id")) + "::" + (image.get("color") == null ? "" : image.get("color"));
            if (!imageByColor.containsKey(key) || Boolean.TRUE.equals(image.get("is_primary"))) imageByColor.put(key, image.get("image"));
        }
        Map<Long, List<Map<String, Object>>> byProduct = new HashMap<>(), imagesByProduct = new HashMap<>();
        for (var variant : variants) byProduct.computeIfAbsent(number(variant.get("product_id")), id -> new ArrayList<>()).add(variant);
        for (var image : images) imagesByProduct.computeIfAbsent(number(image.get("product_id")), id -> new ArrayList<>()).add(image);
        for (var product : products) {
            long id = number(product.get("id"));
            var vs = byProduct.getOrDefault(id, List.of());
            if (ids != null) setPreview(product, vs, previews.get(id));
            else if (!vs.isEmpty()) product.put("sale_price", vs.stream().filter(v -> price(v.get("sale_price")) > 0 && price(v.get("sale_price")) < price(v.get("price"))).mapToDouble(v -> price(v.get("sale_price"))).min().orElse(0));
            var sizes = vs.stream().map(v -> v.get("size")).filter(s -> s != null && !s.equals("")).distinct().toList();
            long stock = vs.stream().mapToLong(v -> number(v.get("stock"))).sum();
            product.put("variants", vs); product.put("sizes", sizes); product.put("total_stock", stock); product.put("stock", stock);
            product.put("variant_count", vs.size()); product.put("in_stock", stock > 0);
            var enabled = vs.stream().filter(v -> !Boolean.FALSE.equals(v.get("active"))).toList();
            if(enabled.isEmpty()) enabled=vs;
            product.put("min_price",enabled.stream().mapToDouble(v -> price(v.get("price"))).min().orElse(0));
            product.put("max_price",enabled.stream().mapToDouble(v -> price(v.get("price"))).max().orElse(0));
            product.put("stock_by_size", sizes.stream().map(size -> Map.of("size", size, "stock", vs.stream().filter(v -> size.equals(v.get("size"))).mapToLong(v -> number(v.get("stock"))).sum())).toList());
            Map<String, Map<String, Object>> colors = new LinkedHashMap<>();
            for (var variant : vs) {
                String color = Values.string(variant.get("color"));
                if (!color.isEmpty()) colors.computeIfAbsent(color, key -> new LinkedHashMap<>(Map.of("name", color, "hex", variant.get("hex") == null ? "" : variant.get("hex"), "image", "")));
            }
            if (allVariants) {
                for (var image : imagesByProduct.getOrDefault(id, List.of())) {
                    String color = Values.string(image.get("color"));
                    if (!color.isEmpty()) colors.computeIfAbsent(color, key -> new LinkedHashMap<>(Map.of("name", color, "hex", "", "image", "")));
                }
            }
            colors.forEach((color, entry) -> { if (imageByColor.containsKey(id + "::" + color)) entry.put("image", imageByColor.get(id + "::" + color)); });
            product.put("colors", new ArrayList<>(colors.values()));
        }
        if (ids != null) products.removeIf(row -> number(row.get("variant_count")) == 0);
        return products;
    }
    public List<Map<String, Object>> inventory() { return jdbc.queryForList(sql("/api/inventory", 0), Map.of()); }
    public Map<String, Object> alerts(String rawThreshold) {
        int threshold = Values.integer(rawThreshold, 0, 1000000, 10);
        var rows = jdbc.queryForList(sql("/api/inventory/alerts", 0), Map.of("th", threshold));
        var empty = rows.stream().filter(row -> number(row.get("stock")) <= 0).toList();
        var low = rows.stream().filter(row -> number(row.get("stock")) > 0).toList();
        return Map.of("threshold", threshold, "out_of_stock_count", empty.size(), "low_stock_count", low.size(), "out_of_stock_product_count", empty.stream().map(row -> row.get("product_id")).distinct().count(), "out_of_stock", empty, "low_stock", low, "items", rows);
    }
    public List<Map<String, Object>> discounts(boolean variant) { return jdbc.queryForList(sql(variant ? "/api/variantDiscounts" : "/api/discounts", 0), Map.of()); }
}
