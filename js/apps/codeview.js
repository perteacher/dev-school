// 코드 보기: 줄 번호 + 간단한 색칠. 줄 번호를 누르면 mark 명령을 터미널에 채워준다.
import { appendRedacted } from './terminal.js';

const KW = new Set(['const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'of', 'in', 'while', 'new', 'try', 'catch', 'throw', 'import', 'export', 'from', 'async', 'await', 'true', 'false', 'null', 'undefined', 'typeof', 'this', 'class', 'default']);

function hlJS(line) {
  const out = [];
  let i = 0;
  const push = (t, c) => { if (t) out.push({ t, c }); };
  let plain = '';
  const flush = () => { if (plain) { out.push({ t: plain }); plain = ''; } };
  while (i < line.length) {
    const ch = line[i];
    if (ch === '/' && line[i + 1] === '/') { flush(); push(line.slice(i), 'k-com'); break; }
    if (ch === "'" || ch === '"' || ch === '`') {
      flush();
      let j = i + 1;
      while (j < line.length && line[j] !== ch) { if (line[j] === '\\') j++; j++; }
      push(line.slice(i, j + 1), 'k-str');
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i;
      while (j < line.length && /[\w$]/.test(line[j])) j++;
      const w = line.slice(i, j);
      flush();
      if (KW.has(w)) push(w, 'k-kw');
      else if (line[j] === '(') push(w, 'k-fn');
      else if (line[i - 1] === '.') push(w, 'k-prop');
      else push(w);
      i = j;
      continue;
    }
    if (/\d/.test(ch) && !/[\w$]/.test(line[i - 1] || '')) {
      let j = i;
      while (j < line.length && /[\d.]/.test(line[j])) j++;
      flush();
      push(line.slice(i, j), 'k-num');
      i = j;
      continue;
    }
    plain += ch;
    i++;
  }
  flush();
  return out;
}

function hlPlain(line, ext) {
  if (ext === 'sh' || ext === 'conf' || ext === 'md') {
    if (/^\s*#/.test(line)) return [{ t: line, c: 'k-com' }];
  }
  return [{ t: line }];
}

export class CodeView {
  constructor(root, { onMarkPick }) {
    this.root = root;
    this.onMarkPick = onMarkPick;
    this.path = null;
    this.text = '';
    this.marks = [];
    root.addEventListener('scroll', () => this.closePop());
    this.empty();
  }

  empty() {
    this.path = null;
    this.root.innerHTML = '<div class="code-empty">아직 연 파일이 없어.<br>터미널에서 <code class="c">open code 경로</code> 로 열면 줄 번호가 붙은 코드 화면이 여기 뜬다.<br>줄 번호를 누르면 그 줄을 표시하는 <code class="c">mark</code> 명령이 터미널에 채워진다.</div>';
  }

  show(path, text, marks = []) {
    this.path = path;
    this.text = text;
    this.marks = marks;
    this.render();
  }

  setMarks(marks) { this.marks = marks; if (this.path) this.render(); }

  render() {
    const root = this.root;
    root.textContent = '';
    const head = document.createElement('div');
    head.className = 'code-path';
    const b = document.createElement('b');
    b.textContent = this.path;
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent = '줄 번호를 누르면 mark 명령을 채워줘';
    head.append('📄 ', b, hint);
    root.appendChild(head);
    const ext = (this.path.match(/\.(\w+)$/) || [])[1] || '';
    const isJS = ext === 'js' || ext === 'bak' || ext === 'html';
    const tbl = document.createElement('table');
    tbl.className = 'code';
    const lines = this.text.replace(/\n$/, '').split('\n');
    lines.forEach((ln, idx) => {
      const n = idx + 1;
      const tr = document.createElement('tr');
      const mk = this.marks.find((m) => m.file === this.path && m.line === n);
      if (mk) tr.className = 'mk-' + mk.kind;
      const tn = document.createElement('td');
      tn.className = 'n';
      tn.textContent = n;
      tn.addEventListener('click', (e) => this.pop(e, n, tr));
      const tc = document.createElement('td');
      for (const sg of isJS ? hlJS(ln) : hlPlain(ln, ext)) {
        if (!sg.c && /NULL|\[가려짐/.test(sg.t)) { decorate(tc, sg.t); continue; }
        if (!sg.c) { tc.appendChild(document.createTextNode(sg.t)); continue; }
        const s = document.createElement('span');
        s.className = sg.c;
        s.textContent = sg.t;
        tc.appendChild(s);
      }
      tr.append(tn, tc);
      tbl.appendChild(tr);
    });
    root.appendChild(tbl);
  }

  pop(e, n, tr) {
    this.closePop();
    this.root.querySelectorAll('tr.sel').forEach((x) => x.classList.remove('sel'));
    tr.classList.add('sel');
    const p = document.createElement('div');
    p.className = 'mark-pop';
    const mk = (kind, label) => {
      const btn = document.createElement('button');
      btn.className = 'btn small';
      btn.textContent = label;
      btn.addEventListener('click', () => { this.closePop(); this.onMarkPick(n, kind); });
      return btn;
    };
    p.append(mk('sink', `${n}번 줄 → sink`), mk('source', `${n}번 줄 → source`));
    const r = this.root.getBoundingClientRect();
    p.style.left = (e.clientX - r.left + 14) + 'px';
    p.style.top = (e.clientY - r.top + this.root.scrollTop - 12) + 'px';
    this.root.appendChild(p);
    this.popEl = p;
    setTimeout(() => document.addEventListener('mousedown', this._off = (ev) => { if (!p.contains(ev.target)) this.closePop(); }), 0);
  }

  closePop() {
    if (this.popEl) { this.popEl.remove(); this.popEl = null; }
    if (this._off) { document.removeEventListener('mousedown', this._off); this._off = null; }
  }
}

function decorate(parent, text) {
  const parts = text.split(/(NULL)/);
  for (const p of parts) {
    if (p === 'NULL') { const s = document.createElement('span'); s.className = 'k-null'; s.textContent = p; parent.appendChild(s); }
    else if (p) appendRedacted(parent, p);
  }
}
