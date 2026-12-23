
<!-- Mục đích: Trang quản lý tài khoản, vai trò và trạng thái khóa/mở của người dùng. -->
<!-- Trang: Quản lý tài khoản -->

<script setup>
import ActivityStatus from '../components/ActivityStatus.vue';
import AdminSearch from '../components/AdminSearch.vue'
import { ref, computed, onBeforeUnmount } from 'vue'
import {
  db,
  openForm,
  roleName,
  toggleAccountLock,
  apiWrite,
  ROLE_OPTIONS,
} from '../adminStore'
import { currentUser } from '../../../stores/authStore'

const search = ref('')
const roleFilter = ref('')
const roleMsg = ref('')
const roleMsgOk = ref(true)
const savingId = ref(null)
const failedAvatars = ref({})

let messageTimer = null

const activeAdminCount = computed(() => {
  return db.accounts.filter((account) => {
    return Number(account.role_id) === 1 && account.active !== false
  }).length
})

const currentUserId = computed(() => {
  const user = currentUser?.value
  const id = Number(user?.id_user ?? user?.id ?? user?.UserID)
  return Number.isInteger(id) && id > 0 ? id : null
})

function canToggleAccountLock(account) {
  if (!account) return false

  // Tài khoản không phải quản trị viên có thể khóa/mở khóa.
  if (Number(account.role_id) !== 1) return true

  // Có thể mở khóa quản trị viên đang bị khóa.
  if (account.active === false) return true

  // Không cho khóa quản trị viên cuối cùng hoặc chính tài khoản đang đăng nhập.
  return (
    activeAdminCount.value >= 2 &&
    Number(account.id) !== currentUserId.value
  )
}

const roleOrder = { 1: 0, 3: 1, 2: 2 }
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()

  return db.accounts.filter(account =>
    (!roleFilter.value || Number(account.role_id) === roleFilter.value) &&
    [account.code, account.name, account.username, account.email].some(value => (value || '').toLowerCase().includes(q)),
  ).sort((a, b) => (roleOrder[a.role_id] ?? 3) - (roleOrder[b.role_id] ?? 3) || Number(a.id) - Number(b.id))
})

async function changeRole(account, value) {
  const newRole = Number(value)

  if (!account || savingId.value !== null || Number(account.role_id) === newRole) return
  if (![1, 2, 3].includes(newRole)) return

  const previousRole = account.role_id

  // Cập nhật giao diện trước, sau đó gọi API.
  account.role_id = newRole
  savingId.value = account.id

  try {
    const response = await apiWrite('/accounts/' + account.id, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        role_id: newRole,
      }),
    })

    if (!response.ok) {
      throw new Error(
        response.data?.message || 'Không thể cập nhật vai trò.'
      )
    }

    roleMsgOk.value = true
    roleMsg.value =
      'Đã đổi vai trò của ' +
      (account.name || account.username || 'tài khoản') +
      ' thành ' +
      roleName(newRole)
  } catch (error) {
    // Khôi phục vai trò cũ nếu cập nhật thất bại.
    account.role_id = previousRole
    roleMsgOk.value = false
    roleMsg.value = error.message || 'Không thể cập nhật vai trò. Vui lòng thử lại.'
  } finally {
    savingId.value = null

    if (messageTimer) {
      clearTimeout(messageTimer)
    }

    messageTimer = setTimeout(() => {
      roleMsg.value = ''
    }, 3500)
  }
}

onBeforeUnmount(() => {
  if (messageTimer) {
    clearTimeout(messageTimer)
  }
})
</script>

