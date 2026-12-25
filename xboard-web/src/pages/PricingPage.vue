<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { AdminPlan } from '../admin/types'

type PayType = 'alipay' | 'wxpay'

interface PendingPay {
  orderNo: string
  email: string
  planName: string
  payType: PayType
  payurl: string
  qrcode: string
  urlscheme: string
}

const plans = ref<AdminPlan[]>([])
const error = ref('')
const openFaq = ref(0)
const buying = ref<AdminPlan | null>(null)
const email = ref('')
const payType = ref<PayType>('wxpay')
const busy = ref(false)
const formError = ref('')
const pending = ref<PendingPay | null>(null)
const result = ref<{ licenseCode: string; orderNo: string; email: string } | null>(null)
const copied = ref(false)
const route = useRoute()
const router = useRouter()
let pollTimer = 0
let copiedTimer = 0

const faqs = [
  {
    q: '可以先体验，再购买吗？',
    a: '可以。下载客户端即可使用免费套餐。确认工作流适合后，再在本页选择微信或支付宝购买。',
  },
  {
    q: '购买后怎么用？',
    a: '支付成功后页面会展示激活码，同时发送到填写的邮箱。打开 Xboard 客户端，登录后在个人中心点击「兑换激活码」即可开通会员。',
  },
  {
    q: '激活码可以给别人用吗？',
    a: '每个激活码只能兑换一次。请使用购买时填写的邮箱接收，并在自己的账号中兑换。',
  },
  {
    q: '如何申请开票？',
    a: '请通过问题反馈联系管理员，确认开票流程。',
  },
]

const proBilling = ref<'month' | 'year' | 'life'>('year')
const ultraBilling = ref<'month' | 'year' | 'life'>('year')

const displayPlans = computed(() => [...plans.value].sort((a, b) => a.sortOrder - b.sortOrder))

function findWebPlan(slug: string, fallback: Partial<AdminPlan>): AdminPlan {
  const hit = plans.value.find((p) => p.slug === slug)
  if (hit) {
    return {
      ...hit,
      subtitle: hit.subtitle || fallback.subtitle || '',
      features: hit.features?.length ? hit.features : fallback.features || [],
    }
  }
  return {
    id: 0,
    slug,
    name: fallback.name || slug,
    subtitle: fallback.subtitle || '',
    price: fallback.price ?? 0,
    periodLabel: fallback.periodLabel || '',
    durationDays: fallback.durationDays ?? null,
    deviceLimit: fallback.deviceLimit ?? 1,
    storageMb: fallback.storageMb ?? 100,
    devConnLimit: fallback.devConnLimit ?? 5,
    opsConnLimit: fallback.opsConnLimit ?? 5,
    features: fallback.features || [],
    recommended: Boolean(fallback.recommended),
    status: 'active',
    sortOrder: fallback.sortOrder ?? 0,
    sellable: (fallback.price ?? 0) > 0,
  }
}

function connQuotaFeature(plan: AdminPlan) {
  const d = Number(plan.devConnLimit || 0)
  const o = Number(plan.opsConnLimit || 0)
  if (d === 0 && o === 0) return '开发 / 运维连接数量不限'
  if (d === o) return `开发 / 运维各支持 ${d} 个连接`
  return `开发连接 ${d || '不限'} 个 · 运维连接 ${o || '不限'} 个`
}

