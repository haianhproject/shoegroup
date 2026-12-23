package vn.shoegroup.orders;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import static vn.shoegroup.orders.OrderSql.params;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import vn.shoegroup.api.ApiException;
import vn.shoegroup.security.ApiUser;

class AfterSalesServiceTest {
  private final NamedParameterJdbcTemplate jdbc = mock(NamedParameterJdbcTemplate.class);
  private final AfterSalesService service = new AfterSalesService(jdbc, mock(OrderSql.class), mock(OrderEffects.class));
  private final ApiUser admin = new ApiUser(1, true);

  // Three pairs at 300,000 each with a 10% goods discount and a 30,000 delivery fee.
  private void order(int shippingDiscount, int previouslyReturned, int historicalRefund) {
    var order = params("OrderID", 7, "OrderDate", Timestamp.valueOf("2026-12-20 09:00:00"),
        "Status", "Đã giao", "PaymentStatus", "Đã thanh toán", "ShippingFee", 30000,
        "ShippingDiscountAmount", shippingDiscount, "TotalAmount", 840000 - shippingDiscount,
        "ReturnAdjustmentAmount", previouslyReturned * 270000, "HistoricalRefundAmount", historicalRefund);
    var line = params("OrderDetailID", 42, "ProductVariantID", 25, "Quantity", 3,
        "UnitPrice", 300000, "ReturnedQuantity", previouslyReturned);
    when(jdbc.queryForList(contains("FROM Orders o "), anyMap())).thenReturn(List.of(order));
    when(jdbc.queryForList(startsWith("SELECT * FROM OrderDetails "), anyMap())).thenReturn(List.of(line));
    when(jdbc.queryForList(startsWith("SELECT * FROM OrderReturns "), anyMap()))
        .thenReturn(List.of(params("OrderID", 7, "Status", "APPROVED")));
    when(jdbc.queryForList(startsWith("SELECT * FROM OrderReturnItems "), anyMap()))
        .thenReturn(List.of(params("ReturnItemID", 1, "OrderDetailID", 42, "RequestedQuantity", 3)));
    when(jdbc.update(startsWith("UPDATE ProductVariants "), anyMap())).thenReturn(1);
    when(jdbc.queryForObject(startsWith("INSERT PaymentTransactions"), anyMap(), eq(Integer.class))).thenReturn(9);
  }

  private Map<String,Object> receive(int quantity) {
    return service.receive(12, admin, params("confirm_received", true, "refund_shipping", true,
        "note", "Đã kiểm hàng", "items", List.of(params("return_item_id", 1,
            "good_quantity", quantity, "damaged_quantity", 0))));
  }

  @ParameterizedTest
  @CsvSource({"0,0,1", "0,0,3", "0,1,2", "15000,2,1", "30000,0,3"})
  void fullAndPartialReturnsOnlyReverseDiscountedGoods(int shippingDiscount, int prior, int quantity) {
    order(shippingDiscount, prior, 0);
    var detail = service.detail(7, admin);
    assertThat((BigDecimal)detail.get("shipping_fee")).isEqualByComparingTo(BigDecimal.valueOf(30000 - shippingDiscount));
    assertThat((BigDecimal)detail.get("goods_total")).isEqualByComparingTo("810000");
    assertThat((BigDecimal)detail.get("shipping_refundable_amount")).isZero();
    assertThat((BigDecimal)detail.get("remaining_refundable_amount"))
        .isEqualByComparingTo(BigDecimal.valueOf((3 - prior) * 270000));
    var result = receive(quantity);
    var expected = BigDecimal.valueOf(quantity * 270000);
    assertThat((BigDecimal)result.get("refund_amount")).isEqualByComparingTo(expected);
    assertThat(result.get("goods_refund_amount")).isEqualTo(result.get("refund_amount"));
    assertThat((BigDecimal)result.get("shipping_refund_amount")).isZero();
    verify(jdbc).update(startsWith("UPDATE Orders SET ReturnAdjustmentAmount"), eq(params("amount", expected, "id", 7)));
    verify(jdbc).queryForObject(startsWith("INSERT PaymentTransactions"),
        eq(params("oid", 7, "ref", "RMA:12", "amount", expected)), eq(Integer.class));
  }

  @Test
  void historicalOverpaymentCannotEatIntoTheDeliveryFee() {
    order(0, 2, 10000);
    var detail = service.detail(7, admin);
    assertThat((BigDecimal)detail.get("remaining_refundable_amount")).isEqualByComparingTo("260000");
    assertThatThrownBy(() -> receive(1)).isInstanceOf(ApiException.class).hasMessageContaining("tiền hàng còn lại");
    verify(jdbc, never()).queryForObject(startsWith("INSERT PaymentTransactions"), anyMap(), eq(Integer.class));
  }
}
