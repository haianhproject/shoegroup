// Mục đích: API quản lý tài khoản và cập nhật hồ sơ theo quyền của người đăng nhập.
package vn.shoegroup.customer;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import vn.shoegroup.api.ApiException;
import vn.shoegroup.api.Values;
import vn.shoegroup.security.ApiUser;

@RestController
public class AccountController {
    private final AccountService accounts;
    public AccountController(AccountService accounts) { this.accounts = accounts; }
    @GetMapping("/api/accounts") public List<Map<String, Object>> list() { return accounts.list(); }
    @GetMapping("/api/accounts/me/phone")
    public ResponseEntity<Map<String, Object>> myPhone(HttpServletRequest req) {
        ApiUser user = (ApiUser)req.getAttribute("apiUser");
        if (user == null) throw new ApiException(401, "Vui lòng đăng nhập.");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(accounts.readPhone(user.id()));
    }
    @PostMapping("/api/accounts") public Map<String, Object> create(@RequestBody Map<String, Object> body) { return accounts.create(body); }
    @PutMapping("/api/accounts/{id}") public Map<String, Object> update(@PathVariable String id, @RequestBody Map<String, Object> body, HttpServletRequest req) {
        return accounts.update(Values.integer(id, 1, Integer.MAX_VALUE, null), (ApiUser)req.getAttribute("apiUser"), body);
    }
    @DeleteMapping("/api/accounts/{id}") public Map<String, Object> delete() { throw new ApiException(405, "Tai khoan chi co the khoa hoac mo khoa, khong the xoa."); }
}
