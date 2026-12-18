package vn.shoegroup.catalog;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import vn.shoegroup.api.ApiException;
import vn.shoegroup.api.Values;

@Service
public class StorefrontCatalog {
    private final NamedParameterJdbcTemplate jdbc;
    private final ProductReadService products;

    public StorefrontCatalog(NamedParameterJdbcTemplate jdbc, ProductReadService products) {
        this.jdbc = jdbc;
        this.products = products;
    }

    public List<Map<String,Object>> stock(List<Integer> ids, List<Integer> variantIds) {
        if (ids.size() > 100 || variantIds.size() > 100 ||
            java.util.stream.Stream.concat(ids.stream(), variantIds.stream()).anyMatch(id -> id == null || id < 1))
            throw new ApiException(400, "Danh sách sản phẩm không hợp lệ.");
        return products.storefront(ids, variantIds, Map.of());
    }

    public Map<String,Object> featured(String limit) {
        var filters = new LinkedMultiValueMap<String,String>();
        filters.add("limit", String.valueOf(Values.integer(limit, 1, 40, 8)));
        filters.add("available", "1");
        filters.add("sort", "featured");
        return page(filters);
    }

    // Only expose filter options used by published products. Counts are independent of pagination.
    public Map<String,Object> facets() {
        String from = """
             FROM Products p JOIN ProductVariantRead v ON v.ProductID=p.ProductID
             LEFT JOIN Categories c ON c.CategoryID=p.CategoryID
             LEFT JOIN Brands b ON b.BrandID=p.BrandID
             LEFT JOIN Materials m ON m.MaterialID=p.MaterialID
             WHERE ISNULL(p.IsActive,1)=1 AND ISNULL(v.IsActive,1)=1 AND v.SalePrice>0
            """;
        var result = new LinkedHashMap<String,Object>();
        result.put("categories", jdbc.queryForList("SELECT c.CategoryID id,c.CategoryName name,c.Sport sport,COUNT(DISTINCT p.ProductID) total"
            + from + " AND c.IsActive=1 GROUP BY c.CategoryID,c.CategoryName,c.Sport ORDER BY c.CategoryID", Map.of()));
        result.put("brands", jdbc.queryForList("SELECT DISTINCT b.BrandID id,b.BrandName name" + from
            + " AND b.IsActive=1 ORDER BY id", Map.of()));
        result.put("materials", jdbc.queryForList("SELECT DISTINCT m.MaterialID id,m.MaterialName name" + from
            + " AND m.IsActive=1 ORDER BY name", Map.of()));
        result.put("colors", jdbc.queryForList("SELECT DISTINCT v.ColorID id,v.ColorName name,v.ColorHex hex" + from
            + " AND v.StockQuantity>0 ORDER BY name", Map.of()));
        result.put("sizes", jdbc.queryForList("SELECT DISTINCT v.Size name,v.SizeStandard standard" + from
            + " AND v.StockQuantity>0", Map.of()));
        return result;
    }

    private static void facet(MultiValueMap<String,String> input, String key, String column,
                              List<String> where, Map<String,Object> params) {
        List<String> values = input.getOrDefault(key, List.of()).stream()
            .filter(value -> value != null && !value.isBlank()).distinct().toList();
        if (values.isEmpty()) return;
        if (values.size() > 100 || values.stream().anyMatch(value -> value.length() > 120))
            throw new ApiException(400, "Bộ lọc không hợp lệ.");
        String condition = column + " IN (:" + key + ")";
        // Legacy URLs contain just the number. New mixed-standard catalogs also accept EU/UK/US labels.
        if ("size".equals(key)) condition = "(" + condition + " OR CONCAT(v.standard,' ',v.size) IN (:size))";
        where.add(condition);
        params.put(key, values);
    }

