import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const view = readFileSync(new URL('../src/views/DatabaseView.vue', import.meta.url), 'utf8')
const source = view.slice(view.indexOf('function filterFolderItems('), view.indexOf('const tableGroupNames'))
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText
const filters = { value: {} }
const comments = { value: { 'p::db': { sys_user: '用户管理', account: '用户账号' } } }
const filter = Function('tableFilters', 'tableCommentsByDb', 'dbCacheKey', js + '\nreturn filterFolderItems')(
  filters, comments, (pid, db) => pid + '::' + db)
const names = ['sys_user', 'sys_user_role', 'T_USER', 'users', 'sysXuser', 'account', 'x.y', 'x*y']
function find(pattern) {
  filters.value['db::p::db'] = pattern
  return filter('p', 'db', 'tables', names)
}
assert.deepEqual(find(' UsEr '), names.slice(0, 5))
assert.deepEqual(find('sys_user'), names.slice(0, 2))
assert.deepEqual(find('用户'), ['sys_user', 'account'])
assert.deepEqual(find('管理'), ['sys_user'])
assert.deepEqual(filter('p', 'db', 'tables', ['部门管理表', '部门人员']), ['部门管理表'])
assert.deepEqual(find('sys_'), ['sys_user', 'sys_user_role'])
assert.deepEqual(find('user%'), ['users'])
assert.deepEqual(find('%_role'), ['sys_user_role'])
assert.deepEqual(find('*'), ['x*y'])
assert.deepEqual(find('x.%'), ['x.y'])
assert.deepEqual(find('missing'), [])
assert.equal(filter('p', 'other', 'tables', names), names)
assert.equal(filter('p', 'db', 'views', names), names)
assert.equal(find('  '), names)
console.log('Database tree search regression passed')
