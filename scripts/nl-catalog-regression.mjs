import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

// Exercise the production helpers with a fake catalog and AI, without starting Tauri.
const require = createRequire(import.meta.url)
function load(file, mocks = {}) {
  const src = readFileSync(new URL('../src/utils/' + file + '.ts', import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  })
  const exports = {}
  Function('exports', 'require', outputText)(exports, name => mocks[name] ?? require(name))
  return exports
}
const catalog = load('nlCatalog')
const cfg = { database: 'demo', engine: 'mysql' }
const question = '查询用户ID为50这个人的信息'
const intent = { entities: [['用户', 'user', 'users']], fields: ['id'] }
const tables = Array.from({ length: 1999 }, (_, i) => 'irrelevant_' + i)
const requests = []
let replies = []
let columns = []
let comments = []
let keys = []
let prepared = 0
const api = {
  async aiChat(messages) {
    requests.push(messages)
    return JSON.stringify(replies.shift() ?? intent)
  },
  async listSchemaObjects() { return { tables, views: [] } },
  async executeSql(_, sql) { return { rows: sql.includes('KEY_COLUMN_USAGE') ? keys : comments } },
  async listColumns(_, table) {
    assert.ok(tables.includes(table))
    columns.push(table)
    return [{ name: 'record_no', key: 'PRI' }]
  },
  async validateMysqlSql() { prepared++ },
}
const { resolveNlSchema, validateAiQuery } = load('nlSchema', {
  './nlCatalog': catalog, '@/api': { api }, './timeout': { withTimeout: x => x },
  './databaseDialect': { tableCommentSql: () => 'comments' },
})
const resolve = (q = question, check = () => {}) => resolveNlSchema(cfg, q, '', check)
for (const name of ['sys_user', 't_user', 'x_user', 'independent_45_users']) {
  tables[1999] = name
  columns = []
  const { candidates, digest } = await resolve()
  assert.deepEqual(candidates, [name])
  assert.deepEqual(columns, [name])
  assert.ok(digest.includes('record_no') && !digest.includes('irrelevant_'))
}
tables[1999] = 'opaque_421'
comments = [['opaque_421', '用户信息表']]
assert.deepEqual((await resolve()).candidates, ['opaque_421'])
comments = []
tables[1999] = 'sys_user'
tables.push('sys_user_role', 'sys_user_log', 'sys_role', 'opaque_link')
assert.deepEqual((await resolve()).candidates, ['sys_user'])
keys = [['opaque_link','a','sys_user','record_no'], ['opaque_link','b','sys_role','record_no']]
replies = [{ entities: [['user'], ['role']], fields: [] }]
const multi = await resolve('查询用户和角色')
assert.ok(['sys_user', 'sys_role', 'opaque_link'].every(t => multi.candidates.includes(t)))
assert.ok(multi.candidates.length <= 5)
assert.ok(requests.every(ms => !/sys_user|irrelevant_|opaque_421/.test(JSON.stringify(ms))))
assert.deepEqual((await resolve('@sys_role')).candidates, ['sys_role'])
replies = [{entities:[['missing']]}, intent]
assert.deepEqual((await resolve()).candidates, ['sys_user'])
replies = [{entities:[['missing']]}, {entities:[['missing']]}]
await assert.rejects(resolve(), /未匹配/)
let checks = 0
await assert.rejects(resolve(question, () => { if (++checks > 2) throw Error('切库') }), /切库/)
tables.push('t_user', 'x_user')
assert.equal((await resolve()).candidates.length, 3)
tables.push('a_user', 'b_user', 'c_user')
await assert.rejects(resolve(), /无法区分/)
const picked = await resolveNlSchema(cfg, question, '', () => {}, {}, async (_, names) => {
  assert.ok(names.length > 5)
  return 'x_user'
})
assert.deepEqual(picked.candidates, ['x_user'])
for (const sql of ['SELECT * FROM `user` WHERE id=50', 'select * from other.sys_user',
  'select * from sys_user a join fake f on f.id=a.id', 'select * from (select * from fake) a']) {
  await assert.rejects(validateAiQuery(cfg, sql, ['sys_user']), /未确认/)
}
assert.equal(prepared, 0)
for (const sql of ["select 'from fake' from sys_user", 'SELECT * FROM `demo`.`sys_user` u WHERE u.record_no=50',
  'WITH t AS (SELECT * FROM sys_user) SELECT * FROM t']) {
  await validateAiQuery(cfg, sql, ['sys_user'])
}
assert.equal(prepared, 3)
console.log('NL catalog regression passed')

