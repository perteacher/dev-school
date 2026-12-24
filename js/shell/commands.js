// 가상 셸: 실제 리눅스 명령의 이름·옵션·출력 모양을 따르는 작은 셸.
// run(줄) → { lines, record, cost }  · record 는 사건 판정기(case-runner)가 미션 달성을 확인할 때 쓴다.
import { VFS } from './fs.js';
import { query, schemaOf } from './sqlite.js';

// 행동력을 쓰는 "조사" 명령. 위치 이동·도움말 같은 건 공짜.
export const COSTING = new Set(['ls', 'cat', 'head', 'tail', 'file', 'grep', 'find', 'wc', 'diff', 'sort', 'uniq', 'cut', 'sqlite3']);
// 2장부터 쓰는 명령 (1장에서는 목록에 보이지 않는다)
const CH2 = ['sort', 'uniq', 'cut', 'sqlite3', 'base64'];

export const HELP = {
  pwd: ['pwd', '지금 있는 폴더의 전체 경로를 보여준다.', ['pwd']],
  ls: ['ls [-a] [-l] [경로]', '폴더 안의 파일 목록을 보여준다. -a 는 점(.)으로 시작하는 숨김 파일까지, -l 은 권한·주인·크기·날짜를 함께 보여준다. -la 처럼 붙여 써도 된다.', ['ls', 'ls -a', 'ls -l /var/log', 'ls -la ~']],
  cd: ['cd [경로]', '다른 폴더로 이동한다. 경로 없이 쓰거나 ~ 를 쓰면 내 홈 폴더로, .. 는 한 단계 위로 간다.', ['cd /var/log', 'cd ..', 'cd ~']],
  cat: ['cat 파일...', '파일 내용을 처음부터 끝까지 출력한다. 여러 파일을 주면 이어서 보여준다.', ['cat notes.txt']],
  head: ['head [-n 줄수] 파일', '파일의 앞부분만 본다. 기본은 10줄.', ['head -n 5 board.log']],
  tail: ['tail [-n 줄수] 파일', '파일의 끝부분만 본다. 로그는 최신 기록이 아래에 쌓이니 tail 을 자주 쓴다.', ['tail -n 5 /var/log/security.log']],
  file: ['file 경로', '그 파일이 어떤 종류인지(글자 파일, 폴더, 스크립트 등) 알려준다.', ['file /srv/hanbitnet/board/render.js']],
  grep: ['grep [-n] [-i] [-r] [-c] 찾을말 [파일·폴더...]', '파일에서 찾을말이 든 줄만 골라 보여준다. -n 줄 번호, -i 대소문자 무시, -r 폴더 안을 전부 뒤짐, -c 줄 대신 개수만.', ['grep NULL board.log', 'grep -n ERROR app.log', 'grep -rn innerHTML /srv/hanbitnet', 'grep -c NULL guestbook.log']],
  find: ['find [시작경로] [-name 패턴] [-type f|d]', '시작경로 아래에서 조건에 맞는 파일·폴더를 찾는다. 패턴의 * 는 아무 글자나, ? 는 한 글자. 패턴은 따옴표로 감싸는 습관을 들이자.', ['find /srv -name "*.js"', 'find . -type d']],
  wc: ['wc [-l] [-w] [-c] 파일...', '줄·단어·바이트 수를 센다. -l 은 줄 수만.', ['wc -l /var/log/access.log']],
  diff: ['diff 파일1 파일2', '두 파일에서 달라진 줄을 보여준다. < 는 파일1에만, > 는 파일2에만 있는 줄이다.', ['diff old.js new.js']],
  sort: ['sort [-n] [-r] [파일]', '줄을 순서대로 정렬한다. -n 은 숫자 크기로, -r 은 거꾸로(큰 것부터). 보통 파이프 뒤에 붙여 쓴다.', ['sort names.txt', 'cut -d" " -f2 search.log | sort', '... | sort -nr']],
  uniq: ['uniq [-c] [파일]', '바로 붙어 있는 같은 줄을 하나로 합친다. -c 는 몇 번 나왔는지 앞에 붙인다. 떨어져 있는 같은 줄은 못 합치니까 꼭 sort 를 먼저 한다.', ['sort ips.txt | uniq -c']],
  cut: ['cut -d"구분글자" -f번호 [파일]', '한 줄을 구분 글자로 잘라 원하는 칸만 꺼낸다. -d 는 자르는 글자, -f 는 몇 번째 칸인지.', ['cut -d" " -f2 /var/log/search.log', 'cut -d" " -f1,3 access.log']],
  sqlite3: ['sqlite3 DB파일 "명령"', '데이터베이스 파일을 읽는다. 여기서는 조회만 된다. 뒤의 명령은 통째로 큰따옴표로 감싸고, 그 안의 글자 값은 작은따옴표로 감싼다.', ['sqlite3 meal.db ".tables"', 'sqlite3 meal.db ".schema posts"', 'sqlite3 meal.db "SELECT * FROM posts LIMIT 5"']],
  base64: ['base64 [-d] [파일]', '글자를 base64 모양으로 바꾼다. -d 는 되돌리기(decode). 비밀번호 없이 누구나 되돌릴 수 있어서 암호가 아니다.', ['echo aGVsbG8= | base64 -d']],
  echo: ['echo 글자...', '입력한 글자를 그대로 출력한다.', ['echo hello']],
  whoami: ['whoami', '지금 로그인한 사용자 이름을 보여준다.', ['whoami']],
  history: ['history', '지금까지 입력한 명령을 번호와 함께 보여준다. ↑ ↓ 키로도 불러올 수 있다.', ['history']],
  clear: ['clear', '터미널 화면을 깨끗이 지운다. (Ctrl+L)', ['clear']],
  help: ['help [명령]', '명령 목록이나 명령 하나의 사용법을 한국어로 보여준다.', ['help', 'help grep']],
};

