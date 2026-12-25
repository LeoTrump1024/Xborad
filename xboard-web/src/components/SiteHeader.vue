<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { GithubOutlined, MenuOutlined, CloseOutlined } from '@ant-design/icons-vue'
import LogoMark from './LogoMark.vue'
import { english, t } from '../locale'
import { repos, loadRepos, loadGithubStats, githubStars } from '../community'

const open = ref(false)
const route = useRoute()
watch(() => route.fullPath, () => open.value = false)
const links = computed(() => [
  ['/#features', t('产品','Features')], ['/docs', t('文档','Docs')],
  ['/changelog', t('更新日志','Changelog')], ['/releases', t('历史版本','Releases')],
  ['/community', t('交流群','Community')],
  ['/contributors', t('贡献者','Contributors')], ['/feedback', t('反馈','Feedback')],
])
const stars = computed(() => githubStars.value == null ? '' : new Intl.NumberFormat('en', { notation: 'compact' }).format(githubStars.value))
onMounted(async () => {
  try {
    await loadRepos()
    if (!repos.value.github) return
    await loadGithubStats()
  } catch { /* 仓库统计不可用时仍可访问导航 */ }
})
</script>

<template>
  <header class="site-header" @keydown.esc="open = false">
    <div class="wrap header-inner">
      <router-link class="brand" to="/" @click="open = false">
        <span class="brand-mark"><LogoMark /></span>Xboard
      </router-link>
      <nav class="links" :class="{ open }" :aria-label="t('主导航','Main navigation')" id="site-links">
        <router-link v-for="[path,label] in links" :key="path" :to="path" @click="open=false">{{ label }}</router-link>

        <div class="repos">
          <a v-if="repos.github" :href="repos.github" target="_blank" rel="noopener noreferrer" title="GitHub"><GithubOutlined /> GitHub <b v-if="stars">★ {{ stars }}</b></a>
          <router-link v-else to="/contributors#repos" @click="open=false"><GithubOutlined /> GitHub</router-link>
        </div>
      </nav>
      <button class="language" :aria-label="t('Switch to English','切换为中文')" @click="english=!english">{{ t('EN','中文') }}</button>
      <router-link class="download" to="/#download" @click="open=false">{{ t('下载','Download') }}</router-link>
      <button class="hamburger" :aria-expanded="open" aria-controls="site-links" :aria-label="t('切换菜单','Toggle menu')" @click="open=!open">
        <CloseOutlined v-if="open"/><MenuOutlined v-else/>
      </button>
    </div>
  </header>
</template>

<style scoped>
.header-inner{width:min(1390px,96%);gap:14px;white-space:nowrap}
.brand{margin-right:auto}
.links,.repos,.repos a,.download,.language,.hamburger{display:flex;align-items:center;justify-content:center}
.links{gap:clamp(12px,1.35vw,24px);font-weight:600;color:var(--muted);font-size:14px}
.links a:hover,.links a.router-link-exact-active:not([href*="#"]){color:#087843}
.repos{gap:7px}
.repos a,.language,.download,.hamburger{gap:6px;height:36px;padding:0 12px;border:1px solid #dfe6e2;background:white;color:#172921;font-weight:600;font-size:14px;border-radius:10px;cursor:pointer}
.repos b{font-size:12px;color:#087843}
.language:hover,.repos a:hover{background:#effaf3}
.download{background:#111318;color:white;border:none;padding:0 17px}
.hamburger{display:none}
@media(max-width:1240px){
  .links{display:none}
  .links.open{display:grid;grid-template-columns:1fr 1fr;padding:20px;gap:20px;position:absolute;top:100%;left:0;right:0;background:white;box-shadow:0 14px 22px #152e2114;max-height:80dvh;overflow:auto}
  .repos{grid-column:1/-1;justify-content:start}
  .hamburger{display:flex}
  .header-inner{gap:6px}
  .language,.download,.hamburger{padding:0 9px;font-size:13px}
}
</style>
