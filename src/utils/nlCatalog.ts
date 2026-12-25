import { MySQL } from '@codemirror/lang-sql'

export type CatalogFields = Record<string, { name: string; key?: string | null; comment?: string | null }[]>
export type Relation = [string, string, string, string]
export type Intent = { entities: string[][]; fields: string[]; current: boolean }
export const maxTables = 5

const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase()
  .split(/[^\p{L}\p{N}]+/u).filter(Boolean)
const compact = (s: string) => words(s).join('')
const terms = (v: unknown) => Array.isArray(v)
  ? v.filter((x): x is string => typeof x === 'string' && !!compact(x)).slice(0, 10) : []

export function parseIntent(reply: string): Intent {
  try {
    const value = JSON.parse(reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1))
    if (Array.isArray(value.entities)) return {
      entities: value.entities.map((item: unknown) => {
        if (typeof item === 'string') return terms([item])
        if (item && typeof item === 'object' && 'keywords' in item) return terms(item.keywords)
        return terms(item)
      }).filter((group: string[]) => group.length),
      fields: terms(value.fields), current: value.current === true,
    }
  } catch { /* report an actionable error below */ }
  throw new Error('无法识别查询实体，请补充业务名称或用 @ 指定表名')
}

// Score the physical name and the business label independently: the aliases
// that match them are often in different languages.
function scoreName(table: string, comment: string, aliases: string[]) {
  const tokens = words(table)
  const label = compact(comment).replace(/(?:基本信息|信息|管理|数据|档案)?表?$/, '')
  let name = 0
  let note = 0
  for (const alias of aliases) {
    const term = compact(alias).replace(/(?:基本信息|信息|数据)?表?$/, '')
    if (!term) continue
    const tail = tokens.slice(-words(alias).length).join('')
    name = Math.max(name, tokens.join('') === term ? 110 : tail === term ? 90 :
      tokens.includes(term) ? 35 : tokens.join('').includes(term) && term.length >= 3 ? 20 : 0)
    note = Math.max(note, label === term ? 100 : label.includes(term) ? 35 : 0)
  }
  return name + note
}

// Attributes describe the entity. A non-primary entity_id generally references it.
function entityEvidence(cols: CatalogFields[string], terms: string[]) {
  let attributes = 0
  let identity = false
  let reference = false
  for (const col of cols) {
    const name = compact(col.name)
    const note = compact(col.comment || '')
    const identifier = terms.some(t => name === t + 'id' || note === t + 'id' || note === t + '主键')
    if (identifier) {
      if (col.key === 'PRI') identity = true
      else reference = true
    } else if (terms.some(t => name.startsWith(t) || note.startsWith(t))) {
      attributes++
    }
  }
  return (identity ? 45 : 0) + Math.min(attributes, 5) * 10 - (reference ? 25 : 0)
}

export class CatalogAmbiguity extends Error {
  constructor(readonly entity: string, readonly options: string[]) {
    super('无法区分“' + entity + '”对应的表，请从候选表中选择')
  }
}

type Edge = { to: string; fromKey: string; toKey: string; cost: number }
type PathStep = Edge & { from: string }
export type CatalogPlan = { candidates: string[]; entities: string[]; steps: PathStep[] }