// 셸 명령 외에 게임이 끼워 넣는 명령(open, mark, patch ...)의 도움말은 게임 쪽에서 등록한다.
export const GAME_HELP = {};

// 따옴표 밖의 | 와 > 로 줄을 나눈다 → { stages: [글자], redirect }
function splitPipe(line) {
  const stages = [];
  let cur = '', q = null, redirect = null, inRedir = false;
  const push = () => { if (inRedir) redirect = cur.trim(); else stages.push(cur.trim()); cur = ''; };
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '\\' && i + 1 < line.length) { cur += ch + line[++i]; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '|') { if (inRedir) return { error: '|' }; if (line[i + 1] === '|') return { error: '||' }; push(); continue; }
    if (ch === '>') { if (inRedir) return { error: '>>' }; push(); inRedir = true; continue; }
    if (ch === '<' || ch === ';' || ch === '&') return { error: ch };
    cur += ch;
  }
  push();
  return { stages, redirect: inRedir ? redirect : null };
}

function tokenize(line) {
  const out = [];
  let cur = '', q = null, had = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === q) { q = null; continue; }
      if (ch === '\\' && q === '"' && i + 1 < line.length) { cur += line[++i]; continue; }
      cur += ch; continue;
    }
    if (ch === '"' || ch === "'") { q = ch; had = true; continue; }
    if (ch === '\\' && i + 1 < line.length) { cur += line[++i]; had = true; continue; }
    if (/\s/.test(ch)) { if (cur || had) { out.push(cur); cur = ''; had = false; } continue; }
    cur += ch;
  }
  if (q) return { error: 'unexpected EOF while looking for matching `' + q + "'" };
  if (cur || had) out.push(cur);
  return { tokens: out };
}

// -rn → r, n  ·  -n 5 (head/tail) 는 값 있는 옵션으로 처리
function parseArgs(tokens, valued = []) {
  const flags = new Set(), opts = {}, pos = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === '--') { pos.push(...tokens.slice(i + 1)); break; }
    if (t.startsWith('-') && t.length > 1 && !/^-\d+$/.test(t)) {
      if (valued.includes(t)) { opts[t] = tokens[++i]; continue; }
      if (t.startsWith('--')) { flags.add(t.slice(2)); continue; }
      for (const ch of t.slice(1)) flags.add(ch);
      continue;
    }
    if (/^-\d+$/.test(t) && valued.includes('-n')) { opts['-n'] = t.slice(1); continue; }
    pos.push(t);
  }
  return { flags, opts, pos };
}

function globRe(pat) {
  let re = '^';
  for (const ch of pat) {
    if (ch === '*') re += '.*';
    else if (ch === '?') re += '.';
    else re += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(re + '$');
}

function fileKind(abs, node) {
  if (node.type === 'd') return 'directory';
  if (!node.content.length) return 'empty';
  if (/\.js$/.test(abs)) return 'JavaScript source, UTF-8 Unicode text';
  if (/\.sh$/.test(abs)) return 'Bourne-Again shell script, ASCII text executable';
  if (/\.(html?)$/.test(abs)) return 'HTML document, UTF-8 Unicode text';
  if (/\.json$/.test(abs)) return 'JSON data';
  if (/\.(conf|cfg)$/.test(abs)) return 'ASCII text';
  if (/\.bak$/.test(abs)) return 'JavaScript source, UTF-8 Unicode text (backup)';
  return /[^\x00-\x7f]/.test(node.content) ? 'UTF-8 Unicode text' : 'ASCII text';
}

// 아주 작은 LCS 기반 diff (기본 출력 형식)
function diffLines(a, b) {
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { ops.push(['=', i, j]); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) { ops.push(['-', i]); i++; }
    else { ops.push(['+', j]); j++; }
  }
  while (i < n) ops.push(['-', i++]);
  while (j < m) ops.push(['+', j++]);
  // 연속된 변경을 묶어 hunk 로
  const out = [];
  let k = 0, ai = 0, bj = 0;
  while (k < ops.length) {
    if (ops[k][0] === '=') { ai = ops[k][1] + 1; bj = ops[k][2] + 1; k++; continue; }
    const del = [], add = [];
    while (k < ops.length && ops[k][0] !== '=') { if (ops[k][0] === '-') del.push(ops[k][1]); else add.push(ops[k][1]); k++; }
    const range = (s, c) => (c <= 1 ? String(s) : s + ',' + (s + c - 1));
    let head;
    if (del.length && add.length) head = range(del[0] + 1, del.length) + 'c' + range(add[0] + 1, add.length);
    else if (del.length) head = range(del[0] + 1, del.length) + 'd' + bj;
    else head = ai + 'a' + range(add[0] + 1, add.length);
    out.push({ t: head, c: 'diffhead' });
    for (const d of del) out.push({ t: '< ' + a[d], c: 'diffdel' });
    if (del.length && add.length) out.push({ t: '---', c: 'dim' });
    for (const d of add) out.push({ t: '> ' + b[d], c: 'diffadd' });
    if (del.length) ai = del[del.length - 1] + 1;
    if (add.length) bj = add[add.length - 1] + 1;
  }
  return out;
}

