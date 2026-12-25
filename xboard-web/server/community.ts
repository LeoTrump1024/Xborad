import type { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise'

const defaults = {
  github: '', gitee: '',
  groups: [] as ReturnType<typeof validateCommunity>['groups'],
}
export async function ensureCommunity(pool: Pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS xb_community (
    id TINYINT UNSIGNED PRIMARY KEY COMMENT '官网配置单例',
    revision INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '保存版本号',
    content MEDIUMTEXT NOT NULL COMMENT '仓库地址和交流群 JSON'
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='官网社区设置'`)
  await pool.query('INSERT IGNORE INTO xb_community (id, content) VALUES (1, ?)', [JSON.stringify(defaults)])
}

function invalid(message: string): never {
  throw Object.assign(new Error(message), { status: 400 })
}
function field(value: unknown, max = 80) {
  if (value == null) return ''
  if (typeof value !== 'string' || value.length > max) invalid('字段类型或长度不正确')
  return value.trim()
}
function link(value: unknown, host?: string) {
  const raw = field(value, 1024)
  if (!raw) return ''
  let url: URL
  try { url = new URL(raw) } catch { return invalid('请填写完整的 HTTPS 地址') }
  if (url.protocol !== 'https:' || url.username || url.password) invalid('只支持 HTTPS 地址')
  if (host) {
    const path = url.pathname.replace(/\/$/, '').replace(/\.git$/, '')
    if (url.host !== host || !/^\/[\w.-]+\/[\w.-]+$/.test(path)) invalid('请填写 https://' + host + '/组织名/仓库名')
    return url.origin + path
  }
  return url.href
}

export function validateCommunity(body: Record<string, unknown>) {
  if (!Array.isArray(body.groups) || body.groups.length > 30) invalid('最多配置 30 个群')
  const groups = body.groups.map(g => {
    if (!g || !['qq', 'wechat'].includes(g.type) || typeof g.enabled !== 'boolean') invalid('群类型或状态无效')
    const name = field(g.name)
    const number = field(g.number, 16)
    const invite = link(g.link)
    const qr = field(g.qr, 720000)
    if (qr && !/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(qr)) link(qr)
    if (number && !/^\d{5,16}$/.test(number)) invalid('QQ群号应为 5 至 16 位数字')
    if (!name || !(qr || invite || (g.type === 'qq' && number))) invalid('请填写群名及至少一种加群方式')
    return { type: g.type, name, nameEn: field(g.nameEn), enabled: g.enabled, number: g.type === 'qq' ? number : '', link: invite, qr }
  })
  return { github: link(body.github, 'github.com'), gitee: link(body.gitee, 'gitee.com'), groups }
}
export async function saveCommunity(pool: Pool, body: Record<string, unknown>) {
  const content = validateCommunity(body)
  if (!Number.isSafeInteger(body.revision)) invalid('缺少配置版本号')
  const [result] = await pool.query<ResultSetHeader>(
    'UPDATE xb_community SET content=?, revision=revision+1 WHERE id=1 AND revision=?',
    [JSON.stringify(content), body.revision],
  )
  if (!result.affectedRows) throw Object.assign(new Error('配置已变更，请刷新后重试'), { status: 409 })
  return { ...content, revision: Number(body.revision) + 1 }
}
export async function readCommunity(pool: Pool, view: 'admin' | 'public' | 'repos') {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT revision,content FROM xb_community WHERE id=1')
  const config: typeof defaults = JSON.parse(rows[0].content)
  // Older installations may still contain the bundled QR code in their saved defaults.
  config.groups = config.groups.filter(g => g.qr !== '/wechat-group.jpg')
  if (view === 'repos') return { github: config.github, gitee: config.gitee }
  if (view === 'admin') return { ...config, revision: rows[0].revision }
  return { ...config, groups: config.groups.filter(g => g.enabled) }
}