    public Map<String,Object> page(MultiValueMap<String,String> input) {
        int page = Values.integer(input.getFirst("page"), 1, 100000, 1);
        int limit = Values.integer(input.getFirst("limit"), 1, 100, 12);
        var params = new HashMap<String,Object>();
        var where = new ArrayList<String>();
        where.add("ISNULL(p.IsActive,1)=1");
        facet(input, "color", "v.color", where, params);
        facet(input, "size", "v.size", where, params);
        facet(input, "sport", "c.Sport", where, params);
        facet(input, "material", "CONVERT(varchar(12),p.MaterialID)", where, params);
        if (params.containsKey("color") || params.containsKey("size") || "1".equals(input.getFirst("available")))
            where.add("v.stock>0");
        if ("sale".equals(input.getFirst("filter"))) where.add("v.sale_price>0 AND v.sale_price<v.price");
        if ("new".equals(input.getFirst("filter"))) where.add("p.CreatedAt BETWEEN DATEADD(day,-30,GETDATE()) AND GETDATE()");
        for (String key : List.of("categoryId", "brandId", "exclude")) {
            String value = input.getFirst(key);
            if (value == null || value.isBlank()) continue;
            params.put(key, Values.integer(value, 1, Integer.MAX_VALUE, null));
            where.add(switch (key) {
                case "categoryId" -> "p.CategoryID=:categoryId";
                case "brandId" -> "p.BrandID=:brandId";
                default -> "p.ProductID<>:exclude";
            });
        }
        String q = Values.text(input.getFirst("q"), 100);
        if (!q.isEmpty()) {
            params.put("q", "%" + q.replace("[","[[]").replace("%","[%]").replace("_","[_]") + "%");
            where.add("""
                CONCAT(p.ProductName,' ',b.BrandName,' ',c.CategoryName,' ',c.Sport,' ',m.MaterialName,' ',v.color)
                COLLATE Latin1_General_100_CI_AI LIKE :q
                """);
        }
        String sort = switch (String.valueOf(input.getFirst("sort"))) {
            case "price-asc", "price_asc" -> "cost ASC";
            case "price-desc", "price_desc" -> "cost DESC";
            case "name" -> "p.ProductName";
            case "featured" -> "ISNULL(p.IsFeatured,0) DESC";
            case "popular" -> "ISNULL(p.ViewCount,0) DESC";
            default -> "p.CreatedAt DESC";
        };
        // Rank after filtering so price, availability and preview all describe the same SKU.
        String query = """
            WITH priced AS (%s), matches AS (
                SELECT v.product_id, v.id, v.stock,
                    CASE WHEN v.sale_price>0 AND v.sale_price<v.price THEN v.sale_price ELSE v.price END cost
                FROM priced v JOIN Products p ON p.ProductID=v.product_id
                LEFT JOIN Categories c ON c.CategoryID=p.CategoryID
                LEFT JOIN Brands b ON b.BrandID=p.BrandID
                LEFT JOIN Materials m ON m.MaterialID=p.MaterialID
                WHERE %s
            ), ranked AS (
                SELECT *, ROW_NUMBER() OVER (PARTITION BY product_id
                   ORDER BY CASE WHEN stock>0 THEN 0 ELSE 1 END,cost,id) AS priority
                FROM matches
            )
            SELECT r.product_id,r.id AS preview_id,COUNT(*) OVER() AS total,
              CAST(CASE WHEN p.CreatedAt BETWEEN DATEADD(day,-30,GETDATE()) AND GETDATE() THEN 1 ELSE 0 END AS bit) is_new
            FROM ranked r JOIN Products p ON p.ProductID=r.product_id
            WHERE r.priority=1
            ORDER BY CASE WHEN r.stock>0 THEN 0 ELSE 1 END, %s, r.product_id DESC
            OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY
            """.formatted(products.pricedVariants(), String.join(" AND ", where), sort);
        params.put("limit", limit);
        params.put("offset", (page - 1) * limit);
        var hits = jdbc.queryForList(query, params);
        if (hits.isEmpty() && page > 1) {
            page = 1;
            params.put("offset", 0);
            hits = jdbc.queryForList(query, params);
        }
        int total = hits.isEmpty() ? 0 : ((Number) hits.get(0).get("total")).intValue();
        var ids = hits.stream().map(hit -> ((Number) hit.get("product_id")).intValue()).toList();
        var previews = new HashMap<Long,Long>();
        for (var hit : hits) previews.put(((Number) hit.get("product_id")).longValue(), ((Number) hit.get("preview_id")).longValue());
        var rows = new HashMap<Integer,Map<String,Object>>();
        for (var row : products.storefront(ids, List.of(), previews)) rows.put(((Number) row.get("id")).intValue(), row);
        var data = new ArrayList<Map<String,Object>>();
        for (var hit : hits) {
            var row = rows.get(((Number) hit.get("product_id")).intValue());
            if (row == null) continue;
            row.put("is_new", hit.get("is_new"));
            data.add(row);
        }
        return Map.of("data", data, "pagination", Map.of("page",page,"limit",limit,"total",total,
            "totalPages",(total+limit-1)/limit));
    }
}