// Run the editor's actual generation loop with only its I/O and Vue state stubbed.
const view = readFileSync(new URL('../src/views/DatabaseView.vue', import.meta.url), 'utf8')
const source = view.slice(view.indexOf('function nlSystemPrompt('), view.indexOf('const nlIntentByQuery'))
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText
const activeTab = { value: { connected: true, profileId: 'test', database: cfg.database } }
const deps = {
  api, activeTab, chooseTable: undefined, activeQuery: { value: { id: 'test' } }, tableMeta: { value: {} },
  runningQueries: new Map(), connEngine: () => 'mysql', cfgFromTab: () => cfg, assistantTable: () => '',
  resolveNlSchema, validateAiQuery, extractSqlBlocks: load('extractSql', {'@/utils/aiChartSpec': {}}).extractSqlBlocks,
}
const generate = Function(...Object.keys(deps), js + '\nreturn naturalLanguageToSql')(...Object.values(deps))
tables.length = 2000
const validSql = 'SELECT * FROM sys_user WHERE record_no = 50'
let output
api.aiChat = async ([system]) => {
  if (system.content.includes('entities')) {
    assert.ok(!system.content.includes('sys_user'))
    return JSON.stringify(intent)
  }
  assert.match(system.content, /sys_user/)
  assert.match(system.content, /record_no/)
  assert.doesNotMatch(system.content, /irrelevant_/)
  assert.ok(output.length)
  return output.shift()
}
api.validateMysqlSql = async (_, sql) => {
  if (sql.includes('bad_column')) throw Error('SQL 预检查失败: Unknown column')
}
output = ['SELECT * FROM `user` WHERE id=50', validSql]
assert.equal(await generate(question), validSql)
output = ['SELECT bad_column FROM sys_user', validSql]
assert.equal(await generate(question), validSql)
output = ['SELECT * FROM user', 'SELECT * FROM fake']
await assert.rejects(generate(question), /未确认的表/)
assert.equal(output.length, 0)
output = ['NEED_TABLE']
await assert.rejects(generate(question), /明确表名/)
api.aiChat = async () => {
  activeTab.value.database = 'changed'
  return JSON.stringify(intent)
}
await assert.rejects(generate(question), /切换/)
console.log('NL editor generation and retry regression passed')

// Equal suffixes and identical generic primary keys originally caused an early abort.
const collisionTables = ['demo_message_user', 'demo_region_user', 'demo_seed_user',
  'demo_link_user', 'demo_task_user', 'demo_online_user', 'sys_user']
const collisionFields = Object.fromEntries(collisionTables.map(t => [t, [
  { name: 'id', key: 'PRI', comment: '主键' }, { name: 'user_id', comment: '用户ID' },
]]))
collisionFields.sys_user = [{ name: 'id', key: 'PRI', comment: '用户ID' },
  ...['number','name','phone','status'].map(s => ({name: 'user_' + s}))]
for (const aliases of [['用户','user'], ['user'], ['用户信息','user']]) {
  for (const labels of [{ sys_user: '用户管理', demo_seed_user: '初始用户表' }, {}]) {
    assert.deepEqual(catalog.planCatalog(collisionTables, labels, collisionFields,
      {entities: [aliases], fields: ['id']}, '').candidates, ['sys_user'])
  }
}
console.log('Repeated suffix regression passed')

// A many-to-many membership plus a multi-hop grant path, without declared FKs.
const complexQuestion = '查询编号为50的用户所在部门和权限'
const layout = {
  sys_user: ['id', 'login_name'], demo_user_org: ['user_id', 'org_id'],
  demo_org: ['id', 'org_name'], demo_user_post: ['user_id', 'post_id'], demo_post: ['id', 'post_name'],
  demo_post_menu: ['post_id', 'menu_id'], demo_menu: ['id', 'menu_perms'],
}
const snapshot = Object.entries(layout).flatMap(([name, cols]) =>
  cols.map(col => [name, col, col === 'id' ? 'PRI' : '', '']))
for (let i = 0; i < 10; i++) {
  layout['project_' + i + '_permission'] = ['id']
  snapshot.push(['project_' + i + '_permission', 'id', 'PRI', ''])
}
snapshot.push(['demo_post_menu','del_flag','','删除标记 0正常 1删除'])
const complexIntent = { entities: [['用户','user'], ['部门','department','org'], ['权限','permission']], fields: ['id'] }
tables.splice(0, tables.length, ...Object.keys(layout))
activeTab.value.database = cfg.database
api.executeSql = async (_, sql) => ({ rows: sql.includes('information_schema.COLUMNS') ? snapshot : [] })
api.listColumns = async (_, table) => layout[table].map(name => ({ name, key: name === 'id' ? 'PRI' : '' }))
let seen = []
api.aiChat = async ([system]) => {
  if (system.content.includes('entities')) return JSON.stringify(complexIntent)
  const meta = system.content.split('\n').filter(line => line.startsWith('{"table":')).map(line => JSON.parse(line))
  seen = meta.map(row => row.table)
  const alias = t => meta.find(r => r.table === t).alias
  assert.ok(!system.content.includes('demo_post_menu'))
  return 'SELECT DISTINCT ' + alias('demo_org') + '.org_name, ' + alias('demo_menu') +
    '.menu_perms FROM __XB_PATH__ WHERE ' + alias('sys_user') + '.id = 50'
}
const joined = await generate(complexQuestion)
assert.deepEqual(seen.sort(), ['demo_menu','demo_org','sys_user'])
for (const table of Object.keys(layout).slice(0, 7)) assert.ok(joined.includes('`' + table + '`'), joined)
assert.ok(!joined.includes('__XB_PATH__'))
assert.match(joined, /del_flag` = 0/)
console.log(joined)
