<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BrandLogo from '../../../components/BrandLogo.vue'
import AdminIcon from './AdminIcon.vue'

const props = defineProps({
  navigationOpen: Boolean,
  disabled: Boolean,
  homePath: { type: String, required: true },
  displayName: { type: String, required: true },
  initials: { type: String, required: true },
  items: { type: Array, required: true },
})
const emit = defineEmits(['toggle-navigation', 'logout'])
const route = useRoute()
const router = useRouter()

const navigationToggle = ref(null)
const searchArea = ref(null)
const searchInput = ref(null)
const searchResults = ref(null)
const query = ref('')
const searchFocused = ref(false)
const accountArea = ref(null)
const accountToggle = ref(null)
const logoutAction = ref(null)
const accountOpen = ref(false)

const normalize = value => value.toLocaleLowerCase('vi-VN')
  .normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').trim()
const searchOpen = computed(() => searchFocused.value && !!query.value.trim())
const matches = computed(() => {
  const search = normalize(query.value)
  if (!search) return []
  return props.items.filter(item =>
    normalize(item.label).includes(search) || normalize(item.section).includes(search))
})

function closeSearch() {
  searchFocused.value = false
  query.value = ''
}

function focusFirstResult() {
  searchResults.value?.querySelector('a')?.focus()
}

function openFirstResult() {
  if (!searchOpen.value || !matches.value.length) return
  router.push(matches.value[0].to)
  closeSearch()
}

function focusAccount() {
  accountToggle.value?.focus({ preventScroll: true })
}

function focusNavigation() {
  navigationToggle.value?.focus({ preventScroll: true })
}

async function toggleAccount() {
  if (accountOpen.value) {
    accountOpen.value = false
    return
  }
  closeSearch()
  accountOpen.value = true
  await nextTick()
  if (accountOpen.value) logoutAction.value?.focus({ preventScroll: true })
}

function closeAccountAndFocus() {
  accountOpen.value = false
  focusAccount()
}

function requestLogout() {
  closeAccountAndFocus()
  emit('logout')
}

function onSearchFocusout(event) {
  if (!searchArea.value?.contains(event.relatedTarget)) searchFocused.value = false
}

function onAccountFocusout(event) {
  if (!accountArea.value?.contains(event.relatedTarget)) accountOpen.value = false
}

function onPointerdown(event) {
  if (!accountArea.value?.contains(event.target)) accountOpen.value = false
  if (!searchArea.value?.contains(event.target)) searchFocused.value = false
}

function onShortcut(event) {
  if (props.disabled || event.defaultPrevented || event.isComposing) return
  if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    accountOpen.value = false
    searchInput.value?.focus()
  }
}

watch(() => route.fullPath, () => { closeSearch(); accountOpen.value = false })
watch(() => props.disabled, disabled => {
  if (disabled) { closeSearch(); accountOpen.value = false }
})
onMounted(() => {
  document.addEventListener('pointerdown', onPointerdown)
  document.addEventListener('keydown', onShortcut)
})
onUnmounted(() => {
  document.removeEventListener('pointerdown', onPointerdown)
  document.removeEventListener('keydown', onShortcut)
})

defineExpose({ focusAccount, focusNavigation })
</script>

<template>
  <header class="admin-topbar" :inert="disabled">
    <div class="admin-toolbar-start">
      <button
        ref="navigationToggle" type="button" class="admin-toolbar-button"
        :aria-label="navigationOpen ? 'Thu gọn menu' : 'Mở menu quản lý'"
        :aria-expanded="navigationOpen" aria-controls="admin-navigation"
        @click="emit('toggle-navigation')"
      >
        <AdminIcon :name="navigationOpen ? 'menu-close' : 'menu'" />
      </button>
      <router-link :to="homePath" class="admin-toolbar-logo" aria-label="ShoeGroup — Quản lý cửa hàng">
        <BrandLogo :size="23" inverse />
      </router-link>
    </div>

    <div
      ref="searchArea" class="admin-toolbar-search" role="search"
      @focusout="onSearchFocusout" @keydown.esc.stop="closeSearch"
    >
      <div class="admin-toolbar-search-field">
        <AdminIcon name="search" />
        <input
          ref="searchInput" v-model="query" type="search" autocomplete="off"
          placeholder="Tìm mục quản lý…" aria-label="Tìm mục quản lý"
          aria-keyshortcuts="Control+K Meta+K"
          :aria-controls="searchOpen ? 'admin-search-results' : undefined"
          @focus="searchFocused = true" @input="searchFocused = true"
          @keydown.down.prevent="focusFirstResult" @keydown.enter.prevent="openFirstResult"
        />
        <kbd v-if="!query" aria-hidden="true">Ctrl K</kbd>
      </div>
      <Transition name="admin-popover">
        <div v-if="searchOpen" id="admin-search-results" class="admin-toolbar-popover admin-search-results">
          <ul v-if="matches.length" ref="searchResults" aria-label="Kết quả tìm mục quản lý">
            <li v-for="item in matches" :key="item.to">
              <router-link :to="item.to" class="admin-popover-item" @click="closeSearch">
                <AdminIcon :name="item.icon" />
                <span>{{ item.label }}</span>
                <AdminIcon name="chevron" class="admin-search-chevron" />
              </router-link>
            </li>
          </ul>
          <p v-else role="status">Không tìm thấy mục phù hợp.</p>
        </div>
      </Transition>
    </div>

    <div
      ref="accountArea" class="admin-toolbar-account"
      @focusout="onAccountFocusout" @keydown.esc.stop="closeAccountAndFocus"
    >
      <button
        ref="accountToggle" type="button" class="admin-account-toggle"
        aria-label="Tài khoản quản trị" :title="displayName" :aria-expanded="accountOpen"
        :aria-controls="accountOpen ? 'admin-account-actions' : undefined" @click="toggleAccount"
      >
        <span v-if="initials" aria-hidden="true">{{ initials }}</span>
        <AdminIcon v-else name="user" />
      </button>
      <Transition name="admin-popover">
        <div v-if="accountOpen" id="admin-account-actions" class="admin-toolbar-popover admin-account-popover">
          <button ref="logoutAction" type="button" class="admin-popover-item" @click="requestLogout">
            <AdminIcon name="logout" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </Transition>
    </div>
  </header>
</template>

<style scoped src="./admin-toolbar.css"></style>