// Declared foreign keys outrank name-based links. Never connect tables by bare "id".
function buildGraph(tables: string[], fields: CatalogFields, relations: Relation[]) {
  const graph = new Map<string, Edge[]>(tables.map(t => [t, []]))
  const add = ([a, x, b, y]: Relation, cost: number) => {
    if (a === b || !graph.has(a) || !graph.has(b)) return
    graph.get(a)!.push({ to: b, fromKey: x, toKey: y, cost })
    graph.get(b)!.push({ to: a, fromKey: y, toKey: x, cost })
  }
  const declared = new Set<string>()
  for (const r of relations) {
    add(r, 1)
    declared.add(r[0] + ':' + r[1])
  }
  const targets = new Map<string, [string, string][]>()
  for (const table of tables) {
    const pk = fields[table]?.filter(c => c.key === 'PRI') ?? []
    if (pk.length !== 1) continue
    const key = pk[0].name
    const parts = words(table)
    const names = new Set([parts.join(''), parts.slice(-1).join(''), parts.slice(-2).join('')])
    for (const name of names) {
      if (!name) continue
      const id = compact(key)
      const ref = id.startsWith(name) ? id : name + id
      if (!targets.has(ref)) targets.set(ref, [])
      targets.get(ref)!.push([table, key])
    }
  }
  for (const table of tables) {
    const parts = words(table)
    for (const col of fields[table] ?? []) {
      if (declared.has(table + ':' + col.name)) continue
      const key = compact(col.name)
      const possible = targets.get(key)
      if (!possible || possible.length > 20) continue
      for (const [target, pk] of possible) {
        const term = words(target).slice(-1)[0]
        // Prefer a link whose name identifies its endpoints over an audit column.
        add([table, col.name, target, pk], parts.includes(term) ? 3 : 8)
      }
    }
  }
  return graph
}

function routes(graph: Map<string, Edge[]>, start: string) {
  const paths = new Map<string, { cost: number; steps: PathStep[] }>()
  paths.set(start, { cost: 0, steps: [] })
  let layer = [start]
  for (let hop = 0; hop < 5 && layer.length; hop++) {
    const next = new Set<string>()
    for (const from of layer) {
      const path = paths.get(from)!
      for (const edge of graph.get(from) ?? []) {
        const cost = path.cost + edge.cost
        if ((paths.get(edge.to)?.cost ?? Infinity) <= cost) continue
        paths.set(edge.to, { cost, steps: [...path.steps, { from, ...edge }] })
        next.add(edge.to)
      }
    }
    layer = [...next]
  }
  return paths
}

export function planCatalog(
  tables: string[], comments: Record<string, string>, fields: CatalogFields,
  intent: Intent, focus: string, relations: Relation[] = [], choices = new Map<string, string>(),
): CatalogPlan {
  const empty = { candidates: [], entities: [], steps: [] }
  const graph = buildGraph(tables, fields, relations)
  const groups = intent.entities.map(aliases => {
    const terms = aliases.map(a => compact(a).replace(/(?:基本信息|信息|数据)?表?$/, '')).filter(t => t.length >= 2)
    const choice = choices.get(aliases[0])
    if (choice && tables.includes(choice)) return [{ table: choice, score: 500, entity: aliases[0] }]
    const ranked = tables.map(table => {
      const cols = fields[table] ?? []
      const name = scoreName(table, comments[table] || '', aliases)
      let feature = 0
      for (const col of cols) {
        const parts = words(col.name)
        const note = compact(col.comment || '')
        if (terms.some(t => note === t || (parts.some(p => p === t || (p.length >= 4 && t.startsWith(p.replace(/s$/, '')))) &&
          !/(_id|Id)$/.test(col.name)))) feature = 65
        else if (terms.some(t => note.includes(t))) feature = Math.max(feature, 28)
      }
      if (!name && !feature) return { table, score: 0, entity: aliases[0] }
      const compound = intent.entities.some(other => other !== aliases &&
        scoreName(table, comments[table] || '', other) > 0)
      const key = cols.some(c => c.key === 'PRI' && intent.fields.some(f => compact(c.name) === compact(f)))
      const score = Math.max(name, feature) + (name && feature ? 15 : 0) +
        (name >= 90 ? entityEvidence(cols, terms) : 0) +
        (key && name >= 90 ? 15 : 0) + (focus === table ? 10 : 0) -
        (compound ? 25 : 0) + Math.min(20, graph.get(table)!.filter(e => e.cost <= 3).length * 2)
      return { table, score, entity: aliases[0] }
    }).filter(t => t.score > 0).sort((a, b) => b.score - a.score)
    return ranked
  })
  if (intent.current && tables.includes(focus)) groups.unshift([{ table: focus, score: 300, entity: focus }])
  if (!groups.length || groups.some(g => !g.length)) return empty
  // Resolve the most certain entity first, then use reachability to break ties locally.
  const confidence = (g: typeof groups[number]) => g[0].score - (g[1]?.score ?? 0)
  groups.sort((a, b) => confidence(b) - confidence(a))
  const entities = new Set<string>()
  const alternates = new Set<string>()
  const steps: PathStep[] = []
  const included = new Set<string>()
  let paths: ReturnType<typeof routes> | undefined
  for (const group of groups) {
    const ranked = group.map(({ table, score }) => {
      const path = paths?.get(table)
      const bonus = path && path.cost > 0 && score >= 45 ? Math.max(0, 110 - 4 * path.cost) : 0
      return { table, score: score + bonus, path }
    }).sort((a, b) => b.score - a.score)
    const best = ranked[0]
    if (ranked[maxTables]?.score === best.score)
      throw new CatalogAmbiguity(group[0].entity, ranked.filter(t => t.score === best.score).map(t => t.table))
    entities.add(best.table)
    for (const step of best.path?.steps ?? []) {
      if (!included.has(step.to)) steps.push(step)
      included.add(step.to)
    }
    included.add(best.table)
    if (groups.length > 1) {
      const nearby = routes(graph, best.table)
      if (!paths) paths = nearby
      else for (const [name, path] of nearby) {
        if (path.cost < (paths.get(name)?.cost ?? Infinity)) paths.set(name, path)
      }
    }
    for (const t of ranked.slice(1, maxTables)) if (t.score >= best.score - 20) alternates.add(t.table)
  }
  if (included.size > maxTables) {
    if (steps.length !== included.size - 1 || entities.size > maxTables)
      throw new Error('未找到可验证的完整关联路径，请补充关联条件')
    return { candidates: [...included], steps, entities: [...entities] }
  }
  for (const table of alternates) if (included.size < maxTables) included.add(table)
  return { candidates: [...included], steps, entities: [...entities] }
}

