package vn.shoegroup.support;
import static org.assertj.core.api.Assertions.*;
import java.util.Map;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.mockito.Mockito.*;
import vn.shoegroup.catalog.ProductReadService;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;

class ChatServiceTest {
  private static Map<String,Object> variant(String color, String size, int stock) {
    return Map.of("color",color, "size",size, "standard","EU", "active",true,
        "stock",stock, "price",200000, "sale_price",100000);
  }

  private static ChatService withProducts(List<Map<String,Object>> products) {
    var catalog = mock(ProductReadService.class);
    when(catalog.products()).thenReturn(products);
    return new ChatService(catalog, mock(NamedParameterJdbcTemplate.class), mock(ChatShippingService.class));
  }

  @Test void compoundColorsFindTheNamedModelWithAnInStockPrimaryColor() {
    var service = withProducts(List.of(
        Map.of("id",12,"name","Jordan cổ cao trắng và xanh dương","variants",List.of(variant("Trắng","36",10))),
        Map.of("id",9,"name","New Balance đế dày trắng xám","variants",List.of(variant("Trắng","36",7))),
        Map.of("id",17,"name","Nike bóng rổ đen cổ cao","variants",List.of(variant("Đen","36",8))),
        Map.of("id",14,"name","Vans caro đen trắng","variants",List.of(variant("Đen","36",0),variant("Đen","37",4))),
        Map.of("id",19,"name","Giày đen trắng","image_url","default.jpg",
            "colors",List.of(Map.of("name","Đen","image","black.jpg")),
            "variants",List.of(variant("Đen","36",9), variant("Đen","37",10), variant("Đỏ","36",5)))));
    for (String message : List.of("Giày đen trắng cỡ 36","giay trang-den size 36",
        "Đen và trắng cỡ EU 36","giày black/white kích cỡ 36 dưới 150k")) {
      var reply = service.chat(Map.of("message",message),null);
      var cards = (List<?>) reply.get("products");
      assertThat(cards).as(message).hasSize(1);
      var card = (Map<?,?>) cards.get(0);
      assertThat(card.get("id")).isEqualTo(19);
      assertThat(card.get("stock")).isEqualTo(9L);
      assertThat(card.get("price")).isEqualTo(100000d);
      assertThat(card.get("image")).isEqualTo("black.jpg");
      assertThat(card.get("href")).isEqualTo("/product/19?color=%C4%90en");
    }
  }

  @Test void twoSeparateColorOptionsDoNotMakeOneTwoToneVariant() {
    var service = withProducts(List.of(
        Map.of("id",1,"name","Giày phối màu","description","Đen trắng",
            "variants",List.of(variant("Đen","36",3),variant("Trắng","36",5))),
        Map.of("id",2,"name","Giày đen trắng","variants",List.of(variant("Đỏ","36",4))),
        Map.of("id",3,"name","Giày phố","variants",List.of(variant("Black / White","36",2)))));
    var result = service.chat(Map.of("message","Giày đen trắng cỡ 36"),null);
    var cards = (List<?>) result.get("products");
    assertThat(cards).hasSize(1);
    assertThat(((Map<?,?>) cards.get(0)).get("id")).isEqualTo(3);
  }

  @Test void followupsKeepOrReplaceTheEntireColorCombination() {
    var service = withProducts(List.of(
        Map.of("id",19,"name","Giày đen trắng","variants",List.of(variant("Đen","36",9))),
        Map.of("id",12,"name","Jordan trắng","variants",List.of(variant("Trắng","37",7)))));
    var result = service.chat(Map.of("message","Giày đen trắng cỡ 36","context",Map.of("query","jordan")),null);
    assertThat((List<?>)result.get("products")).hasSize(1);
    var next = service.chat(Map.of("message","cỡ 37","context",result.get("context")),null);
    assertThat((List<?>)next.get("products")).isEmpty();
    var white = service.chat(Map.of("message","màu trắng","context",next.get("context")),null);
    assertThat((List<?>)white.get("products")).hasSize(1);
    var cheaper = service.chat(Map.of("message","dưới 90k","context",result.get("context")),null);
    assertThat((List<?>)cheaper.get("products")).isEmpty();
    assertThat(ChatService.filters("Xóa bộ lọc",result.get("context"))).isEmpty();
  }

  @Test void parsesVietnameseVariantAndBudgetAndKeepsThemForAFollowup() {
    var first=ChatService.filters("Tìm giày đen size 40 dưới 1 triệu",Map.of());
    assertThat(first).containsEntry("size","40").containsEntry("standard","EU").containsEntry("color","Đen").containsEntry("budget",1000000d);
    var second=ChatService.filters("size 41",first);
    assertThat(second).containsEntry("size","41").containsEntry("color","Đen").containsEntry("budget",1000000d);
    assertThat(ChatService.filters("size 8",ChatService.filters("size US 7.5",Map.of()))).containsEntry("standard","US").containsEntry("size","8");
  }
  @Test void parsesDecimalBudgetsAndDoesNotConfuseSizeWithMoney() {
    assertThat(ChatService.filters("giày dưới 1,2tr",Map.of())).containsEntry("budget",1200000d);
    assertThat(ChatService.filters("giày 500k",Map.of())).containsEntry("budget",500000d);
    assertThat(ChatService.filters("size 40",Map.of())).doesNotContainKey("budget");
  }
  @Test void clearsFiltersAndIgnoresUntrustedContextKeys() {
    var context=Map.of("userId",99,"sql","SELECT secret","budget",200000d,"size","41","query","Nike");
    assertThat(ChatService.filters("Xóa bộ lọc",context)).isEmpty();
    assertThat(ChatService.filters("size 40",context)).doesNotContainKeys("userId","sql");
  }
  @Test void looksUpAnExactProductNameWithSizeAndBudget() {
    String name="AfterSales Audit 1795767000 1";
    assertThat(ChatService.filters("Tìm giày "+name+" size 40 dưới 1 triệu",Map.of())).containsEntry("query","aftersales audit 1795767000 1");
    var catalog=mock(ProductReadService.class);
    when(catalog.products()).thenReturn(List.of(Map.of("id",7,"name",name,"active",true,"variants",List.of(Map.of("size","40","standard","EU","color","Black","active",true,"stock",9,"price",300000,"sale_price",0)))));
    var service=new ChatService(catalog,mock(NamedParameterJdbcTemplate.class),mock(ChatShippingService.class));
    assertThat((List<?>)service.chat(Map.of("message","Tìm giày "+name+" size 40 dưới 1 triệu"),null).get("products")).hasSize(1);
  }
  @Test void shippingCityNamesDoNotBecomeColorQueriesAndExplicitSizeQueriesExitShippingMode() {
    var catalog=mock(ProductReadService.class);var shipping=mock(ChatShippingService.class);
    var context=Map.of("shipping_requested",true);
    when(shipping.awaiting(context)).thenReturn(true);
    when(shipping.chat("Cà Mau",context,null,null)).thenReturn(Map.of("intent","SHIPPING_QUOTE"));
    var service=new ChatService(catalog,mock(NamedParameterJdbcTemplate.class),shipping);
    assertThat(service.chat(Map.of("message","Cà Mau","context",context),null)).containsEntry("intent","SHIPPING_QUOTE");
    assertThat(service.chat(Map.of("message","size 41","context",context),null)).containsEntry("intent","PRODUCTS");
    verify(shipping).chat("Cà Mau",context,null,null);
  }
}
