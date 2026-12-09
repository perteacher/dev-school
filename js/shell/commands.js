// 가상 셸: 실제 리눅스 명령의 이름·옵션·출력 모양을 따르는 작은 셸.
// run(줄) → { lines, record, cost }  · record 는 사건 판정기(case-runner)가 미션 달성을 확인할 때 쓴다.
import { VFS } from './fs.js';

// 행동력을 쓰는 "조사" 명령. 위치 이동·도움말 같은 건 공짜.
export const COSTING = new Set(['ls', 'cat', 'head', 'tail', 'file', 'grep', 'find', 'wc', 'diff']);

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
  echo: ['echo 글자...', '입력한 글자를 그대로 출력한다.', ['echo hello']],
  whoami: ['whoami', '지금 로그인한 사용자 이름을 보여준다.', ['whoami']],
  history: ['history', '지금까지 입력한 명령을 번호와 함께 보여준다. ↑ ↓ 키로도 불러올 수 있다.', ['history']],
  clear: ['clear', '터미널 화면을 깨끗이 지운다. (Ctrl+L)', ['clear']],
  help: ['help [명령]', '명령 목록이나 명령 하나의 사용법을 한국어로 보여준다.', ['help', 'help grep']],
};

// 셸 명령 외에 게임이 끼워 넣는 명령(open, mark, patch ...)의 도움말은 게임 쪽에서 등록한다.
export const GAME_HELP = {};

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
      } else if (names.length) {
        lines.push({ seg: names.flatMap(([name, node], i) => [{ t: name, c: node.type === 'd' ? 'dir' : /x/.test(node.mode) ? 'exe' : name.startsWith('.') ? 'hidden' : '' }, { t: i < names.length - 1 ? '  ' : '' }]) });
      }
    });
    return { lines, ok, paths };
  };

  function readFiles(cmd, a, fn) {
    if (!a.pos.length) return { lines: [err(`${cmd}: missing file operand`), gloss(`읽을 파일 이름을 뒤에 써줘. 예) ${cmd} notes.txt`)], ok: false };
    const lines = [], paths = [];
    let ok = true;
    for (const p of a.pos) {
      const abs = vfs.resolve(p, sh.cwd, home);
      const n = vfs.get(abs);
      if (!n) { lines.push(...notFound(cmd, p)); ok = false; continue; }
      if (n.type === 'd') { lines.push(err(`${cmd}: ${p}: Is a directory`), gloss('폴더는 읽을 수 없어. 안을 보려면 ls 를 써.')); ok = false; continue; }
      paths.push(abs);
      lines.push(...fn(n.content.replace(/\n$/, '').split('\n'), abs, p));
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

  C.wc = (a) => {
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
    if (!targets.length) return { lines: [err('grep: (standard input): 입력을 기다리는 중...'), gloss('이 게임의 grep 은 파일 이름이 꼭 필요해. 예) grep NULL board.log')], ok: false };
    const list = []; // [shownName, abs, node]
    const lines = [], paths = [];
    let ok = true;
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
    const shellCmds = Object.keys(HELP), gameCmds = Object.keys(GAME_HELP);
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

  sh.commandNames = () => [...Object.keys(HELP), ...Object.keys(sh.extra)].sort();

  sh.run = (line) => {
    const trimmed = line.trim();
    if (!trimmed) return { lines: [], cost: 0, record: null };
    sh.history.push(trimmed);
    if (/[|><;&]/.test(trimmed.replace(/(["'])(?:(?!\1).)*\1/g, ''))) {
      return { lines: [err('bash: 파이프(|)·리다이렉트(>)·이어 쓰기(;) 는 시즌 2 에서 배운다.'), gloss('지금은 명령을 하나씩 실행해줘.')], cost: 0, record: null };
    }
    const tk = tokenize(trimmed);
    if (tk.error) return { lines: [err('bash: ' + tk.error), gloss('따옴표를 열었으면 꼭 닫아줘.')], cost: 0, record: null };
    const [name, ...rest] = tk.tokens;
    const valued = name === 'head' || name === 'tail' ? ['-n'] : [];
    const parsed = parseArgs(rest, valued);
    parsed.raw = rest;
    let res;
    if (sh.extra[name]) res = sh.extra[name](parsed, sh);
    else if (C[name]) res = C[name](parsed);
    else {
      return {
        lines: [err(`bash: ${name}: command not found`), gloss('없는 명령이야. 철자를 확인하거나 help 로 목록을 봐.')],
        cost: 0, record: { name, flags: [], paths: [], cwd: sh.cwd, ok: false, out: '' },
      };
    }
    const out = (res.lines || []).map((l) => l.t ?? (l.seg || []).map((s) => s.t).join('')).join('\n');
    const record = res.record || { name, raw: rest, args: parsed.pos, flags: [...parsed.flags], opts: parsed.opts, paths: res.paths || [], cwd: sh.cwd, ok: !!res.ok, out };
    const cost = res.cost ?? (COSTING.has(name) && res.ok ? 1 : 0);
    return { lines: res.lines || [], cost, record, clear: !!res.clear };
  };

  // Tab 자동완성: 첫 단어는 명령, 그 뒤는 경로
  sh.complete = (line) => {
    const m = line.match(/^(.*?)(\S*)$/);
    const before = m[1], word = m[2];
    if (!before.trim()) {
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