const tierCards = computed(() => {
  const freePlan = findWebPlan('free', {
    name: '免费版',
    subtitle: '免费开放核心功能，覆盖数据库、Redis、SSH 与 AI，满足个人日常开发与运维需求。',
    price: 0,
    periodLabel: '永久免费',
    deviceLimit: 1,
    storageMb: 100,
    devConnLimit: 3,
    opsConnLimit: 3,
    features: ['1 条内网穿透隧道', 'Database、Redis、SSH、SFTP 核心能力', 'Windows / macOS 可用', '100MB 端到端加密云同步'],
  })
  const proPlan =
    proBilling.value === 'month'
      ? findWebPlan('pro_month', {
          name: '专业版（按月）',
          subtitle: '按月灵活订阅，体验专业版多设备同步与高频开发运维工作流。',
          price: 29,
          periodLabel: '按月订阅',
          durationDays: 30,
          deviceLimit: 3,
          storageMb: 1024,
          devConnLimit: 10,
          opsConnLimit: 10,
          recommended: true,
          features: ['3 条内网穿透隧道', '1GB 端到端加密云存储', 'AI 助手、Docker 与站点一键部署', '接口压测与 MITM 抓包增强'],
        })
      : proBilling.value === 'year'
        ? findWebPlan('pro_year', {
            name: '专业版（按年）',
            subtitle: '面向重度开发者的完整效率方案，支持多设备同步、云笔记与高频日常开发运维工作流。',
            price: 99,
            periodLabel: '按年订阅',
            durationDays: 365,
            deviceLimit: 3,
            storageMb: 1024,
            devConnLimit: 10,
            opsConnLimit: 10,
            recommended: true,
            features: ['3 条内网穿透隧道', '1GB 端到端加密云存储', 'AI 助手、Docker 与站点一键部署', '接口压测与 MITM 抓包增强'],
          })
        : findWebPlan('pro_life', {
            name: '专业版（永久）',
            subtitle: '一次买断永久使用，无需续费，享受专业版全部跨平台效率与同步权益。',
            price: 499,
            periodLabel: '一次买断',
            durationDays: null,
            deviceLimit: 3,
            storageMb: 1024,
            devConnLimit: 10,
            opsConnLimit: 10,
            recommended: true,
            features: ['3 条内网穿透隧道', '1GB 端到端加密云存储', 'AI 助手、Docker 与站点一键部署', '一次付费永久有效，过期不自动续费'],
          })
  const ultraPlan =
    ultraBilling.value === 'month'
      ? findWebPlan('ultra_month', {
          name: '旗舰版（按月）',
          subtitle: '按月灵活体验旗舰版高额度多端与海量服务器运维能力。',
          price: 49,
          periodLabel: '按月订阅',
          durationDays: 30,
          deviceLimit: 6,
          storageMb: 2048,
          devConnLimit: 20,
          opsConnLimit: 20,
          features: ['10 条内网穿透隧道 · 实时流量监控', '包含专业版全部权益', '2GB 端到端加密云存储', '新功能优先内测与优先技术支持'],
        })
      : ultraBilling.value === 'year'
        ? findWebPlan('ultra_year', {
            name: '旗舰版（按年）',
            subtitle: '面向高强度多端场景与多服务器管理，在专业版基础上提供更高连接与穿透配额。',
            price: 499,
            periodLabel: '按年订阅',
            durationDays: 365,
            deviceLimit: 6,
            storageMb: 2048,
            devConnLimit: 20,
            opsConnLimit: 20,
            features: ['10 条内网穿透隧道 · 实时流量监控', '包含专业版全部权益', '2GB 端到端加密云存储', '新功能优先内测与优先技术支持'],
          })
        : findWebPlan('ultra_life', {
            name: '旗舰版（永久）',
            subtitle: '一次买断全平台顶配权益，高额连接数 + 6 台设备漫游，适合长期重度使用。',
            price: 1999,
            periodLabel: '一次买断',
            durationDays: null,
            deviceLimit: 6,
            storageMb: 2048,
            devConnLimit: 20,
            opsConnLimit: 20,
            features: ['10 条内网穿透隧道 · 实时流量监控', '包含旗舰版全部权益', '2GB 端到端加密云存储', '一次付费永久使用，无需续费'],
          })
  return [
    { key: 'free' as const, en: 'Free', title: '免费版', plan: freePlan, recommended: false, hasToggle: false },
    { key: 'pro' as const, en: 'Pro', title: '专业版', plan: proPlan, recommended: true, hasToggle: true },
    { key: 'ultra' as const, en: 'Ultra', title: '旗舰版', plan: ultraPlan, recommended: false, hasToggle: true },
  ]
})

onMounted(async () => {
  try {
    const response = await fetch('/api/plans')
    const data = (await response.json()) as { plans?: AdminPlan[]; message?: string }
    if (!response.ok) throw new Error(data.message || '加载套餐失败')
    plans.value = data.plans || []
  } catch (err) {
    error.value = err instanceof Error ? err.message : '加载套餐失败'
  }
  const orderNo = String(route.query.order || '')
  if (orderNo) {
    const savedToken = sessionStorage.getItem(`xb-order-token:${orderNo}`) || String(route.query.token || '')
    buying.value = displayPlans.value.find((item) => item.sellable) || null
    pending.value = {
      orderNo,
      email: '',
      planName: '',
      payType: 'wxpay',
      payurl: '',
      qrcode: '',
      urlscheme: '',
    }
    if (savedToken) {
      await pollOrder(orderNo, savedToken)
      startPoll(orderNo, savedToken)
    }
  }
})

onUnmounted(() => stopPoll())

