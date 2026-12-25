<script setup lang="ts">
import { t } from '../locale'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { ArrowDownOutlined, DownloadOutlined } from '@ant-design/icons-vue'
import DesktopPreview from '../components/DesktopPreview.vue'
import PlatformIcons from '../components/PlatformIcons.vue'
import type { PublicDownloads } from '../admin/types'

const aiTab = ref<'sql' | 'redis' | 'ssh'>('sql')
const macChip = ref<'apple' | 'intel'>('apple')
const currentOs = ref<'mac' | 'windows' | null>(null)
const catalog = ref<PublicDownloads | null>(null)
const openFaq = ref(0)

const aiCopy = computed(() => ({
  sql: {
    title: 'SQL Agent',
    prompt: t('帮我查最近一周下单最多的用户', 'Find the top users by order count over the past week'),
    result: 'SELECT user_id, COUNT(*) orders FROM orders WHERE created_at >= NOW() - INTERVAL 7 DAY GROUP BY user_id ORDER BY orders DESC LIMIT 20;',
  },
  redis: {
    title: 'Redis Agent',
    prompt: t('找出 session:* 里 TTL 小于 60 秒的键', 'Find session:* keys with a TTL under 60 seconds'),
    result: 'SCAN 0 MATCH session:* COUNT 200\nTTL session:u_1024  →  41',
  },
  ssh: {
    title: t('终端 Agent', 'Terminal Agent'),
    prompt: t('看一下 nginx 是否在跑，并把 error.log 最后 50 行拉出来', 'Check Nginx and show the last 50 lines of error.log'),
    result: 'systemctl status nginx\ntail -n 50 /var/log/nginx/error.log',
  },
}))

const protocols = [
  'MySQL',
  'MariaDB',
  'Redis',
  'PostgreSQL',
  'SQLite',
  'MongoDB',
  'Oracle',
  'SQL Server',
  'SSH',
  'SFTP',
  'Telnet',
  '串口',
  'RDP',
  'OceanBase',
]
const protocolLoop = [...protocols, ...protocols]
const protocolLoopRev = [...protocols].reverse().concat(protocols)

const faqs = computed(() => [
  {
    q: t('Xboard 可以免费使用吗？', 'Is Xboard free?'),
    a: t('可以。免费版覆盖数据库、Redis、SSH 与 AI 的核心能力。', 'Yes. The free edition includes core database, Redis, SSH and AI features.'),
  },
  {
    q: t('数据会主动上传吗？', 'Is my data uploaded automatically?'),
    a: t('不会。主机、账号、SQL 历史和会话配置默认写在本地。AI 对话只会在你主动发送时走你配置的模型接口（DeepSeek / OpenAI / 通义等），使用自己的 API Key。', 'Connections and SQL history stay local by default. When you send an AI request, it goes to the model provider you configured.'),
  },
  {
    q: t('目前支持哪些平台？', 'Which platforms are supported?'),
    a: t('支持 macOS 和 Windows。请在下载区选择适合你系统和芯片的安装包。', 'Windows and macOS. Choose the installer for your system and processor.'),
  },
  {
    q: t('AI 怎么接入？', 'How do I set up AI?'),
    a: t('在设置里填写自己的 API Key 即可。支持 SQL、Redis、SSH 三个领域的生成、解释、优化和执行辅助。', 'Enter your provider API key in Settings to get help with SQL, Redis and SSH.'),
  },
  {
    q: t('遇到问题如何反馈？', 'How do I report a problem?'),
    a: t('点击页脚的「问题反馈」即可提交。请附上客户端版本、操作系统和复现步骤，并注意隐藏密码等敏感信息。', 'Use Feedback in the footer. Include your OS, version and steps to reproduce, and remove any sensitive information.'),
  },
])

const macBuild = computed(() => catalog.value?.downloads.mac?.[macChip.value] || null)
const winBuild = computed(() => catalog.value?.downloads.windows?.installer || null)

function onKey(e: KeyboardEvent) {
  const tag = (e.target as HTMLElement | null)?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA') return
  if (e.key.toLowerCase() === 'd') {
    document.getElementById('download')?.scrollIntoView({ behavior: 'smooth' })
  }
  if (e.key.toLowerCase() === 'm') {
    document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' })
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  const ua = navigator.userAgent
  if (/Windows/i.test(ua)) currentOs.value = 'windows'
  else if (/Macintosh/i.test(ua)) currentOs.value = 'mac'
  void fetch('/api/releases')
    .then((res) => (res.ok ? res.json() : null))
    .then((data: PublicDownloads | null) => {
      if (!data) return
      catalog.value = data
      if (!data.downloads.mac?.[macChip.value]) {
        if (data.downloads.mac?.apple) macChip.value = 'apple'
        else if (data.downloads.mac?.intel) macChip.value = 'intel'
      }
    })
    .catch(() => undefined)
})
onUnmounted(() => window.removeEventListener('keydown', onKey))
</script>

