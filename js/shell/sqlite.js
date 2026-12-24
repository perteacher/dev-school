// 조회 전용 작은 SQL 엔진. 사건 데이터에 든 가짜 표만 읽는다.
// 지원: SELECT 열|*|COUNT(*) FROM 표 [WHERE 조건] [GROUP BY 열] [ORDER BY 열 [DESC]] [LIMIT 수], .tables, .schema
class SqlError extends Error {}

function lex(sql) {
  const out = [];
  const re = /\s+|'((?:[^']|'')*)'|(\d+(?:\.\d+)?)|([A-Za-z_\u3131-\uD79D][\w\u3131-\uD79D]*)|(<=|>=|<>|!=|[=<>(),*;])/gy;
  let i = 0;
  while (i < sql.length) {
    re.lastIndex = i;
    const m = re.exec(sql);
    if (!m) throw new SqlError(sql[i] === "'" ? 'unrecognized token: 닫히지 않은 작은따옴표' : `near "${sql[i]}": syntax error`);
    i = re.lastIndex;
    if (m[1] !== undefined) out.push({ k: 's', v: m[1].replaceAll("''", "'") });
    else if (m[2] !== undefined) out.push({ k: 'n', v: Number(m[2]) });
    else if (m[3] !== undefined) out.push({ k: 'w', v: m[3] });
    else if (m[4] !== undefined) out.push({ k: 'p', v: m[4] });
  }
  return out;
}

export function query(tables, sql) {
  const tk = lex(sql);
  while (tk.length && tk[tk.length - 1].v === ';') tk.pop();
  let i = 0;
  const peek = () => tk[i];
  const isW = (w) => tk[i] && tk[i].k === 'w' && tk[i].v.toUpperCase() === w;
  const isP = (p) => tk[i] && tk[i].k === 'p' && tk[i].v === p;
  const fail = () => { throw new SqlError(tk[i] ? `near "${tk[i].v}": syntax error` : 'incomplete input'); };
  const eatW = (w) => { if (!isW(w)) fail(); i++; };
  const word = () => { if (!tk[i] || tk[i].k !== 'w') fail(); return tk[i++].v; };

  if (!isW('SELECT')) {
    if (peek() && /^(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE)$/i.test(peek().v)) throw new SqlError('attempt to write a readonly database');
    fail();
  }
  i++;
  const sel = [];
  do {
    if (isP(',')) i++;
    if (isP('*')) { i++; sel.push({ all: true }); continue; }
    const w = word();
    if (w.toUpperCase() === 'COUNT' && isP('(')) { i++; if (isP('*')) i++; else word(); if (!isP(')')) fail(); i++; sel.push({ count: true, name: 'COUNT(*)' }); } else sel.push({ col: w, name: w });
  } while (isP(','));
  eatW('FROM');
  const tname = word();
  const T = tables[tname];
  if (!T) throw new SqlError(`no such table: ${tname}`);
  const colIdx = (c) => { const k = T.cols.findIndex((x) => x[0].toLowerCase() === c.toLowerCase()); if (k < 0) throw new SqlError(`no such column: ${c}`); return k; };

  const operand = () => {
    const t = tk[i]; if (!t || t.k === 'p') fail(); i++;
    if (t.k === 'w') { if (t.v.toUpperCase() === 'NULL') return () => null; const c = colIdx(t.v); return (r) => r[c]; }
    return () => t.v;
  };
  const cmp = () => {
    if (isP('(')) { i++; const e = or(); if (!isP(')')) fail(); i++; return e; }
    if (isW('NOT')) { i++; const e = cmp(); return (r) => !e(r); }
    const a = operand();
    if (isW('IS')) { i++; const not = isW('NOT'); if (not) i++; eatW('NULL'); return (r) => (a(r) === null) !== not; }
    if (isW('LIKE')) {
      i++; const b = operand();
      return (r) => { const p = String(b(r)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.'); return new RegExp('^' + p + '$', 'is').test(String(a(r) ?? '')); };
    }
    const op = tk[i] && tk[i].k === 'p' ? tk[i].v : null;
    if (!['=', '!=', '<>', '<', '>', '<=', '>='].includes(op)) fail();
    i++; const b = operand();
    return (r) => { const x = a(r), y = b(r); if (x === null || y === null) return false; switch (op) { case '=': return x === y; case '!=': case '<>': return x !== y; case '<': return x < y; case '>': return x > y; case '<=': return x <= y; default: return x >= y; } };
  };
  const and = () => { let e = cmp(); while (isW('AND')) { i++; const l = e, r2 = cmp(); e = (r) => l(r) && r2(r); } return e; };
  function or() { let e = and(); while (isW('OR')) { i++; const l = e, r2 = and(); e = (r) => l(r) || r2(r); } return e; }

  let rows = T.rows;
  if (isW('WHERE')) { i++; const e = or(); rows = rows.filter(e); }
  let group = null, order = null, limit = Infinity;
  if (isW('GROUP')) { i++; eatW('BY'); group = colIdx(word()); }
  if (isW('ORDER')) {
    i++; eatW('BY');
    const w = word();
    if (w.toUpperCase() === 'COUNT') { if (!isP('(')) fail(); i++; if (isP('*')) i++; else word(); if (!isP(')')) fail(); i++; order = { count: true }; } else order = { col: colIdx(w) };
    if (isW('DESC')) { i++; order.desc = true; } else if (isW('ASC')) i++;
  }
  if (isW('LIMIT')) { i++; if (!tk[i] || tk[i].k !== 'n') fail(); limit = tk[i++].v; }
  if (i < tk.length) fail();

  let groups;
  if (group !== null) { const m = new Map(); for (const r of rows) { if (!m.has(r[group])) m.set(r[group], []); m.get(r[group]).push(r); } groups = [...m.values()]; }
  else if (sel.some((s) => s.count)) groups = [rows];
  else groups = rows.map((r) => [r]);
  if (order) groups = [...groups].sort((a, b) => { const v = (g) => (order.count ? g.length : g[0] && g[0][order.col]); const x = v(a), y = v(b); return (x < y ? -1 : x > y ? 1 : 0) * (order.desc ? -1 : 1); });
  const names = sel.flatMap((s) => (s.all ? T.cols.map((c) => c[0]) : [s.name]));
  const pickers = sel.flatMap((s) => (s.all ? T.cols.map((_, k) => (g) => g[0] && g[0][k]) : s.count ? [(g) => g.length] : [((k) => (g) => g[0] && g[0][k])(colIdx(s.col))]));
  return { cols: names, rows: groups.slice(0, limit).map((g) => pickers.map((p) => p(g) ?? '')) };
}

export const schemaOf = (name, T) => `CREATE TABLE ${name} (${T.cols.map((c) => c.join(' ')).join(', ')});`;
