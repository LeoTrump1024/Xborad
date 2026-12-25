<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { message } from 'ant-design-vue'
import { CopyOutlined, ExportOutlined, QqOutlined, WechatOutlined } from '@ant-design/icons-vue'
import { api } from '../admin/api'
import { type Community, type Group } from '../community'
import { english, t } from '../locale'

const groups = ref<Group[]>([])
const loading = ref(false)
const failed = ref(false)
async function load() {
  loading.value = true
  failed.value = false
  try { groups.value = (await api<Community>('/api/community', { auth:false })).groups }
  catch { failed.value = true }
  finally { loading.value = false }
}
onMounted(load)
async function copy(number:string) {
  try { await navigator.clipboard.writeText(number); message.success(t('群号已复制','Group ID copied')) }
  catch { message.info(t('请手动复制群号','Select the group ID to copy it')) }
}
</script>

<template>
  <main class="subpage wrap hub">
    <h1>{{ t('加入交流群','Join the community') }}</h1>
    <p class="lead">{{ t('与其他开发者交流使用技巧、反馈问题和分享项目。','Share projects, swap tips and get help from other developers.') }}</p>
    <p v-if="loading">{{ t('加载中…','Loading…') }}</p>
    <button v-else-if="failed" @click="load">{{ t('加载失败，点击重试','Could not load groups. Retry') }}</button>
    <p v-else-if="!groups.length">{{ t('暂时没有开放的交流群','No groups are open right now.') }}</p>
    <div v-else class="grid">
      <article v-for="(group,i) in groups" :key="i">
        <strong v-if="group.type==='qq'" class="qq"><QqOutlined /> QQ</strong>
        <strong v-else><WechatOutlined /> {{ t('微信','WeChat') }}</strong>
        <h2>{{ english && group.nameEn || group.name }}</h2>
        <a v-if="group.qr" :href="group.qr.startsWith('data:') ? undefined : group.qr" target="_blank" rel="noopener noreferrer">
          <img class="qr" :src="group.qr" :alt="t('加群二维码','Group QR code')" referrerpolicy="no-referrer"/>
        </a>
        <p v-if="group.qr">{{ t('扫码加入群聊','Scan to join') }}</p>
        <button v-if="group.number" @click="copy(group.number)">{{ group.number }} <CopyOutlined /> {{ t('复制群号','Copy ID') }}</button>
        <a v-if="group.link" class="action" :href="group.link" target="_blank" rel="noopener noreferrer">{{ t('立即加群','Join group') }} <ExportOutlined /></a>
      </article>
    </div>
  </main>
</template>

<style scoped>
.hub{text-align:center;min-height:64vh;padding-bottom:80px}
.hub>.lead{margin-inline:auto;text-align:center}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr));gap:20px;margin:28px auto;max-width:1050px}
.grid>article{background:white;border:1px solid #dfe8e2;border-radius:18px;padding:26px;box-shadow:0 8px 32px #182d2209;overflow-wrap:anywhere}
.grid strong{color:#087e48}
.grid .qq{color:#1677de}
.grid h2{font-size:20px;margin:12px 0}
.grid p{font-size:14px;color:var(--muted)}
.qr{display:block;margin:14px auto;width:210px;height:210px;object-fit:contain}
.action,button{display:block;width:fit-content;margin:14px auto 0;background:#087843;color:white;border:none;border-radius:9px;padding:10px 16px;cursor:pointer;font-weight:600}
button{color:#087843;background:#eaf8f0}
</style>
