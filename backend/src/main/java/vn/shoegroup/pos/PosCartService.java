// Muc dich: Moi hoa don cho co gio rieng; giu/hoan ton va kiem tra phien ban trong transaction.
package vn.shoegroup.pos;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.shoegroup.api.ApiException;
import vn.shoegroup.api.Values;

@Service
public class PosCartService {
  private final JdbcTemplate jdbc;
  public PosCartService(JdbcTemplate jdbc) { this.jdbc=jdbc; }
  public static int revision(Object value) {
    if(!(value instanceof Number n)||n.doubleValue()!=n.longValue()||n.longValue()<0||n.longValue()>Integer.MAX_VALUE) throw new ApiException(400,"POS_CART_CONFLICT","Vui lòng tải lại giỏ tại quầy.");
    return ((Number)value).intValue();
  }
  // Các phiếu trống chưa từng giữ hàng từ phiên bản cũ sẽ tự hết hạn như trước.
  private static final String PENDING = """
      c.UserID=? AND c.Status='Open' AND c.ExpiresAt>SYSDATETIME()
      AND (c.Revision>0 OR EXISTS (SELECT 1 FROM PosCartItems i WHERE i.PosCartID=c.PosCartID))
      """;
  private Integer lock(long user,Object supplied,Integer expected) {
    var rows = supplied==null ? jdbc.queryForList("SELECT TOP 1 PosCartID,Revision FROM PosCarts c WITH(UPDLOCK,HOLDLOCK) WHERE "+PENDING+" ORDER BY PosCartID",user)
      : jdbc.queryForList("SELECT PosCartID,Revision FROM PosCarts WITH(UPDLOCK,HOLDLOCK) WHERE UserID=? AND PosCartID=? AND Status='Open' AND ExpiresAt>SYSDATETIME()",user,Values.integer(supplied,1,Integer.MAX_VALUE,null));
    if(rows.isEmpty()) {
      if(supplied!=null||expected!=null&&expected!=0) throw new ApiException(409,"POS_CART_CONFLICT","Hóa đơn đã thanh toán hoặc hết hạn. Hãy tải lại.");
      return null;
    }
    if(expected!=null&&expected!=((Number)rows.get(0).get("Revision")).intValue()) throw new ApiException(409,"POS_CART_CONFLICT","Giỏ đã thay đổi. Hãy tải lại.");
    return ((Number)rows.get(0).get("PosCartID")).intValue();
  }
  private Map<String,Object> adjustStock(int variant,int delta) {
    var updated=jdbc.queryForList("""
      UPDATE v WITH(UPDLOCK) SET StockQuantity=v.StockQuantity-?,Version=v.Version+1
      OUTPUT INSERTED.ProductVariantID AS id,INSERTED.StockQuantity AS stock,INSERTED.Version AS version
      FROM ProductVariants v WHERE v.ProductVariantID=? AND v.StockQuantity>=?
      AND (?<=0 OR (v.IsActive=1 AND EXISTS(SELECT 1 FROM Products p WHERE p.ProductID=v.ProductID AND p.IsActive=1)))
      """,delta,variant,delta,delta);
    if(updated.isEmpty()) throw new ApiException(409,"STOCK_UNAVAILABLE","Không đủ tồn kho hoặc sản phẩm không hoạt động.");
    return updated.get(0);
  }
  private Map<String,Object> change(int cart,int variant,int quantity) {
    var old=jdbc.queryForList("SELECT Quantity FROM PosCartItems WHERE PosCartID=? AND ProductVariantID=?",cart,variant);
    int delta=quantity-(old.isEmpty()?0:((Number)old.get(0).get("Quantity")).intValue());
    var updated=adjustStock(variant,delta);
    if(quantity==0) jdbc.update("DELETE FROM PosCartItems WHERE PosCartID=? AND ProductVariantID=?",cart,variant);
    else if(old.isEmpty()) jdbc.update("INSERT PosCartItems(PosCartID,ProductVariantID,Quantity) VALUES(?,?,?)",cart,variant,quantity);
    else jdbc.update("UPDATE PosCartItems SET Quantity=? WHERE PosCartID=? AND ProductVariantID=?",quantity,cart,variant);
    return updated;
  }
  private int firstItem(long user,Object key,int variant,int quantity,List<Map<String,Object>> updates) {
    if (key!=null) {
      if (!Values.string(key).matches("(?i)[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}"))
        throw new ApiException(400,"Mã phiếu tạm không hợp lệ.");
      var existing=jdbc.queryForList("""
          SELECT PosCartID FROM PosCarts WITH(UPDLOCK,HOLDLOCK)
          WHERE UserID=? AND DraftKey=CONVERT(uniqueidentifier,?)
          """,user,key);
      if(!existing.isEmpty())
        throw new ApiException(409,"POS_CART_CONFLICT","Phiếu này đã được lưu. Vui lòng tải lại giỏ.");
    }
    // Chỉ cấp mã CQ sau khi giữ được hàng. Cả ba thao tác cùng một transaction.
    updates.add(adjustStock(variant,quantity));
    int cart=jdbc.queryForObject("""
        INSERT PosCarts(UserID,DraftKey,Revision) OUTPUT INSERTED.PosCartID
        VALUES(?,CONVERT(uniqueidentifier,?),1)
        """,Integer.class,user,key);
    jdbc.update("INSERT PosCartItems(PosCartID,ProductVariantID,Quantity) VALUES(?,?,?)",cart,variant,quantity);
    return cart;
  }
  private List<Map<String,Object>> clear(int cart) {
    var result=new ArrayList<Map<String,Object>>();
    for(int variant:jdbc.queryForList("SELECT ProductVariantID FROM PosCartItems WHERE PosCartID=? ORDER BY ProductVariantID",Integer.class,cart)) result.add(change(cart,variant,0));
    return result;
  }
  private List<Map<String,Object>> expire(long user) {
    var updates=new ArrayList<Map<String,Object>>();
    for(int cart:jdbc.queryForList("SELECT PosCartID FROM PosCarts WITH(UPDLOCK,HOLDLOCK) WHERE UserID=? AND Status='Open' AND ExpiresAt<=SYSDATETIME() ORDER BY PosCartID",Integer.class,user)) {
      updates.addAll(clear(cart));
      jdbc.update("UPDATE PosCarts SET Status='Expired',Revision=Revision+1,UpdatedAt=SYSDATETIME() WHERE PosCartID=?",cart);
    }
    return updates;
  }
  private Integer close(long user, Map<String,Object> body, List<Map<String,Object>> updates) {
    int id=Values.integer(body.get("cart_id"),1,Integer.MAX_VALUE,null);
    int expected=revision(body.get("revision"));
    var rows=jdbc.queryForList("SELECT Status,Revision FROM PosCarts WITH(UPDLOCK,HOLDLOCK) WHERE UserID=? AND PosCartID=?",user,id);
    if(rows.isEmpty()) throw new ApiException(409,"POS_CART_CONFLICT","Hóa đơn không còn khả dụng. Hãy tải lại.");
    String status=String.valueOf(rows.get(0).get("Status"));
    if("Open".equals(status)) {
      if(expected!=((Number)rows.get(0).get("Revision")).intValue()) throw new ApiException(409,"POS_CART_CONFLICT","Giỏ đã thay đổi. Hãy tải lại trước khi xóa.");
      updates.addAll(clear(id));
      jdbc.update("UPDATE PosCarts SET Status='Closed',Revision=Revision+1,UpdatedAt=SYSDATETIME() WHERE PosCartID=?",id);
    } else if(!"Closed".equals(status)&&!"Expired".equals(status)) {
      throw new ApiException(409,"POS_CART_CONFLICT","Hóa đơn đã thanh toán, không thể xóa tại quầy.");
    }
    // A repeated close never releases stock again. Keep the selected invoice when another tab closes.
    Object current=body.get("current_cart_id");
    if(current!=null) {
      int preferred=Values.integer(current,1,Integer.MAX_VALUE,null);
      var open=jdbc.queryForList("SELECT PosCartID FROM PosCarts WITH(UPDLOCK,HOLDLOCK) WHERE UserID=? AND PosCartID=? AND Status='Open' AND ExpiresAt>SYSDATETIME()",user,preferred);
      if(!open.isEmpty()) return preferred;
    }
    return lock(user,null,null);
  }
  @Transactional
  public void expireAll() {
    for(long user:jdbc.queryForList("SELECT DISTINCT UserID FROM PosCarts WHERE Status='Open' AND ExpiresAt<=SYSDATETIME() ORDER BY UserID",Long.class)) expire(user);
  }
  @Transactional
  public Map<String,Object> handle(long user,String action,Integer variant,Map<String,Object> body) {
    var updates=new ArrayList<>(expire(user));
    Integer cart;
    if (action==null) cart=lock(user,body.get("cart_id"),null);
    else if ("close".equals(action)) cart=close(user,body,updates);
    else if ("create".equals(action)) cart=null;
    else {
      int expected=revision(body.get("revision"));
      // cart_id: null chỉ một tab mới. Không tự chọn phiếu khác đang giữ hàng.
      boolean draft=body.containsKey("cart_id") && body.get("cart_id")==null;
      if(draft && expected!=0) throw new ApiException(409,"POS_CART_CONFLICT","Vui lòng tải lại giỏ tại quầy.");
      cart=draft ? null : lock(user,body.get("cart_id"),expected);
      boolean existing=cart!=null;
      if("item".equals(action)) {
        if(!(body.get("quantity") instanceof Number)) throw new ApiException(400,"INVALID_QUANTITY","Số lượng phải là số nguyên không âm.");
        int qty=Values.integer(body.get("quantity"),0,1000000,null);
        if(variant==null) throw new ApiException(400,"Thiếu biến thể.");
        if(existing) updates.add(change(cart,variant,qty));
        else if(qty>0) cart=firstItem(user,body.get("draft_key"),variant,qty,updates);
      } else if("clear".equals(action) && existing) updates.addAll(clear(cart));
      if(existing) jdbc.update("UPDATE PosCarts SET Revision=Revision+1,UpdatedAt=SYSDATETIME() WHERE PosCartID=?",cart);
    }
    int rev=cart==null ? 0 : jdbc.queryForObject("SELECT Revision FROM PosCarts WHERE PosCartID=?",Integer.class,cart);
    var items=cart==null ? List.of() : jdbc.queryForList("""
      SELECT ci.ProductVariantID AS variant_id,v.ProductID AS product_id,ci.Quantity AS quantity,
      p.ProductName AS name,v.Size AS size,v.SizeStandard AS standard,v.ColorID AS color_id,v.ColorName AS color,v.ColorHex AS color_hex,
      v.ChildSKU AS sku,v.SalePrice AS base_price,v.SalePrice AS price,0 AS price_adjustment,
      v.StockQuantity AS stock,v.Version AS version,v.IsActive AS active,COALESCE(NULLIF(img.ImageURL,''),p.ImageURL,'') AS image
      FROM PosCartItems ci JOIN ProductVariantRead v ON v.ProductVariantID=ci.ProductVariantID JOIN Products p ON p.ProductID=v.ProductID
      OUTER APPLY(SELECT TOP 1 ImageURL FROM ProductImages pi WHERE pi.ProductID=v.ProductID AND pi.ColorID=v.ColorID ORDER BY pi.IsPrimary DESC,pi.SortOrder) img
      WHERE ci.PosCartID=? ORDER BY ci.ProductVariantID
      """,cart);
    var carts=jdbc.queryForList("""
        SELECT c.PosCartID AS id,c.CartCode AS code,c.Revision AS revision,
          LOWER(CONVERT(varchar(36),c.DraftKey)) AS draft_key,c.UpdatedAt AS updated_at,c.ExpiresAt AS expires_at,
          (SELECT COUNT(*) FROM PosCartItems i WHERE i.PosCartID=c.PosCartID) AS item_count
        FROM PosCarts c WHERE
        """+PENDING+" ORDER BY c.PosCartID",user);
    Map<String,Object> result=new LinkedHashMap<>();
    result.put("success",true);
    result.put("cart_id",cart);
    result.put("revision",rev);
    result.put("items",items);
    result.put("stockUpdates",updates);
    result.put("carts",carts);
    return result;
  }
}
