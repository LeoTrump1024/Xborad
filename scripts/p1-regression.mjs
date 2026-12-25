// Run from the repository root with Node, Python 3 and Bash (Git Bash works).
import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import { execFileSync, spawnSync } from 'node:child_process'
import { resolve, dirname } from 'node:path'
import { createPinia } from 'pinia'
import { generateKeyPairSync, verify } from 'node:crypto'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'

const require = createRequire(import.meta.url)
function load(file, mocks = {}) {
  const { outputFiles } = buildSync({
    entryPoints: ['src/' + file + '.ts'], bundle: true, packages: 'external',
    platform: 'node', format: 'cjs', write: false, external: Object.keys(mocks),
  })
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', outputFiles[0].text)(mod, mod.exports, id => mocks[id] ?? require(id))
  return mod.exports
}

const { buildUpdateSql, valuesEqual, editableSelectTable } = load('utils/tableEditSql')
const fields = 'id, user_name, nick_name, email, phone, sex, status, type, dept_id, login_ip, login_time, remark, create_time, update_time, create_by, update_by, deleted'
const selectedFields = fields.split(', ')
assert.equal(editableSelectTable(`SELECT ${fields}
FROM sys_user
WHERE (user_name = 'Alex' OR nick_name = 'Alex') AND deleted = 0
LIMIT 200;`, selectedFields), 'sys_user')
assert.equal(editableSelectTable('SELECT * FROM sys_user', selectedFields), 'sys_user')
for (const sql of ['SELECT a AS id FROM t', 'SELECT * FROM a JOIN b ON a.id=b.id',
  'SELECT id FROM a,b', 'SELECT id FROM other.t', 'SELECT id FROM t UNION SELECT id FROM u',
  'SELECT id FROM t; SELECT id FROM u', 'SELECT id FROM t GROUP BY id', 'SELECT count(*) FROM t']) {
  assert.equal(editableSelectTable(sql, ['id']), null, sql)
}
const cols = [{ name: 'id', column_type: 'text', key: 'PRI' }, { name: 'n', column_type: 'text' }]
const update = n => buildUpdateSql('demo', cols, { id: 'NULL', n: 'before' }, { id: 'NULL', n }, 'sqlite')
assert.equal(valuesEqual(null, ''), false)
assert.equal(valuesEqual(null, 'NULL'), false)
const python = process.platform === 'win32' ? 'python' : 'python3'
const returned = execFileSync(python, ['-c', `
import json,sqlite3,sys
db=sqlite3.connect(':memory:')
db.execute("CREATE TABLE demo(id TEXT PRIMARY KEY,n TEXT)")
db.execute("INSERT INTO demo VALUES('NULL','before')")
out=[]
for stmt in json.load(sys.stdin):
    assert db.execute(stmt).rowcount == 1
    out.append(db.execute('SELECT n FROM demo').fetchone()[0])
print(json.dumps(out))
`], { input: JSON.stringify([null, 'NULL', ''].map(update)) })
assert.deepEqual(JSON.parse(returned), [null, 'NULL', ''])

const { filterRows, filterPredicate, valueCounts, updateVisibleRows } = load('utils/columnFilter')
const sourceRows = [null, '', "O'Reilly", 'NULL', '', 'second'].map((n, id) => ({ id, n }))
const localFilter = (...values) => ({ global: false, values: new Set(values) })
const filters = new Map([['n', localFilter('', null)], ['id', localFilter('1', '4')]])
assert.equal(valueCounts(sourceRows, 'n').find(o => o.value === '').count, 2)
assert.deepEqual(filterRows(sourceRows, filters).map(r => r.id), [1, 4])
assert.deepEqual(filterRows(sourceRows, filters, undefined, 'id').map(r => r.id), [0, 1, 4])
const page = filterRows(sourceRows, filters).reverse().slice(0, 1)
const changed = updateVisibleRows(sourceRows, new Set(page), 'n', 'changed')
assert.deepEqual(changed.map(r => r.n), [null, '', "O'Reilly", 'NULL', 'changed', 'second'])
assert.deepEqual(filterRows(changed, filters, sourceRows).map(r => r.id), [1, 4])
assert.equal(sourceRows[4].n, '')
const predicate = filterPredicate(cols[1], new Set([null, "O'Reilly"]), 'sqlite')
const matched = execFileSync(python, ['-c', `
import json,sqlite3,sys
rows,condition=json.load(sys.stdin)
db=sqlite3.connect(':memory:')
db.execute('CREATE TABLE demo(id INTEGER PRIMARY KEY, n TEXT)')
db.executemany('INSERT INTO demo VALUES(:id,:n)',rows)
print(json.dumps([r[0] for r in db.execute('SELECT id FROM demo WHERE '+condition+' ORDER BY id')]))
`], { input: JSON.stringify([sourceRows, predicate]) })
assert.deepEqual(JSON.parse(matched), [0, 2])