<template>
  <div class="fade-in accounts-page admin-catalog-page">
    <header class="page-header admin-page-head">
      <h1>Tài khoản &amp; phân quyền</h1>
      <button type="button" class="btn btn-dark" @click="openForm('accounts')">
        <i class="icon icon-plus-lg" aria-hidden="true"></i> Thêm tài khoản
      </button>
    </header>

    <p v-if="roleMsg" class="role-message alert" :class="{ 'alert-danger': !roleMsgOk }" role="status">{{ roleMsg }}</p>

    <section class="admin-list" aria-label="Danh sách tài khoản">
      <div class="admin-list-toolbar">
        <AdminSearch v-model="search" label="Tìm tài khoản" placeholder="Tìm theo mã, tên hoặc email…" />
        <select v-model="roleFilter" class="sg-input admin-list-filter" aria-label="Lọc theo vai trò">
          <option value="">Tất cả vai trò</option>
          <option v-for="role in ROLE_OPTIONS" :key="role.value" :value="role.value">{{ role.label }}</option>
        </select>
        <p class="admin-list-counts" role="status"><span><strong>{{ filtered.length }}</strong> tài khoản</span></p>
      </div>

      <div class="table-responsive" tabindex="0" role="region" aria-label="Bảng tài khoản">
        <table class="table accounts-table admin-data-table admin-catalog-table">
          <colgroup>
            <col class="admin-col-code"><col><col><col class="accounts-col-role"><col class="admin-col-status"><col class="admin-col-actions-compact">
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Mã tài khoản</th>
              <th scope="col">Tài khoản</th>
              <th scope="col">Email</th>
              <th scope="col">Vai trò</th>
              <th scope="col">Trạng thái</th>
              <th scope="col">Thao tác</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="account in filtered" :key="account.id">
              <td><span class="admin-record-code">{{ account.code }}</span></td>
              <td>
                <div class="account-info">
                  <span class="admin-list-avatar" aria-hidden="true">
                    <img v-if="account.avatar_url && failedAvatars[account.id] !== account.avatar_url" :src="account.avatar_url" alt="" loading="lazy" @error="failedAvatars[account.id] = account.avatar_url" />
                    <span v-else>{{ (account.name || account.username || '?').charAt(0).toUpperCase() }}</span>
                  </span>
                  <div>
                    <strong>{{ account.name || account.username || 'Chưa có tên' }}</strong>
                    <small v-if="account.username && account.username !== account.email">@{{ account.username }}</small>
                  </div>
                </div>
              </td>
              <td>{{ account.email || '—' }}</td>
              <td>
                <select
                  class="sg-input role-select" :value="account.role_id"
                  :disabled="savingId !== null || Number(account.id) === currentUserId || (Number(account.role_id) === 1 && account.active !== false && activeAdminCount < 2)"
                  :aria-label="'Vai trò ' + (account.name || account.username)"
                  @change="changeRole(account, $event.target.value)"
                >
                  <option v-if="!ROLE_OPTIONS.some(role => role.value === Number(account.role_id))" :value="account.role_id" disabled>Khác</option>
                  <option v-for="role in ROLE_OPTIONS" :key="role.value" :value="role.value">{{ role.label }}</option>
                </select>
              </td>
              <td><ActivityStatus :active="account.active !== false" /></td>
              <td>
                <div class="admin-row-actions">
                  <button
                    type="button" title="Chỉnh sửa tài khoản" :aria-label="'Chỉnh sửa tài khoản ' + (account.name || account.username)"
                    @click="openForm('accounts', account)"
                  ><i class="icon icon-pencil" aria-hidden="true"></i></button>
                  <button
                    v-if="canToggleAccountLock(account)"
                    type="button" :title="account.active !== false ? 'Khóa tài khoản' : 'Mở khóa tài khoản'"
                    :aria-label="(account.active !== false ? 'Khóa tài khoản ' : 'Mở khóa tài khoản ') + (account.name || account.username)"
                    @click="toggleAccountLock(account)"
                  ><i class="icon" :class="account.active !== false ? 'icon-lock' : 'icon-check-circle'" aria-hidden="true"></i></button>
                </div>
              </td>
            </tr>
            <tr v-if="!filtered.length"><td colspan="6" class="text-center text-gray-600">Không có tài khoản phù hợp.</td></tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.role-message { margin: 0 0 12px; }
.account-info { display: flex; align-items: center; gap: 9px; overflow-wrap: anywhere; }
.account-info strong { font-weight: 600; }
.account-info small { display: block; color: var(--admin-muted); font-size: 11px; }
.accounts-table { --admin-table-min: 826px; }
.accounts-col-role { width: 160px; }
.role-select { width: auto; min-width: 128px; max-width: 100%; }
</style>