// Use the editor's tokenizer so strings, comments and quoted names stay distinct.
export function unknownMysqlTables(sql: string, database: string, allowed?: string[]) {
  const tree = MySQL.language.parser.parse(sql)
  const names = new Set(allowed)
  const unknown = new Set<string>()
  const unquote = (s: string) => s.replace(/^`|`$/g, '').replace(/``/g, '`')
  tree.iterate({
    enter(node) {
      if (node.name !== 'Statement' && node.name !== 'Parens') return
      const tokens: { kind: string; text: string }[] = []
      for (let n = node.node.firstChild; n; n = n.nextSibling) {
        if (!n.name.endsWith('Comment')) tokens.push({ kind: n.name, text: sql.slice(n.from, n.to) })
      }
      if (!tokens.some(t => /^(select|delete|update|insert|replace)$/i.test(t.text))) return
      const ctes = new Set<string>()
      let inFrom = false
      let expectTable = false
      for (let i = 0; i < tokens.length; i++) {
        const { kind, text } = tokens[i]
        if (tokens[i + 1]?.text.toLowerCase() === 'as' && tokens[i + 2]?.kind === 'Parens')
          ctes.add(unquote(text))
        if (expectTable) {
          if (/^(low_priority|ignore|lateral)$/i.test(text)) continue
          expectTable = false
          if (kind === 'Parens' || /^(dual|json_table)$/i.test(text)) continue
          const parts = (text.match(/`(?:[^`]|``)+`|[^.\s]+/g) || []).map(unquote)
          const name = parts.pop() || ''
          if (parts.length && parts.join('.') !== database) unknown.add(text)
          else if (allowed && !names.has(name) && (parts.length || !ctes.has(name))) unknown.add(text)
          continue
        }
        if (/^(where|on|group|order|having|limit|set|union|values)$/i.test(text)) inFrom = false
        if (/^(from|join|straight_join)$/i.test(text) || (inFrom && text === ',')) {
          inFrom = expectTable = true
        } else if ((i === 0 && /^update$/i.test(text)) ||
          (/^into$/i.test(text) && /^(insert|replace)$/i.test(tokens[0].text))) expectTable = true
      }
    },
  })
  return [...unknown]
}