const { rankAiTables, aiSchemaText } = load('utils/aiSchema')
const catalog = [...Array.from({ length: 100 }, (_, i) => 'log_' + i), 'sys_user', 'cloud_account']
const metadata = { sys_user: [{ name: 'user_name' }, { name: 'nick_name' }], cloud_account: [{ name: 'email' }] }
const ranked = rankAiTables('帮我查询叫 alex 的', catalog, metadata, {}, '', ['id', 'user_name', 'nick_name'])
assert.equal(ranked[0], 'sys_user')
assert.match(aiSchemaText(ranked, metadata, {}), /user_name.*nick_name/)
assert.equal(rankAiTables('帮我查询叫 alex 的', catalog, metadata, {}, 'cloud_account', [])[0], 'cloud_account')
assert.equal(rankAiTables('查 @cloud_account', catalog, metadata, {}, 'sys_user', [])[0], 'cloud_account')
assert.equal(aiSchemaText(['log_1'], metadata, {}).includes('user_name'), false)

const { canAutoExecute, simpleReadQuery } = load('utils/aiExecution')
const query = "SELECT * FROM user WHERE username = 'alex' LIMIT 200;"
const opts = { ai_confirm_query: false, ai_confirm_insert: true, ai_confirm_update: true, ai_confirm_delete: true }
const monthly = "SELECT DATE_FORMAT(create_time, '%Y-%m') AS register_month, COUNT(*) AS total, SUM(CASE WHEN status = 0 THEN 1 ELSE 0 END) AS active FROM sys_user WHERE del_flag = '0' AND create_time >= DATE_SUB(NOW(), INTERVAL 3 MONTH) GROUP BY DATE_FORMAT(create_time, '%Y-%m') ORDER BY register_month DESC;"
const writes = { insert: 'INSERT INTO t VALUES (1)', update: 'UPDATE t SET a=1', delete: 'DELETE FROM t WHERE id=1' }
for (const source of ['query', 'agent', 'repair', 'card']) {
  for (const read of [query, monthly]) {
    assert.ok(canAutoExecute(opts, 'sql', source, read))
    assert.equal(canAutoExecute({ ...opts, ai_confirm_query: true }, 'sql', source, read), false)
  }
  for (const [op, sql] of Object.entries(writes)) {
    assert.equal(canAutoExecute(opts, 'sql', source, sql), false)
    for (const key of Object.keys(writes)) {
      const settings = { ...opts, ['ai_confirm_' + key]: false }
      assert.equal(canAutoExecute(settings, 'sql', source, sql), key === op && ['query', 'card'].includes(source))
    }
  }
}
const noPrompts = { ai_confirm_query: false, ai_confirm_update: false, ai_confirm_insert: false, ai_confirm_delete: false }
for (const sql of ['UPDATE t SET x=1; DELETE FROM t', 'DROP TABLE t', 'INSERT INTO t VALUES (1) ON DUPLICATE KEY UPDATE x=1']) {
  assert.equal(canAutoExecute(noPrompts, 'sql', 'card', sql), false)
}
for (const sql of ['UPDATE t SET a=1', 'DROP TABLE t', 'SELECT 1; SELECT 2', 'SELECT * INTO tmp FROM t',
  'SELECT * FROM t FOR UPDATE', 'SELECT unknown_fn(x) FROM t', 'SELECT 1 /* comment */']) {
  assert.equal(simpleReadQuery(sql), false, sql)
}
for (const sql of ['INSERT INTO t VALUES (1)', 'UPDATE t SET a=1', 'DELETE FROM t',
  'SELECT 1; DELETE FROM t', 'WITH c AS (SELECT 1) UPDATE t SET a=2']) {
  for (const source of ['query', 'repair', 'agent', 'card']) {
    assert.equal(canAutoExecute(opts, 'sql', source, sql), false, sql)
  }
}
const { confirmAi } = load('utils/confirmAi')
for (const sql of ['INSERT INTO t VALUES (1)', 'UPDATE t SET a=1', 'DELETE FROM t']) {
  let modal
  const dialog = { create(options) {
    modal = options
    return { destroy: () => options.onAfterLeave() }
  } }
  for (const action of ['cancel', 'close', 'confirm']) {
    const decision = confirmAi(dialog, 'test', sql)
    const buttons = modal.action().children
    assert.equal(buttons[1].props.type, 'error')
    if (action === 'close') modal.onClose()
    else buttons[action === 'confirm' ? 1 : 0].props.onClick()
    assert.equal(await decision, action === 'confirm')
  }
}
assert.ok(simpleReadQuery('SELECT COUNT(*) FROM demo'))
assert.ok(simpleReadQuery('SHOW CREATE TABLE `user`'))
assert.equal(canAutoExecute(opts, 'ssh', 'agent', query), false)
assert.equal(canAutoExecute(opts, 'api', 'card', query), false)
assert.ok(canAutoExecute({ ai_auto_redis: true }, 'redis', 'agent', 'GET foo'))
assert.equal(canAutoExecute({ ai_auto_redis: true }, 'redis', 'agent', 'GET foo\nDEL foo'), false)
assert.equal(canAutoExecute({ ai_auto_redis: true }, 'redis', 'agent', 'SET foo bar'), false)