function openBuy(plan: AdminPlan) {
  stopPoll()
  buying.value = plan
  email.value = ''
  payType.value = 'wxpay'
  formError.value = ''
  pending.value = null
  result.value = null
  copied.value = false
}

function closeBuy() {
  stopPoll()
  buying.value = null
  pending.value = null
  result.value = null
  copied.value = false
  if (copiedTimer) window.clearTimeout(copiedTimer)
  if (route.query.order) void router.replace({ path: '/pricing' })
}

function qrSrc(value: string) {
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(value)}`
}

function startPoll(orderNo: string, queryToken: string) {
  stopPoll()
  pollTimer = window.setInterval(() => {
    void pollOrder(orderNo, queryToken)
  }, 2500)
}

function stopPoll() {
  if (pollTimer) window.clearInterval(pollTimer)
  pollTimer = 0
}

async function pollOrder(orderNo: string, queryToken: string) {
  const response = await fetch(`/api/orders/${encodeURIComponent(orderNo)}?token=${encodeURIComponent(queryToken)}`)
  const data = (await response.json().catch(() => ({}))) as {
    status?: string
    licenseCode?: string
    email?: string
    planName?: string
    payurl?: string
    qrcode?: string
    payType?: PayType
    message?: string
  }
  if (!response.ok) return
  if (pending.value) {
    pending.value.email = data.email || pending.value.email
    pending.value.planName = data.planName || pending.value.planName
    pending.value.payurl = data.payurl || pending.value.payurl
    pending.value.qrcode = data.qrcode || pending.value.qrcode
    if (data.payType) pending.value.payType = data.payType
  }
  if (data.status === 'paid' && data.licenseCode) {
    stopPoll()
    result.value = {
      licenseCode: data.licenseCode,
      orderNo,
      email: data.email || email.value,
    }
    pending.value = null
  }
}

async function submitBuy() {
  if (!buying.value) return
  busy.value = true
  formError.value = ''
  try {
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planId: buying.value.id, email: email.value, payType: payType.value }),
    })
    const data = (await response.json()) as {
      message?: string
      orderNo?: string
      queryToken?: string
      payurl?: string
      qrcode?: string
      urlscheme?: string
      payType?: PayType
      email?: string
    }
    if (!response.ok) throw new Error(data.message || '下单失败')
    if (data.orderNo && data.queryToken) {
      sessionStorage.setItem(`xb-order-token:${data.orderNo}`, data.queryToken)
    }
    pending.value = {
      orderNo: data.orderNo || '',
      email: data.email || email.value,
      planName: buying.value.name,
      payType: data.payType || payType.value,
      payurl: data.payurl || '',
      qrcode: data.qrcode || '',
      urlscheme: data.urlscheme || '',
    }
    if (data.urlscheme) window.location.href = data.urlscheme
    else if (data.payurl && !data.qrcode) window.open(data.payurl, '_blank')
    startPoll(data.orderNo || '', data.queryToken || '')
  } catch (err) {
    formError.value = err instanceof Error ? err.message : '下单失败'
  } finally {
    busy.value = false
  }
}

async function copyText(text: string) {
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* fallback below */
  }
  const input = document.createElement('textarea')
  input.value = text
  input.setAttribute('readonly', '')
  input.style.position = 'fixed'
  input.style.left = '-9999px'
  document.body.appendChild(input)
  input.select()
  input.setSelectionRange(0, text.length)
  const ok = document.execCommand('copy')
  document.body.removeChild(input)
  return ok
}

async function copyCode() {
  const code = result.value?.licenseCode
  if (!code) return
  const ok = await copyText(code)
  if (!ok) return
  copied.value = true
  if (copiedTimer) window.clearTimeout(copiedTimer)
  copiedTimer = window.setTimeout(() => {
    copied.value = false
  }, 2000)
}

function priceText(plan: AdminPlan) {
  const value = Number(plan.price || 0)
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}
</script>

<template>
  <main class="subpage wrap pricing">
    <header class="pricing-head">
      <p class="pricing-kicker">PRICING</p>
      <h1>选择适合你的版本</h1>
      <h2>简单定价</h2>
      <p class="lead">从免费版到专业版再到企业协作，按你的使用深度选择合适方案。支持微信和支付宝，支付后即可获得激活码。</p>
    </header>

    <p v-if="error" class="adm-error">{{ error }}</p>

    <div class="hx-price-grid">
      <article
        v-for="card in tierCards"
        :key="card.key"
        class="hx-card"
        :class="{ featured: card.recommended }"
      >
        <div class="hx-card-top">
          <span class="hx-en">{{ card.en }}</span>
          <span v-if="card.recommended" class="hx-badge">推荐方案</span>
        </div>

        <div v-if="card.hasToggle" class="hx-toggle">
          <button
            type="button"
            :class="{ on: (card.key === 'pro' ? proBilling : ultraBilling) === 'month' }"
            @click="card.key === 'pro' ? (proBilling = 'month') : (ultraBilling = 'month')"
          >按月</button>
          <button
            type="button"
            :class="{ on: (card.key === 'pro' ? proBilling : ultraBilling) === 'year' }"
            @click="card.key === 'pro' ? (proBilling = 'year') : (ultraBilling = 'year')"
          >按年</button>
          <button
            type="button"
            :class="{ on: (card.key === 'pro' ? proBilling : ultraBilling) === 'life' }"
            @click="card.key === 'pro' ? (proBilling = 'life') : (ultraBilling = 'life')"
          >永久</button>
        </div>

        <h3 class="hx-title">{{ card.title }}</h3>

        <div class="hx-price-row">
          <span class="hx-yen">¥</span>
          <strong class="hx-num">{{ priceText(card.plan) }}</strong>
          <span class="hx-period">{{ card.plan.periodLabel }}</span>
        </div>

        <p class="hx-desc">{{ card.plan.subtitle }}</p>

        <ul class="hx-features">
          <li>{{ connQuotaFeature(card.plan) }}</li>
          <li>支持同时登录 {{ card.plan.deviceLimit }} 台设备</li>
          <li
            v-for="item in card.plan.features.filter((f) => !/连接|台设备/.test(f))"
            :key="item"
          >{{ item }}</li>
        </ul>

        <div class="hx-cta">
          <router-link v-if="!card.plan.sellable" class="hx-btn ghost" to="/#download">免费下载</router-link>
          <button
            v-else
            type="button"
            class="hx-btn"
            :class="{ primary: card.recommended }"
            @click="openBuy(card.plan)"
          >
            购买激活码
          </button>
        </div>
      </article>
    </div>

    <section class="pricing-team">
      <p class="pricing-kicker">FOR YOUR TEAM</p>
      <h2>需要企业内部部署？</h2>
      <p>围绕网络环境、数据管理和团队使用需求，沟通适合你的部署方案。</p>
      <router-link to="/feedback">咨询私有化部署</router-link>
    </section>

    <section class="pricing-faq">
      <div class="faq-head">
        <p class="pricing-kicker">FAQ</p>
        <h2>购买前，你可能想了解</h2>
        <p>关于 Xboard，你想知道的都在这里。</p>
      </div>
      <div class="faq">
        <div v-for="(item, i) in faqs" :key="item.q" class="faq-item">
          <button type="button" :aria-expanded="openFaq === i" @click="openFaq = openFaq === i ? -1 : i">
            {{ item.q }}
            <span>{{ openFaq === i ? '−' : '+' }}</span>
          </button>
          <div v-if="openFaq === i" class="body">{{ item.a }}</div>
        </div>
      </div>
    </section>

    <div v-if="buying || pending || result" class="buy-mask" @click.self="closeBuy">
      <div class="buy-dialog">
        <template v-if="result">
          <h3>支付成功</h3>
          <p>订单 {{ result.orderNo }} 已到账，激活码也已发到 {{ result.email }}。</p>
          <div class="buy-code">{{ result.licenseCode }}</div>
          <div class="buy-actions">
            <button type="button" class="dl-btn ghost" @click="copyCode">{{ copied ? '已复制' : '复制激活码' }}</button>
            <button type="button" class="dl-btn" @click="closeBuy">完成</button>
          </div>
        </template>
        <template v-else-if="pending">
          <h3>{{ pending.payType === 'alipay' ? '支付宝' : '微信' }}支付</h3>
          <p>订单 {{ pending.orderNo }} · {{ pending.planName }}。支付完成后会自动显示激活码。</p>
          <div v-if="pending.qrcode" class="pay-qr">
            <img :src="qrSrc(pending.qrcode)" alt="支付二维码" />
            <small>请使用{{ pending.payType === 'alipay' ? '支付宝' : '微信' }}扫码</small>
          </div>
          <div class="buy-actions">
            <a v-if="pending.payurl" class="dl-btn" :href="pending.payurl" target="_blank" rel="noreferrer">打开支付页</a>
            <button type="button" class="dl-btn-disabled" @click="closeBuy">取消</button>
          </div>
        </template>
        <template v-else-if="buying">
          <h3>购买 {{ buying.name }}</h3>
          <p>金额：¥{{ priceText(buying) }} · {{ buying.periodLabel }}。支付成功后激活码会发到邮箱。</p>
          <form @submit.prevent="submitBuy">
            <label>接收邮箱
              <input v-model="email" type="email" required placeholder="name@company.com" />
            </label>
            <div class="pay-methods">
              <button type="button" :class="{ on: payType === 'wxpay' }" @click="payType = 'wxpay'">微信支付</button>
              <button type="button" :class="{ on: payType === 'alipay' }" @click="payType = 'alipay'">支付宝</button>
            </div>
            <p v-if="formError" class="adm-error">{{ formError }}</p>
            <div class="buy-actions">
              <button type="button" class="dl-btn-disabled" @click="closeBuy">取消</button>
              <button class="dl-btn" :disabled="busy">{{ busy ? '正在拉起支付…' : '去支付' }}</button>
            </div>
          </form>
        </template>
      </div>
    </div>
  </main>
</template>

<style scoped>
.hx-price-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 20px;
  margin: 28px 0 52px;
  align-items: stretch;
}

@media (max-width: 900px) {
  .hx-price-grid {
    grid-template-columns: 1fr;
  }
}

.hx-card {
  display: flex;
  flex-direction: column;
  padding: 28px 26px 26px;
  border-radius: 20px;
  border: 1px solid #e5e7eb;
  background: #fff;
  box-shadow: 0 2px 10px rgba(15, 23, 42, 0.03);
  transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
}

.hx-card:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 30px rgba(15, 23, 42, 0.06);
}

.hx-card.featured {
  border-color: #d1d5db;
  background-color: #fff;
  background-image:
    linear-gradient(to right, rgba(15, 23, 42, 0.032) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(15, 23, 42, 0.032) 1px, transparent 1px);
  background-size: 20px 20px;
  box-shadow: 0 8px 28px rgba(15, 23, 42, 0.06);
}

.hx-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 28px;
  margin-bottom: 10px;
}

.hx-en {
  font-size: 14px;
  font-weight: 500;
  color: #6b7280;
}

.hx-badge {
  padding: 4px 12px;
  border-radius: 999px;
  border: 1px solid #e5e7eb;
  background: #fff;
  font-size: 12px;
  font-weight: 500;
  color: #374151;
}

.hx-toggle {
  display: inline-flex;
  align-self: flex-start;
  padding: 3px;
  border-radius: 999px;
  border: 1px solid #e5e7eb;
  background: #fff;
  margin-bottom: 14px;
  gap: 2px;
}

.hx-toggle button {
  border: 0;
  background: transparent;
  color: #6b7280;
  font-size: 13px;
  font-weight: 500;
  padding: 5px 14px;
  border-radius: 999px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}

.hx-toggle button.on {
  background: #111827;
  color: #fff;
}

.hx-title {
  margin: 0 0 12px;
  font-size: 22px;
  font-weight: 700;
  color: #111827;
}

.hx-price-row {
  display: flex;
  align-items: baseline;
  gap: 4px;
  margin-bottom: 16px;
}

.hx-yen {
  font-size: 26px;
  font-weight: 700;
  color: #111827;
}

.hx-num {
  font-size: 40px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.02em;
  color: #111827;
}

.hx-period {
  margin-left: 6px;
  font-size: 14px;
  color: #6b7280;
}

.hx-desc {
  margin: 0 0 20px;
  font-size: 14px;
  line-height: 1.7;
  color: #4b5563;
  min-height: 48px;
}

.hx-features {
  list-style: none;
  margin: 0 0 24px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 11px;
  flex: 1;
}

.hx-features li {
  position: relative;
  padding-left: 22px;
  font-size: 14px;
  line-height: 1.5;
  color: #374151;
}

.hx-features li::before {
  content: '✓';
  position: absolute;
  left: 0;
  top: 0;
  font-weight: 700;
  color: #111827;
}

.hx-cta {
  margin-top: auto;
}

.hx-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 42px;
  border-radius: 10px;
  border: 1px solid #111827;
  background: #111827;
  color: #fff;
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  transition: opacity 0.15s ease, background 0.15s ease;
}

.hx-btn:hover {
  opacity: 0.9;
}

.hx-btn.ghost {
  background: #fff;
  color: #111827;
  border-color: #d1d5db;
}

.hx-btn.ghost:hover {
  background: #f9fafb;
}
</style>