<template>
  <main class="home">
    <section class="hero">
      <div class="wrap">
        <h1>{{ t("新一代", "One workspace for ") }}<em>{{ t("开发运维面板工具", "development and ops") }}</em></h1>
        <p class="hero-lead">{{ t("用 Xboard 管理数据库、连接服务器，", "Manage databases and servers in Xboard. ") }}<span>{{ t("调试 API 时也能随时调用 AI 助手。", "Debug APIs with help from your AI assistant.") }}</span></p>
        <div class="cta-row">
          <a class="btn btn-dark" href="#download" aria-keyshortcuts="d">
            <DownloadOutlined /> {{ t("免费下载", "Free download") }}
          </a>
          <a class="btn btn-light" href="#features" aria-keyshortcuts="m">
            {{ t("探索功能", "Explore features") }} <ArrowDownOutlined />
          </a>
        </div>
        <PlatformIcons />
        <DesktopPreview />
      </div>
    </section>
    <section id="features" class="section wrap">
      <h2 class="section-title">{{ t("从数据查询到服务器运维", "From queries to server operations") }}</h2>

      <article class="feature">
        <div class="feature-copy">
          <h3>{{ t("琐碎操作交给 AI，专注解决问题", "Get a head start with AI") }}</h3>
          <p>
            {{ t("写 SQL、查 Redis、排服务器问题，描述需求就能让助手起草命令。少查语法、少切窗口，把时间留给验证结果。", "Describe a task and review the SQL, Redis or shell commands the assistant drafts for you.") }}
          </p>
          <ul>
            <li>{{ t("BYOK：使用自己的 API Key 接入 DeepSeek、OpenAI、通义", "Use your own API key with DeepSeek, OpenAI or Qwen") }}</li>
            <li>{{ t("SQL、Redis、SSH 三个领域的技能可独立使用", "Choose a dedicated assistant for SQL, Redis or SSH") }}</li>
            <li>{{ t("生成、解释、优化、修复，并可在工作区继续执行", "Generate, explain, optimize and run commands in your workspace") }}</li>
            <li>{{ t("对话记录保存在本地，不强制云同步", "Keep conversations on this device without cloud sync") }}</li>
          </ul>
        </div>
        <div>
          <div class="pills">
            <button class="pill" :class="{ active: aiTab === 'sql' }" @click="aiTab = 'sql'">SQL Agent</button>
            <button class="pill" :class="{ active: aiTab === 'redis' }" @click="aiTab = 'redis'">Redis Agent</button>
            <button class="pill" :class="{ active: aiTab === 'ssh' }" @click="aiTab = 'ssh'">{{ t("终端 Agent", "Terminal Agent") }}</button>
          </div>
          <div class="mock" aria-label="AI 工作区示意">
            <div class="mock-bar">
              <span class="dot r" /><span class="dot y" /><span class="dot g" />
              {{ aiCopy[aiTab].title }}
            </div>
            <div class="mock-body" style="grid-template-columns: 1fr">
              <div class="mock-main">
                <span class="chip">{{ t("自然语言", "Your request") }}</span>
                <p style="margin: 12px 0 0">{{ aiCopy[aiTab].prompt }}</p>
                <div class="sql">
                  <b>{{ t("# 生成结果", "# Result") }}</b><br />
                  <em>{{ aiCopy[aiTab].result }}</em>
                </div>
              </div>
            </div>
          </div>
        </div>
      </article>

      <article class="feature reverse">
        <div class="feature-copy">
          <h3>{{ t("让数据操作更顺手", "Query and edit your data") }}</h3>
          <p>{{ t("写 SQL、改表格、看结构，在一个界面里接着做。MySQL / MariaDB 深度可用，其它引擎持续接入。", "Write SQL, edit rows and explore schemas in one view, with full workflows for MySQL and MariaDB.") }}</p>
          <ul>
            <li>{{ t("SQL 查询、结果导出、查询历史", "Run SQL, export results and revisit past queries") }}</li>
            <li>{{ t("库表树、列信息、DDL 与建表向导", "Browse schemas, inspect DDL and create tables") }}</li>
            <li>{{ t("表格内编辑并回写 SQL", "Edit rows and review generated SQL") }}</li>
            <li>{{ t("兼容 MySQL、MariaDB、SQLite，并预留 Postgres、Oracle、MongoDB", "Work with MySQL, MariaDB and SQLite, with support for additional engines in progress") }}</li>
          </ul>
        </div>
        <div class="mock" aria-label="数据库工作区示意">
          <div class="mock-bar">
            <span class="dot r" /><span class="dot y" /><span class="dot g" />
            {{ t("生产库 · MySQL 8.4", "Production · MySQL 8.4") }}
          </div>
          <div class="mock-body">
            <aside class="mock-side">
              <div class="side-item">orders</div>
              <div class="side-item active">users</div>
              <div class="side-item">payments</div>
              <div class="side-item">sessions</div>
            </aside>
            <div class="mock-main">
              <div class="sql"><b>SELECT</b> id, name, created_at <b>FROM</b> users <b>LIMIT</b> 20;</div>
              <table class="table">
                <thead>
                  <tr><th>id</th><th>name</th><th>created_at</th></tr>
                </thead>
                <tbody>
                  <tr><td>1024</td><td>Alex</td><td>2026-11-01</td></tr>
                  <tr><td>2048</td><td>Sam</td><td>2026-11-12</td></tr>
                  <tr><td>4096</td><td>Ada</td><td>2026-11-18</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </article>

      <article class="feature">
        <div class="feature-copy">
          <h3>{{ t("Redis 键空间，一眼看清", "Explore Redis keys") }}</h3>
          <p>{{ t("浏览库、扫描键、改 TTL、编辑 Hash / List / ZSet，不用再切到另一套客户端。", "Browse databases, scan keys and change expiry times from a single client.") }}</p>
          <ul>
            <li>{{ t("多库切换、模糊匹配与键详情", "Switch databases and filter keys by pattern") }}</li>
            <li>{{ t("String / Hash / List / Set / ZSet 读写", "Read and write strings, hashes, lists, sets and sorted sets") }}</li>
            <li>{{ t("重命名、过期时间、批量删除", "Rename keys, set expiry times and delete in batches") }}</li>
            <li>{{ t("命令执行与内存占用一览", "Run commands and review memory usage") }}</li>
          </ul>
        </div>
        <div class="mock" aria-label="Redis 工作区示意">
          <div class="mock-bar">
            <span class="dot r" /><span class="dot y" /><span class="dot g" />
            cache-prod · db0
          </div>
          <div class="mock-body">
            <aside class="mock-side">
              <div class="side-item">db0 · 128 keys</div>
              <div class="side-item active">session:u_1024</div>
              <div class="side-item">cart:u_2048</div>
              <div class="side-item">lock:order</div>
            </aside>
            <div class="mock-main">
              <p><strong>session:u_1024</strong> · Hash · TTL 3600</p>
              <table class="table">
                <thead><tr><th>field</th><th>value</th></tr></thead>
                <tbody>
                  <tr><td>user</td><td>Alex</td></tr>
                  <tr><td>role</td><td>admin</td></tr>
                  <tr><td>ip</td><td>10.0.0.12</td></tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </article>

      <article class="feature reverse">
        <div class="feature-copy">
          <h3>{{ t("终端与文件，无缝配合", "Switch between terminal and files") }}</h3>
          <p>{{ t("一边执行命令，一边浏览远程目录。SSH 隧道、Telnet、串口和 RDP 都放在同一侧栏。", "Run commands alongside remote directories. Open SSH tunnels, Telnet, serial connections and RDP from one sidebar.") }}</p>
          <ul>
            <li>{{ t("SSH 终端、SFTP 上传下载与建目录", "Use SSH, transfer files over SFTP and create folders") }}</li>
            <li>{{ t("SSH 隧道转发本地端口", "Forward local ports over SSH") }}</li>
            <li>{{ t("Telnet / 串口会话", "Start Telnet and serial sessions") }}</li>
            <li>{{ t("RDP 一键拉起远程桌面", "Launch Remote Desktop with one click") }}</li>
          </ul>
        </div>
        <div class="mock" aria-label="SSH 工作区示意">
          <div class="mock-bar">
            <span class="dot r" /><span class="dot y" /><span class="dot g" />
            root@10.0.0.8
          </div>
          <div class="term">
            <div><span class="ok">root@web-1</span>:<span class="cmd">~</span># docker ps</div>
            <div>CONTAINER ID   IMAGE          STATUS</div>
            <div>a91c2e         nginx:1.27     Up 12 hours</div>
            <div>b33d10         mysql:8.4      Up 12 hours</div>
            <div><span class="ok">root@web-1</span>:<span class="cmd">~</span># tail -n 3 /var/log/nginx/access.log</div>
            <div>10.0.0.21 - GET /health 200</div>
          </div>
        </div>
      </article>
    </section>

    <section class="section">
      <div class="wrap">
        <h2 class="section-title">{{ t("支持数据库与协议", "Databases and protocols") }}</h2>
      </div>
      <div class="marquee-wrap">
        <div class="marquee">
          <div v-for="(item, i) in protocolLoop" :key="'a-' + i" class="proto">{{ item === '串口' ? t('串口', 'Serial') : item }}</div>
        </div>
        <div class="marquee alt">
          <div v-for="(item, i) in protocolLoopRev" :key="'b-' + i" class="proto">{{ item === '串口' ? t('串口', 'Serial') : item }}</div>
        </div>
      </div>
    </section>

    <section id="download" class="section wrap">
      <h2 class="section-title">{{ t("下载客户端", "Download Xboard") }}</h2>
      <div class="download-grid">
        <article class="dl-card" :class="{ current: currentOs === 'mac' }">
          <p v-if="currentOs === 'mac'">{{ t("当前系统", "Your system") }}</p>
          <h3>Mac</h3>
          <p>macOS 11+ Big Sur</p>
          <p class="dl-meta">
            <template v-if="macBuild">v{{ macBuild.version }} · {{ macChip === 'apple' ? t('Apple 芯片', 'Apple silicon') : t('Intel 芯片', 'Intel') }} · {{ macBuild.sizeLabel }}</template>
            <template v-else>{{ macChip === 'apple' ? t('Apple 芯片安装包准备中', 'Apple silicon build coming soon') : t('Intel 包即将提供', 'Intel build coming soon') }}</template>
            <span v-if="macBuild?.forceUpdate" class="dl-force">{{ t("强制更新", "Required update") }}</span>
          </p>
          <div class="os-tabs">
            <button :class="{ active: macChip === 'apple' }" @click="macChip = 'apple'">{{ t("Apple 芯片", "Apple silicon") }}</button>
            <button :class="{ active: macChip === 'intel' }" @click="macChip = 'intel'">{{ t("Intel 芯片", "Intel") }}</button>
          </div>
          <a v-if="macBuild" class="dl-btn" :href="macBuild.url">{{ t("下载", "Download") }} {{ macChip === 'apple' ? t('Apple 芯片', 'Apple silicon') : t('Intel 芯片', 'Intel') }}</a>
          <span v-else class="dl-btn-disabled">{{ macChip === 'apple' ? t('即将发布', 'Coming soon') : t('Intel 包即将提供', 'Intel build coming soon') }}</span>
        </article>
        <article class="dl-card" :class="{ current: currentOs === 'windows' }">
          <p v-if="currentOs === 'windows'">{{ t("当前系统", "Your system") }}</p>
          <h3>Windows</h3>
          <p>Windows 10+ / Windows Server 2016+</p>
          <p class="dl-meta">
            <template v-if="winBuild">v{{ winBuild.version }} {{ t("· 安装版 ·", "· Installer ·") }} {{ winBuild.sizeLabel }}</template>
            <template v-else>{{ t("安装包准备中", "Installer coming soon") }}</template>
            <span v-if="winBuild?.forceUpdate" class="dl-force">{{ t("强制更新", "Required update") }}</span>
          </p>
          <a v-if="winBuild" class="dl-btn" :href="winBuild.url">{{ t("下载 安装版", "Download installer") }}</a>
          <span v-else class="dl-btn-disabled">{{ t("即将发布", "Coming soon") }}</span>
        </article>
      </div>
      <p class="hist-more">
        {{ t("需要旧版本？前往", "Looking for an older version? See ") }}
        <router-link to="/releases">{{ t("历史版本", "previous releases") }}</router-link>
        {{ t("下载。", ".") }}
      </p>
    </section>

    <section class="section wrap">
      <div class="faq-head">
        <h2 class="section-title" style="margin-bottom: 8px">{{ t("常见问题", "Frequently asked questions") }}</h2>
        <p>{{ t("关于 Xboard，你想知道的都在这里。", "Get started with Xboard.") }}</p>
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
  </main>
</template>