const { tableDialect, tableCommentSql } = load('utils/databaseDialect')
assert.match(tableCommentSql('mysql', 'demo'), /TABLE_COMMENT/)
assert.match(tableCommentSql('postgres', 'demo'), /obj_description/)
assert.match(tableCommentSql('sqlserver', 'demo'), /MS_Description/)
assert.match(tableCommentSql('oracle', "a'b"), /A''B/)
assert.equal(tableCommentSql('sqlite', 'demo'), null)
assert.equal(tableDialect('sqlite', 'a"b').clear(), 'DELETE FROM "a""b"')
assert.equal(tableDialect('postgres', 's.t').rename('x'), 'ALTER TABLE "s"."t" RENAME TO "x"')
assert.match(tableDialect('sqlserver', 'a').rename("b'"), /N'b'{3}/)
assert.match(tableDialect('mysql', 'demo').duplicate('x')[0], / LIKE /)
assert.throws(() => tableDialect('oracle', 'a').maintenance('repair'))

const { withTimeout } = load('utils/timeout')
let cancelled = 0
await assert.rejects(withTimeout(Object.assign(new Promise(() => {}), { cancel: async () => { cancelled++ } }), 5))
await withTimeout(Object.assign(Promise.resolve(), { cancel: async () => { cancelled++ } }), 5)
assert.equal(cancelled, 1)

globalThis.localStorage = { getItem: () => null, removeItem() {}, setItem() {} }
let failure = 'offline'
let removed = 0
const { useCloudStore } = load('stores/cloud', {
  '@/api': {
    vaultGet: async () => 'saved',
    vaultRemove: async () => { removed++ },
    cloudMe: async () => { throw failure },
    cloudGetQuota: async () => ({}),
  },
  '@/stores/sessions': { useSessionsStore: () => ({ bindAccount: async () => {} }) },
})
const store = useCloudStore(createPinia())
await store.restore()
assert.equal(removed, 0)
failure = 'AUTH_EXPIRED: expired'
await store.restore()
assert.equal(removed, 1)

const { guardedDeploy, healthUrl } = load('utils/deployGuard')
assert.throws(() => healthUrl('file:///tmp'))
const bash = process.platform === 'win32'
  ? resolve(dirname(execFileSync('where.exe', ['git'], { encoding: 'utf8' }).split(/\r?\n/)[0]), '../bin/bash.exe')
  : 'bash'
function deploy(script, code) {
  const body = guardedDeploy(script, 'http://localhost/ready', 'echo rollback')
  const mock = `curl() { echo ${code}; }\nsleep() { :; }\n`
  const res = spawnSync(bash, ['-s'], { input: mock + body, encoding: 'utf8' })
  if (res.error) throw res.error
  if (res.stderr) console.error(res.stderr,body)
  return res
}
assert.equal(deploy('echo ok', 200).status, 0)
assert.equal(deploy('false', 200).status, 1)
const failed = deploy('echo ok', 503)
assert.equal(failed.status, 2)
assert.match(failed.stdout, /rollback/)

const dir = mkdtempSync(resolve(tmpdir(), 'xb-sign-'))
try {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const pem = resolve(dir, 'test.pem')
  writeFileSync(pem, privateKey.export({ format: 'pem', type: 'pkcs8' }))
  const file = resolve(dir, 'test.exe')
  writeFileSync(file, 'test')
  const output = execFileSync(process.execPath, ['scripts/sign-update.mjs', pem, '1', file], { encoding: 'utf8' })
  const [[hash, signature]] = Object.entries(JSON.parse(output.split('XB_UPDATE_SIGNATURES=')[1]))
  assert.ok(verify(null, Buffer.from('xboard-update-v1\n1\ntest.exe\n' + hash), publicKey, Buffer.from(signature, 'base64')))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
console.log('P1 regression tests passed')
