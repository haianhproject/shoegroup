<script setup>
import {
  Archive, ArrowRight, BadgeCheck, BriefcaseBusiness, CalendarDays,
  ChartNoAxesColumnIncreasing, ChevronDown, ChevronRight, Coins, CreditCard,
  Download, Globe, House, Layers, LayoutGrid, LogOut, Package, Palette,
  PanelLeft, PanelLeftClose, ReceiptText, RefreshCw, RotateCcw, Ruler, Search,
  ShieldCheck, Store, Tag, Ticket, Trophy, UserRound, UsersRound, Warehouse, X,
} from '@lucide/vue'

defineProps({ name: { type: String, default: 'grid' } })

const icons = {
  arrow: ArrowRight,
  award: BadgeCheck,
  box: Package,
  briefcase: BriefcaseBusiness,
  calendar: CalendarDays,
  category: Trophy,
  chart: ChartNoAxesColumnIncreasing,
  chevron: ChevronRight,
  'chevron-down': ChevronDown,
  close: X,
  coins: Coins,
  collection: Archive,
  color: Palette,
  download: Download,
  globe: Globe,
  grid: LayoutGrid,
  home: House,
  layers: Layers,
  logout: LogOut,
  menu: PanelLeft,
  'menu-close': PanelLeftClose,
  payment: CreditCard,
  people: UsersRound,
  receipt: ReceiptText,
  refresh: RefreshCw,
  return: RotateCcw,
  ruler: Ruler,
  search: Search,
  shield: ShieldCheck,
  shop: Store,
  tag: Tag,
  ticket: Ticket,
  user: UserRound,
  warehouse: Warehouse,
}
</script>

<template>
  <component :is="icons[name] || LayoutGrid" :size="18" :stroke-width="1.8" aria-hidden="true" focusable="false" />
</template>