export function createShell(vfs, opts = {}) {
  const home = opts.home || '/home/student';
  const user = opts.user || 'student';
  const host = opts.host || 'hanbit';
  const sh = {
    vfs, home, user, host,
    cwd: opts.cwd || home,
    prev: null,
    history: [],
    dbs: opts.dbs || {},     // DB 파일 경로 → 표 데이터
    pipes: !!opts.pipes,     // 2장부터 파이프와 저장(>) 사용
    onWrite: opts.onWrite || (() => {}),
    extra: opts.extra || {}, // 게임 명령: name → fn(args, sh) => {lines, ok, record?}
  };

  const err = (t) => ({ t, c: 'err' });
  const gloss = (t) => ({ t: '  ↳ ' + t, c: 'gloss' });

  // 이름이 같은 파일을 파일시스템 전체에서 찾아 진짜 위치를 알려준다
  function locate(p) {
    const base = String(p).replace(/\/+$/, '').split('/').pop();
    if (!base || base === '.' || base === '..' || base === '~') return [];
    const hits = [];
    vfs.walk('/', (path) => { if (path !== '/' && path.split('/').pop() === base) hits.push(path); });
    return hits.slice(0, 3);
  }
  sh.locate = locate;
  const here = () => (sh.cwd === home ? '~ (' + home + ')' : sh.cwd);
  function notFound(cmd, p, example) {
    const out = [err(`${cmd}: ${p}: No such file or directory`)];
    const hits = locate(p);
    if (hits.length) {
      const dir = hits[0].slice(0, hits[0].lastIndexOf('/')) || '/';
      out.push(gloss(`'${p}' 는 지금 위치 ${here()} 에 없어. 실제 위치: ${hits.join(' , ')}`));
      out.push(gloss(`경로를 / 부터 통째로 써줘. 예) ${example ? example(hits[0]) : cmd + ' ' + hits[0]}   (또는 cd ${dir} 로 이동한 뒤 이름만)`));
    } else {
      out.push(gloss(`그런 파일이나 폴더가 없어. 지금 위치는 ${here()}. 철자를 확인하거나, 이름을 알면 find / -name "이름" 으로 위치를 찾아봐.`));
    }
    return out;
  }

  sh.prompt = () => {
    const shown = sh.cwd === home ? '~' : sh.cwd.startsWith(home + '/') ? '~' + sh.cwd.slice(home.length) : sh.cwd;
    return `${user}@${host}:${shown}$`;
  };

  const C = {};

  C.pwd = () => ({ lines: [{ t: sh.cwd }], ok: true });

  C.whoami = () => ({ lines: [{ t: user }], ok: true });

  C.echo = (a) => ({ lines: [{ t: a.pos.join(' ') }], ok: true });

  C.clear = () => ({ lines: [], ok: true, clear: true });

  C.history = () => ({ lines: sh.history.map((h, i) => ({ t: String(i + 1).padStart(5) + '  ' + h })), ok: true });

  C.cd = (a) => {
    const target = a.pos[0] === '-' ? (sh.prev || sh.cwd) : vfs.resolve(a.pos[0] || '~', sh.cwd, home);
    const n = vfs.get(target);
    if (!n) return { lines: [err(`bash: cd: ${a.pos[0]}: No such file or directory`), gloss('그런 폴더가 없어. ls 로 이름을 먼저 확인해봐.')], ok: false };
    if (n.type !== 'd') return { lines: [err(`bash: cd: ${a.pos[0]}: Not a directory`), gloss('파일 안으로는 들어갈 수 없어. 내용을 보려면 cat 을 써.')], ok: false };
    sh.prev = sh.cwd; sh.cwd = target;
    return { lines: [], ok: true, paths: [target] };
  };

  C.ls = (a) => {
    const all = a.flags.has('a'), long = a.flags.has('l');
    const targets = a.pos.length ? a.pos : ['.'];
    const lines = [], paths = [];
    let ok = true;
    targets.forEach((t, idx) => {
      const abs = vfs.resolve(t, sh.cwd, home);
      const n = vfs.get(abs);
      if (!n) { lines.push(err(`ls: cannot access '${t}': No such file or directory`), gloss('그런 경로가 없어.')); ok = false; return; }
      paths.push(abs);
      let names;
      if (n.type === 'f') names = [[t, n]];
      else {
        names = vfs.list(abs).filter((x) => all || !x.startsWith('.')).map((x) => [x, n.children.get(x)]);
        if (all) names = [['.', n], ['..', vfs.get(vfs.resolve('..', abs, home)) || n], ...names];
        if (targets.length > 1) { if (idx) lines.push({ t: '' }); lines.push({ t: t + ':' }); }
      }
      if (long) {
        if (n.type === 'd') lines.push({ t: 'total ' + names.length * 4 });
        for (const [name, node] of names) {
          const size = String(vfs.size(node)).padStart(6);
          lines.push({ seg: [{ t: `${node.mode} 1 ${node.owner.padEnd(7)} ${node.group.padEnd(7)}${size} ${node.mtime} ` }, { t: name, c: node.type === 'd' ? 'dir' : /x/.test(node.mode) ? 'exe' : '' }] });
        }
      } else if (a.piped) {
        for (const [name] of names) lines.push({ t: name });
      } else if (names.length) {
        lines.push({ seg: names.flatMap(([name, node], i) => [{ t: name, c: node.type === 'd' ? 'dir' : /x/.test(node.mode) ? 'exe' : name.startsWith('.') ? 'hidden' : '' }, { t: i < names.length - 1 ? '  ' : '' }]) });
      }
    });
    return { lines, ok, paths };
  };

  const contentLines = (t) => (t === '' ? [] : t.replace(/\n$/, '').split('\n'));
  function readFiles(cmd, a, fn) {
    if (!a.pos.length && a.stdin) return { lines: fn(a.stdin), ok: true, paths: [] };
    if (!a.pos.length) return { lines: [err(`${cmd}: missing file operand`), gloss(`읽을 파일 이름을 뒤에 써줘. 예) ${cmd} notes.txt`)], ok: false };
    const lines = [], paths = [];
    let ok = true;
    for (const p of a.pos) {
      const abs = vfs.resolve(p, sh.cwd, home);
      const n = vfs.get(abs);
      if (!n) { lines.push(...notFound(cmd, p)); ok = false; continue; }
      if (n.type === 'd') { lines.push(err(`${cmd}: ${p}: Is a directory`), gloss('폴더는 읽을 수 없어. 안을 보려면 ls 를 써.')); ok = false; continue; }
      paths.push(abs);
      lines.push(...fn(contentLines(n.content), abs, p));
    }
    return { lines, ok: ok || paths.length > 0, paths };
  }

  C.cat = (a) => readFiles('cat', a, (ls) => ls.map((t) => ({ t })));
  C.head = (a) => {
    const n = parseInt(a.opts['-n'] ?? '10', 10);
    if (Number.isNaN(n)) return { lines: [err(`head: invalid number of lines: '${a.opts['-n']}'`)], ok: false };
    return readFiles('head', a, (ls) => ls.slice(0, n).map((t) => ({ t })));
  };
  C.tail = (a) => {
    const n = parseInt(a.opts['-n'] ?? '10', 10);
    if (Number.isNaN(n)) return { lines: [err(`tail: invalid number of lines: '${a.opts['-n']}'`)], ok: false };
    return readFiles('tail', a, (ls) => ls.slice(Math.max(0, ls.length - n)).map((t) => ({ t })));
  };

  C.file = (a) => {
    if (!a.pos.length) return { lines: [err('Usage: file [-bchikLNnprsvz0] file ...')], ok: false };
    const lines = [], paths = [];
    for (const p of a.pos) {
      const abs = vfs.resolve(p, sh.cwd, home);
      const n = vfs.get(abs);
      if (!n) { lines.push({ t: `${p}: cannot open \`${p}' (No such file or directory)`, c: 'err' }); continue; }
      paths.push(abs);
      lines.push({ t: `${p}: ${fileKind(abs, n)}` });
    }
    return { lines, ok: paths.length > 0, paths };
  };

  C.sort = (a) => readFiles('sort', a, (ls) => {
    const num = a.flags.has('n'), r = a.flags.has('r') ? -1 : 1;
    const key = (x) => parseFloat(x.trim()) || 0;
    const base = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
    return [...ls].sort((x, y) => r * (num ? key(x) - key(y) || base(x, y) : base(x, y))).map((t) => ({ t }));
  });

  C.uniq = (a) => readFiles('uniq', a, (ls) => {
    const g = [];
    for (const l of ls) { if (g.length && g[g.length - 1][0] === l) g[g.length - 1][1]++; else g.push([l, 1]); }
    const out = g.map(([l, n]) => ({ t: a.flags.has('c') ? String(n).padStart(7) + ' ' + l : l }));
    if (new Set(g.map((x) => x[0])).size < g.length) out.push(gloss('같은 줄이 여러 번 따로 나왔어. uniq 는 바로 붙어 있는 줄만 합치니까, 앞에 sort 를 먼저 넣어줘.'));
    return out;
  });

  C.cut = (a) => {
    let d = '\t', f = null;
    const pos = [];
    for (let i = 0; i < a.raw.length; i++) {
      const t = a.raw[i];
      if (t === '-d') d = a.raw[++i]; else if (t === '-f') f = a.raw[++i];
      else if (t.startsWith('-d')) d = t.slice(2); else if (t.startsWith('-f')) f = t.slice(2);
      else pos.push(t);
    }
    const want = String(f || '').split(',').map((x) => x.match(/^(\d+)(?:-(\d+))?$/));
    if (!f || want.some((x) => !x || +x[1] < 1)) return { lines: [err('cut: you must specify a list of fields'), gloss('몇 번째 칸인지 -f 로 알려줘. 예) cut -d" " -f2 /var/log/search.log')], ok: false };
    if (!d || d.length !== 1) return { lines: [err('cut: the delimiter must be a single character'), gloss('자르는 글자는 하나만. 띄어쓰기로 자르려면 -d" " 처럼 따옴표 안에 한 칸을 넣어.')], ok: false };
    return readFiles('cut', { ...a, pos }, (ls) => ls.map((l) => {
      const c = l.split(d);
      if (c.length === 1) return { t: l };
      return { t: want.flatMap((x) => c.slice(+x[1] - 1, +(x[2] || x[1]))).join(d) };
    }));
  };

  C.base64 = (a) => {
    const text = a.stdin ? a.stdin.join('\n') : null;
    const dec = a.flags.has('d') || a.flags.has('decode');
    const conv = (t) => {
      if (!dec) { let b = ''; new TextEncoder().encode(t + '\n').forEach((x) => (b += String.fromCharCode(x))); return btoa(b); }
      return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(t.replace(/\s/g, '')), (c) => c.charCodeAt(0))).replace(/\n$/, '');
    };
    try {
      if (text !== null && !a.pos.length) return { lines: conv(text).split('\n').map((t) => ({ t })), ok: true };
      return readFiles('base64', a, (ls) => conv(ls.join('\n')).split('\n').map((t) => ({ t })));
    } catch { return { lines: [err('base64: invalid input'), gloss('base64 글자가 아니거나 조각이 빠졌어. 조각을 순서대로, 띄어쓰기 없이 이어 붙였는지 봐.')], ok: false }; }
  };

  C.sqlite3 = (a) => {
    const [file, ...rest] = a.raw;
    const eg = '예) sqlite3 /srv/hanbitnet/meal/meal.db ".tables"';
    if (!file) return { lines: [err('sqlite3: DB 파일을 써줘'), gloss(eg)], ok: false };
    const abs = vfs.resolve(file, sh.cwd, home);
    if (!vfs.get(abs)) return { lines: notFound('sqlite3', file, (h) => `sqlite3 ${h} ".tables"`), ok: false };
    const db = sh.dbs[abs];
    if (!db) return { lines: [err('Error: file is not a database'), gloss('이 파일은 데이터베이스가 아니야. 이름이 .db 로 끝나는 파일을 골라줘.')], ok: false };
    if (!rest.length) return { lines: [err('sqlite3: 실행할 명령이 없어'), gloss('이 게임에서는 명령을 한 줄에 같이 써. ' + eg)], ok: false };
    if (rest.length > 1 && !/^\.schema$/.test(rest[0])) return { lines: [err('sqlite3: 명령이 여러 조각으로 나뉘었어'), gloss(`SQL 전체를 큰따옴표로 감싸줘. 예) sqlite3 ${file} "SELECT * FROM posts LIMIT 5"`)], ok: false };
    const sql = rest.join(' ').trim();
    const norm = sql.replace(/;+\s*$/, '').replace(/\s+/g, ' ').toLowerCase();
    const done = (lines) => ({ lines, ok: true, paths: [abs], sql: norm });
    if (/^\.tables$/.test(norm)) return done([{ t: Object.keys(db).join('  ') }]);
    if (/^\.schema/.test(norm)) {
      const n = norm.split(' ')[1];
      if (n && !db[n]) return { lines: [gloss(`'${n}' 라는 표는 없어. .tables 로 이름을 확인해.`)], ok: false };
      return done((n ? [n] : Object.keys(db)).map((x) => ({ t: schemaOf(x, db[x]) })));
    }
    if (norm.startsWith('.')) return { lines: [err(`Error: unknown command: "${norm.slice(1)}"`), gloss('여기서 쓸 수 있는 점 명령은 .tables 와 .schema 야.')], ok: false };
    try {
      const r = query(db, sql);
      const out = r.rows.map((x) => ({ t: x.join('|') }));
      if (!out.length) return { lines: [{ t: '(조건에 맞는 줄이 없어)', c: 'dim' }, gloss('WHERE 의 값을 다시 봐. 대소문자도 똑같아야 해. 행동력은 쓰지 않았어.')], ok: false };
      return done([gloss('칸 순서: ' + r.cols.join(' | ')), ...out]);
    } catch (e) {
      const m = e.message;
      const tip = /no such table/.test(m) ? '그런 표가 없어. .tables 로 이름을 확인해. 지금 있는 표: ' + Object.keys(db).join(', ')
        : /no such column/.test(m) ? '그런 칸이 없어. .schema 로 칸 이름을 확인해. 글자 값이라면 작은따옴표로 감쌌는지도 봐.'
          : /readonly/.test(m) ? '관제실은 증거를 지키려고 읽기만 할 수 있어. SELECT 만 쓸 수 있다.'
            : '문장 모양이 틀렸어. 기본 모양: SELECT 칸 FROM 표 WHERE 칸 = \'값\'';
      return { lines: [err('Error: ' + m), gloss(tip)], ok: false };
    }
  };

  C.wc = (a) => {
    if (!a.pos.length && a.stdin) {
      const t = a.stdin.map((x) => x + '\n').join('');
      const v = { l: a.stdin.length, w: t.split(/\s+/).filter(Boolean).length, c: new TextEncoder().encode(t).length };
      const ks = ['l', 'w', 'c'].filter((k) => a.flags.has(k));
      return { lines: [{ t: ks.length ? ks.map((k) => v[k]).join(' ') : ['l', 'w', 'c'].map((k) => String(v[k]).padStart(7)).join(' ') }], ok: true, paths: [] };
    }
    if (!a.pos.length) return { lines: [err('wc: missing file operand'), gloss('셀 파일을 뒤에 써줘. 예) wc -l access.log')], ok: false };
    const onlyL = a.flags.has('l'), onlyW = a.flags.has('w'), onlyC = a.flags.has('c');
    const any = onlyL || onlyW || onlyC;
    const lines = [], paths = [];
    let tl = 0, tw = 0, tc = 0;
    for (const p of a.pos) {
      const abs = vfs.resolve(p, sh.cwd, home);
      const n = vfs.get(abs);
      if (!n) { lines.push(...notFound('wc', p)); continue; }
      if (n.type === 'd') { lines.push(err(`wc: ${p}: Is a directory`)); continue; }
      paths.push(abs);
      const l = (n.content.match(/\n/g) || []).length;
      const w = n.content.split(/\s+/).filter(Boolean).length;
      const c = vfs.size(n);
      tl += l; tw += w; tc += c;
      const cols = [];
      if (!any || onlyL) cols.push(String(l).padStart(any ? 0 : 7));
      if (!any || onlyW) cols.push(String(w).padStart(any ? 0 : 7));
      if (!any || onlyC) cols.push(String(c).padStart(any ? 0 : 7));
      lines.push({ t: cols.join(' ') + ' ' + p });
    }
    if (paths.length > 1) {
      const cols = [];
      if (!any || onlyL) cols.push(String(tl));
      if (!any || onlyW) cols.push(String(tw));
      if (!any || onlyC) cols.push(String(tc));
      lines.push({ t: cols.join(' ') + ' total' });
    }
    return { lines, ok: paths.length > 0, paths };
  };

  C.find = (a) => {
    // find 는 옵션 순서가 특이해서 직접 해석
    const toks = a.raw;
    let start = '.', i = 0;
    if (toks.length && !toks[0].startsWith('-')) { start = toks[0]; i = 1; }
    let name = null, type = null;
    for (; i < toks.length; i++) {
      if (toks[i] === '-name' || toks[i] === '-iname') { name = { re: globRe(toks[++i] ?? ''), i: toks[i - 1] === '-iname' }; }
      else if (toks[i] === '-type') { type = toks[++i]; }
      else return { lines: [err(`find: unknown predicate \`${toks[i]}'`), gloss('지금 쓸 수 있는 조건은 -name, -iname, -type 이야.')], ok: false };
    }
    if (name && !name.re) return { lines: [err('find: missing argument to `-name\'')], ok: false };
    const abs = vfs.resolve(start, sh.cwd, home);
    if (!vfs.get(abs)) return { lines: [err(`find: '${start}': No such file or directory`)], ok: false };
    const lines = [];
    vfs.walk(abs, (p, n) => {
      const base = p.split('/').pop() || '/';
      if (type === 'f' && n.type !== 'f') return;
      if (type === 'd' && n.type !== 'd') return;
      if (name) {
        const re = name.i ? new RegExp(name.re.source, 'i') : name.re;
        if (!re.test(base)) return;
      }
      const shown = start.startsWith('/') ? p : (start === '.' ? '.' + p.slice(abs.length) : start.replace(/\/$/, '') + p.slice(abs.length));
      lines.push({ t: shown || '.', c: n.type === 'd' ? 'dir' : '' });
    });
    return { lines, ok: true, paths: [abs] };
  };

  C.grep = (a) => {
    if (!a.pos.length) return { lines: [err('Usage: grep [OPTION]... PATTERNS [FILE]...'), gloss('찾을 말을 먼저, 그다음 파일을 써줘. 예) grep -n NULL board.log')], ok: false };
    const [pat, ...files] = a.pos;
    const ci = a.flags.has('i'), num = a.flags.has('n'), rec = a.flags.has('r') || a.flags.has('R'), cnt = a.flags.has('c'), inv = a.flags.has('v');
    let re;
    try { re = new RegExp(pat, ci ? 'i' : ''); } catch { re = new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ci ? 'i' : ''); }
    const targets = files.length ? files : (rec ? ['.'] : []);
    if (!targets.length && !a.stdin) return { lines: [err('grep: (standard input): 입력을 기다리는 중...'), gloss('이 게임의 grep 은 파일 이름이 꼭 필요해. 예) grep NULL board.log')], ok: false };
    const list = []; // [shownName, abs, node]
    const lines = [], paths = [];
    let ok = true;
    if (!targets.length) list.push(['(standard input)', null, { content: a.stdin.join('\n') }]);
    for (const f of targets) {
      const abs = vfs.resolve(f, sh.cwd, home);
      const n = vfs.get(abs);
      if (!n) {
        const pn = vfs.get(vfs.resolve(pat, sh.cwd, home));
        if (pn && pn.type === 'f') { lines.push(err(`grep: ${f}: No such file or directory`), gloss(`순서가 반대인 것 같아. grep 은 "찾을말" 이 먼저, "파일" 이 나중이야. 예) grep ${f} ${pat}`)); ok = false; continue; }
        const flagStr = [...a.flags].length ? '-' + [...a.flags].join('') + ' ' : '';
        lines.push(...notFound('grep', f, (hit) => `grep ${flagStr}${pat} ${hit}`).map((l, i) => (i === 0 ? { t: `grep: ${f}: No such file or directory`, c: 'err' } : l)));
        ok = false; continue;
      }
      paths.push(abs);
      if (n.type === 'd') {
        if (!rec) { lines.push({ t: `grep: ${f}: Is a directory`, c: 'err' }, gloss('폴더 안을 뒤지려면 -r 을 붙여.')); continue; }
        vfs.walk(abs, (p, node) => {
          if (node.type !== 'f') return;
          const shown = f.startsWith('/') ? p : (f === '.' ? p.slice(abs.length + 1) : f.replace(/\/$/, '') + p.slice(abs.length));
          list.push([shown, p, node]);
        });
      } else list.push([f, abs, n]);
    }
    const multi = list.length > 1 || rec;
    for (const [shown, , node] of list) {
      const ls = node.content.replace(/\n$/, '').split('\n');
      let c = 0;
      ls.forEach((line, idx) => {
        const hit = re.test(line) !== inv;
        if (!hit) return;
        c++;
        if (cnt) return;
        const seg = [];
        if (multi) seg.push({ t: shown, c: 'gfile' }, { t: ':', c: 'gsep' });
        if (num) seg.push({ t: String(idx + 1), c: 'gnum' }, { t: ':', c: 'gsep' });
        if (!inv) {
          const g = new RegExp(re.source, re.flags + 'g');
          let last = 0, m;
          while ((m = g.exec(line)) && m[0] !== '') {
            seg.push({ t: line.slice(last, m.index) }, { t: m[0], c: 'gmatch' });
            last = m.index + m[0].length;
          }
          seg.push({ t: line.slice(last) });
        } else seg.push({ t: line });
        lines.push({ seg });
      });
      if (cnt) lines.push({ t: (multi ? shown + ':' : '') + c });
    }
    if (list.length && !cnt && !lines.some((l) => l.seg)) {
      lines.push({ t: '(찾는 말이 든 줄이 하나도 없어)', c: 'dim' });
      let alt = 0;
      if (!ci && !inv) { const ri = new RegExp(re.source, 'i'); for (const [, , node] of list) alt += node.content.split('\n').filter((l) => ri.test(l)).length; }
      if (alt) lines.push(gloss(`grep 은 대소문자를 구분해. 대소문자를 무시하는 -i 를 붙이면 ${alt}줄이 나와. 찾을 말의 대소문자를 다시 봐.`));
      else lines.push(gloss('찾을 말 철자와 파일이 맞는지 확인해. 사건 파일 목표 아래 "대상" 칸에 볼 파일 경로가 적혀 있어.'));
      lines.push(gloss('결과가 없었으니 행동력은 쓰지 않았어.'));
      return { lines, ok: false, paths };
    }
    return { lines, ok: ok || paths.length > 0, paths };
  };

  const shown = (n) => sh.pipes || !CH2.includes(n);

  C.diff = (a) => {
    if (a.pos.length < 2) return { lines: [err(`diff: missing operand after '${a.pos[0] || 'diff'}'`), gloss('비교할 파일 두 개를 써줘. 예) diff old.js new.js')], ok: false };
    const [p1, p2] = a.pos;
    const a1 = vfs.resolve(p1, sh.cwd, home), a2 = vfs.resolve(p2, sh.cwd, home);
    const n1 = vfs.get(a1), n2 = vfs.get(a2);
    if (!n1) return { lines: notFound('diff', p1), ok: false };
    if (!n2) return { lines: notFound('diff', p2), ok: false };
    if (n1.type === 'd' || n2.type === 'd') return { lines: [err('diff: 이 게임의 diff 는 파일 두 개만 비교해.')], ok: false };
    const out = diffLines(n1.content.replace(/\n$/, '').split('\n'), n2.content.replace(/\n$/, '').split('\n'));
    return { lines: out, ok: true, paths: [a1, a2] };
  };

  C.help = (a) => {
    const all = { ...HELP, ...GAME_HELP };
    if (a.pos[0]) {
      const h = all[a.pos[0]];
      if (!h) return { lines: [err(`help: no help topics match \`${a.pos[0]}'`), gloss('help 만 치면 쓸 수 있는 명령 목록이 나와.')], ok: false };
      return { lines: [{ t: '사용법: ' + h[0], c: 'hl' }, { t: '  ' + h[1] }, { t: '예:', c: 'dim' }, ...h[2].map((e) => ({ t: '  $ ' + e, c: 'dim' }))], ok: true };
    }
    const shellCmds = Object.keys(HELP).filter(shown), gameCmds = Object.keys(GAME_HELP);
    return {
      lines: [
        { t: '리눅스 명령', c: 'hl' },
        { t: '  ' + shellCmds.join('  ') },
        { t: '관제실 명령', c: 'hl' },
        { t: '  ' + gameCmds.join('  ') },
        { t: 'help 명령이름 으로 자세한 사용법을 볼 수 있어. Tab 자동완성, ↑↓ 이전 명령.', c: 'dim' },
      ], ok: true,
    };
  };
  C.man = C.help;

  sh.commandNames = () => [...Object.keys(HELP).filter(shown), ...Object.keys(sh.extra)].sort();

  sh.run = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return { lines: [], cost: 0, record: null };
    sh.history.push(trimmed);
    const sp = splitPipe(trimmed);
    const stop = (...lines) => ({ lines, cost: 0, record: null });
    if (!sh.pipes && (sp.error || sp.stages.length > 1 || sp.redirect !== null)) return stop(err('bash: 파이프(|)·저장(>)·이어 쓰기(;) 는 2장에서 배운다.'), gloss('지금은 명령을 하나씩 실행해줘.'));
    if (sp.error) return stop(err(`bash: 이 관제실에서는 ${sp.error} 를 쓰지 않아`), gloss('쓸 수 있는 연결은 파이프 | 와 파일로 저장하는 > 야.'));
    if (sp.stages.some((x) => !x)) return stop(err('bash: syntax error near unexpected token `|\''), gloss('파이프 | 의 앞과 뒤에는 명령이 하나씩 있어야 해.'));
    let target = null;
    if (sp.redirect !== null) {
      const t = tokenize(sp.redirect);
      if (t.error || t.tokens.length !== 1) return stop(err('bash: syntax error near `>\''), gloss('> 뒤에는 저장할 파일 이름 하나만 써. 예) grep NULL a.log > evidence.txt'));
      target = vfs.resolve(t.tokens[0], sh.cwd, home);
      if (vfs.isDir(target)) return stop(err(`bash: ${t.tokens[0]}: Is a directory`));
      if (!target.startsWith(home + '/') || !vfs.isDir(target.slice(0, target.lastIndexOf('/')))) return stop(err(`bash: ${t.tokens[0]}: Permission denied`), gloss(`서버 폴더에는 쓸 수 없어. 내 홈 폴더에 저장해. 예) > ${home}/evidence.txt  (또는 cd ~ 한 다음 > evidence.txt)`));
    }

    let stdin, res;
    const stages = [], paths = [];
    for (const part of sp.stages) {
      const tk = tokenize(part);
      if (tk.error) return stop(err('bash: ' + tk.error), gloss('따옴표를 열었으면 꼭 닫아줘.'));
      const [name, ...rest] = tk.tokens;
      const parsed = parseArgs(rest, name === 'head' || name === 'tail' ? ['-n'] : []);
      parsed.raw = rest;
      parsed.stdin = stdin;
      parsed.piped = stages.length < sp.stages.length - 1 || !!target;
      if (sh.extra[name]) {
        if (sp.stages.length > 1 || target) return stop(err(`bash: ${name} 은 관제실 명령이라 파이프나 저장에 쓸 수 없어`));
        res = sh.extra[name](parsed, sh);
      } else if (C[name] && shown(name)) res = C[name](parsed);
      else {
        return {
          lines: [err(`bash: ${name}: command not found`), gloss('없는 명령이야. 철자를 확인하거나 help 로 목록을 봐.')],
          cost: 0, record: { name, names: [name], stages: [], flags: [], paths: [], cwd: sh.cwd, ok: false, out: '' },
        };
      }
      stages.push({ name, flags: [...parsed.flags], raw: rest, args: parsed.pos, opts: parsed.opts });
      paths.push(...(res.paths || []));
      if (!res.ok && sp.stages.length > 1) {
        return { lines: [...res.lines, gloss(`${stages.length}번째 칸(${name})에서 멈췄어. 여기부터 고쳐봐.`)], cost: 0, record: null };
      }
      stdin = (res.lines || []).filter((l) => !['gloss', 'err', 'dim'].includes(l.c)).map((l) => l.t ?? (l.seg || []).map((x) => x.t).join(''));
    }
    const single = stages.length === 1;
    const st0 = stages[0];
    let lines = res.lines || [];
    const out = lines.map((l) => l.t ?? (l.seg || []).map((x) => x.t).join('')).join('\n');
    if (target && res.ok) {
      const content = stdin.length ? stdin.join('\n') + '\n' : '';
      vfs.put(target, { content, owner: user });
      sh.onWrite(target, content);
      lines = [gloss(`${stdin.length}줄을 ${target} 에 저장했어. 화면에 안 나오는 게 정상이야. cat ${target} 으로 확인해봐.`)];
    }
    const record = (single && !target && res.record) || {
      name: single ? st0.name : 'pipe', names: stages.map((x) => x.name), stages,
      raw: st0.raw, args: st0.args, flags: st0.flags, opts: st0.opts, paths, cwd: sh.cwd, ok: !!res.ok, out,
      sql: res.sql, redirect: res.ok ? target : null,
    };
    const cost = res.cost ?? (res.ok && stages.some((x) => COSTING.has(x.name)) ? 1 : 0);
    return { lines, cost, record, clear: !!res.clear };
  };

  // Tab 자동완성: 첫 단어는 명령, 그 뒤는 경로
  sh.complete = (line) => {
    const m = line.match(/^(.*?)(\S*)$/);
    const before = m[1], word = m[2];
    if (!before.trim() || /\|\s*$/.test(before)) {
      const opts = sh.commandNames().filter((c) => c.startsWith(word));
      return finish(before, word, opts.map((o) => o + ' '));
    }
    const slash = word.lastIndexOf('/');
    const dirPart = slash >= 0 ? word.slice(0, slash + 1) : '';
    const basePart = slash >= 0 ? word.slice(slash + 1) : word;
    const dirAbs = vfs.resolve(dirPart || '.', sh.cwd, home);
    if (!vfs.isDir(dirAbs)) return { line, options: [] };
    const names = vfs.list(dirAbs).filter((n) => n.startsWith(basePart) && (basePart.startsWith('.') || !n.startsWith('.')));
    const opts = names.map((n) => dirPart + n + (vfs.isDir(dirAbs === '/' ? '/' + n : dirAbs + '/' + n) ? '/' : ' '));
    return finish(before, word, opts);
  };

  function finish(before, word, opts) {
    if (!opts.length) return { line: before + word, options: [] };
    if (opts.length === 1) return { line: before + opts[0], options: [] };
    let pre = opts[0];
    for (const o of opts) while (!o.startsWith(pre)) pre = pre.slice(0, -1);
    return { line: before + (pre.length > word.length ? pre : word), options: opts.map((o) => o.trim()) };
  }

  return sh;
}

export { VFS };
