import mysql from 'mysql2/promise'
import type { Req, Res } from './admin'
import { resolveCorsOrigin } from './security'

let tunnelPool: mysql.Pool | null = null

export function getTunnelPool(fallbackPool: mysql.Pool): mysql.Pool {
  const host = (process.env.XB_TUNNEL_DB_HOST || '').trim()
  if (!host) return fallbackPool
  if (!tunnelPool) {
    tunnelPool = mysql.createPool({
      host,
      port: Number(process.env.XB_TUNNEL_DB_PORT || 3306),
      user: (process.env.XB_TUNNEL_DB_USER || 'xboard_tunnel').trim(),
      password: process.env.XB_TUNNEL_DB_PASS ?? '',
      database: (process.env.XB_TUNNEL_DB_NAME || 'xboard_tunnel').trim(),
      waitForConnections: true,
      connectionLimit: 4,
      connectTimeout: 8000,
    })
  }
  return tunnelPool
}

function send(res: Res, status: number, data: unknown, req?: Req) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  const origin = req ? resolveCorsOrigin(req.headers.origin) : ''
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.end(JSON.stringify(data))
}

function readBody(req: Req) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 1_000_000) reject(new Error('请求体过大'))
      else chunks.push(chunk)
    })
    req.on('end', () => {
      if (!chunks.length) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>)
      } catch {
        reject(new Error('请求格式不正确'))
      }
    })
  })
}

function iso(value: Date | string | null | undefined) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function maskToken(token: string) {
  const t = token.trim()
  if (!t) return ''
  if (t.length <= 10) return '••••••••'
  return `${t.slice(0, 4)}••••••${t.slice(-4)}`
}

function normalizeDomain(raw: unknown) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^\*?\./, '')
    .replace(/\/.*$/, '')
    .slice(0, 191)
}

export async function ensureTunnelDomains(fallbackPool: mysql.Pool) {
  const tp = getTunnelPool(fallbackPool)
  await tp.query(`CREATE TABLE IF NOT EXISTS domain_configs (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    name VARCHAR(120) NOT NULL DEFAULT '',
    domain VARCHAR(191) NOT NULL,
    zone_id VARCHAR(128) NOT NULL DEFAULT '',
    account_id VARCHAR(128) NOT NULL DEFAULT '',
    api_token VARCHAR(512) NOT NULL DEFAULT '',
    is_default TINYINT(1) NOT NULL DEFAULT 0,
    sort_order INT NOT NULL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_tunnel_domain (domain)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`)
}

export async function routeAdminTunnelDomains(
  fallbackPool: mysql.Pool,
  req: Req,
  res: Res,
  path: string,
  method: string,
  admin: unknown,
): Promise<boolean> {
  if (!admin) return false
  const tp = getTunnelPool(fallbackPool)

  if (method === 'GET' && path === '/api/admin/tunnel-domains') {
    const [rows] = await tp.query<mysql.RowDataPacket[]>(
      `SELECT id, name, domain, zone_id, account_id, api_token, is_default, sort_order, created_at, updated_at
       FROM domain_configs
       ORDER BY is_default DESC, sort_order ASC, id ASC`,
    )
    send(
      res,
      200,
      {
        usingExternalDb: Boolean((process.env.XB_TUNNEL_DB_HOST || '').trim()),
        items: rows.map((row) => {
          const token = String(row.api_token || '').trim()
          return {
            id: Number(row.id),
            name: String(row.name || '').trim(),
            domain: String(row.domain || '').trim().replace(/^\.+/, ''),
            zoneId: String(row.zone_id || '').trim(),
            accountId: String(row.account_id || '').trim(),
            hasToken: Boolean(token),
            apiTokenMasked: maskToken(token),
            isDefault: Number(row.is_default || 0) !== 0,
            sortOrder: Number(row.sort_order || 0),
            createdAt: iso(row.created_at),
            updatedAt: iso(row.updated_at),
          }
        }),
      },
      req,
    )
    return true
  }

  if (method === 'POST' && path === '/api/admin/tunnel-domains') {
    const body = await readBody(req)
    const name = String(body.name || '').trim().slice(0, 120)
    const domain = normalizeDomain(body.domain)
    const zoneId = String(body.zoneId || '').trim().slice(0, 128)
    const accountId = String(body.accountId || '').trim().slice(0, 128)
    const apiToken = String(body.apiToken || '').trim().slice(0, 512)
    let isDefault = Boolean(body.isDefault)
    const sortOrder = Math.floor(Number(body.sortOrder || 0))

    if (!domain || !domain.includes('.')) {
      send(res, 400, { message: '请填写合法的根域名，例如 tunnel.example.com' }, req)
      return true
    }
    if (!zoneId || !apiToken) {
      send(res, 400, { message: '请填写 Cloudflare Zone ID 和 API Token' }, req)
      return true
    }

    const [[cntRow]] = await tp.query<mysql.RowDataPacket[]>(`SELECT COUNT(*) AS n FROM domain_configs`)
    if (Number(cntRow?.n || 0) === 0) {
      isDefault = true
    }
    if (isDefault) {
      await tp.query(`UPDATE domain_configs SET is_default = 0`)
    }
    try {
      await tp.query(
        `INSERT INTO domain_configs (name, domain, zone_id, account_id, api_token, is_default, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [name || domain, domain, zoneId, accountId, apiToken, isDefault ? 1 : 0, sortOrder],
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      if (msg.includes('Duplicate')) {
        send(res, 409, { message: `域名 ${domain} 已存在` }, req)
        return true
      }
      throw err
    }
    send(res, 200, { ok: true }, req)
    return true
  }

  const defaultMatch = path.match(/^\/api\/admin\/tunnel-domains\/(\d+)\/default$/)
  if (method === 'POST' && defaultMatch) {
    const id = Number(defaultMatch[1])
    const [found] = await tp.query<mysql.RowDataPacket[]>(
      `SELECT id FROM domain_configs WHERE id = ? LIMIT 1`,
      [id],
    )
    if (!found[0]) {
      send(res, 404, { message: '域名配置不存在' }, req)
      return true
    }
    await tp.query(`UPDATE domain_configs SET is_default = 0`)
    await tp.query(`UPDATE domain_configs SET is_default = 1 WHERE id = ?`, [id])
    send(res, 200, { ok: true }, req)
    return true
  }

  const verifyMatch = path.match(/^\/api\/admin\/tunnel-domains\/(\d+)\/verify$/)
  if (method === 'POST' && verifyMatch) {
    const id = Number(verifyMatch[1])
    const [found] = await tp.query<mysql.RowDataPacket[]>(
      `SELECT id, domain, zone_id, api_token FROM domain_configs WHERE id = ? LIMIT 1`,
      [id],
    )
    const row = found[0]
    if (!row) {
      send(res, 404, { message: '域名配置不存在' }, req)
      return true
    }
    const zoneId = String(row.zone_id || '').trim()
    const apiToken = String(row.api_token || '').trim()
    if (!zoneId || !apiToken) {
      send(res, 400, { message: 'Zone ID 或 API Token 未填写' }, req)
      return true
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10_000)
    try {
      const resp = await fetch(`https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}`, {
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
      })
      const json = (await resp.json().catch(() => ({}))) as {
        success?: boolean
        result?: { name?: string; status?: string; account?: { id?: string } }
        errors?: { message?: string }[]
      }
      if (!resp.ok || !json.success) {
        const errMsg = json.errors?.[0]?.message || `Cloudflare 返回 HTTP ${resp.status}`
        send(res, 400, { ok: false, message: `校验失败: ${errMsg}` }, req)
        return true
      }
      const cfAccountId = String(json.result?.account?.id || '').trim()
      if (cfAccountId) {
        await tp.query(
          `UPDATE domain_configs SET account_id = IF(account_id = '', ?, account_id) WHERE id = ?`,
          [cfAccountId, id],
        )
      }
      send(
        res,
        200,
        {
          ok: true,
          zoneName: json.result?.name || '',
          status: json.result?.status || '',
          accountId: cfAccountId,
        },
        req,
      )
    } catch (err) {
      send(
        res,
        502,
        { ok: false, message: `无法连接 Cloudflare API: ${err instanceof Error ? err.message : '请求超时'}` },
        req,
      )
    } finally {
      clearTimeout(timer)
    }
    return true
  }

  const itemMatch = path.match(/^\/api\/admin\/tunnel-domains\/(\d+)$/)
  if (itemMatch) {
    const id = Number(itemMatch[1])
    if (method === 'PUT') {
      const body = await readBody(req)
      const [found] = await tp.query<mysql.RowDataPacket[]>(
        `SELECT * FROM domain_configs WHERE id = ? LIMIT 1`,
        [id],
      )
      const existing = found[0]
      if (!existing) {
        send(res, 404, { message: '域名配置不存在' }, req)
        return true
      }
      const name = String(body.name ?? existing.name ?? '').trim().slice(0, 120)
      const domain = body.domain !== undefined ? normalizeDomain(body.domain) : String(existing.domain)
      const zoneId = String(body.zoneId ?? existing.zone_id ?? '').trim().slice(0, 128)
      const accountId = String(body.accountId ?? existing.account_id ?? '').trim().slice(0, 128)
      const rawToken = String(body.apiToken ?? '').trim()
      const apiToken = rawToken ? rawToken.slice(0, 512) : String(existing.api_token || '')
      const isDefault =
        body.isDefault !== undefined ? Boolean(body.isDefault) : Number(existing.is_default || 0) !== 0
      const sortOrder = Math.floor(Number(body.sortOrder ?? existing.sort_order ?? 0))

      if (!domain || !domain.includes('.')) {
        send(res, 400, { message: '请填写合法的根域名' }, req)
        return true
      }
      if (!zoneId || !apiToken) {
        send(res, 400, { message: 'Zone ID 和 API Token 不能为空' }, req)
        return true
      }
      if (isDefault) {
        await tp.query(`UPDATE domain_configs SET is_default = 0 WHERE id <> ?`, [id])
      }
      try {
        await tp.query(
          `UPDATE domain_configs
           SET name = ?, domain = ?, zone_id = ?, account_id = ?, api_token = ?, is_default = ?, sort_order = ?
           WHERE id = ?`,
          [name || domain, domain, zoneId, accountId, apiToken, isDefault ? 1 : 0, sortOrder, id],
        )
      } catch (err) {
        const msg = err instanceof Error ? err.message : ''
        if (msg.includes('Duplicate')) {
          send(res, 409, { message: `域名 ${domain} 已存在` }, req)
          return true
        }
        throw err
      }
      send(res, 200, { ok: true }, req)
      return true
    }

    if (method === 'DELETE') {
      await tp.query(`DELETE FROM domain_configs WHERE id = ?`, [id])
      send(res, 200, { ok: true }, req)
      return true
    }
  }

  return false
}
