// 터미널 화면: 출력 줄 그리기, 입력·기록·자동완성
const MAX_LINES = 900;

export class Terminal {
  constructor({ out, input, prompt, onSubmit, sh }) {
    this.out = out;
    this.input = input;
    this.promptEl = prompt;
    this.onSubmit = onSubmit;
    this.sh = sh;
    this.hi = -1;
    this.draft = '';
    this.busy = false;
    input.addEventListener('keydown', (e) => this.key(e));
    out.addEventListener('mousedown', (e) => { if (!window.getSelection().toString()) setTimeout(() => { if (!window.getSelection().toString()) this.focus(); }, 0); });
    this.renderPrompt();
  }

  setShell(sh) { this.sh = sh; this.hi = -1; this.renderPrompt(); }

  promptParts() {
    const cwd = this.sh ? this.sh.cwd : '~';
    const home = this.sh ? this.sh.home : '/home/student';
    const short = cwd === home ? '~' : cwd.startsWith(home + '/') ? '~' + cwd.slice(home.length) : cwd;
    return [{ t: 'student@hanbit', c: 'p-user' }, { t: ':' }, { t: short, c: 'p-path' }, { t: '$ ' }];
  }

  renderPrompt() {
    this.promptEl.textContent = '';
    for (const p of this.promptParts()) {
      const s = document.createElement('span');
      if (p.c) s.className = p.c;
      s.textContent = p.t;
      this.promptEl.appendChild(s);
    }
  }

  line(l) {
    const d = document.createElement('div');
    d.className = 'ln';
    const segs = l.seg || [{ t: l.t ?? '', c: l.c }];
    for (const sg of segs) {
      if (!sg.c && !/\[가려짐[^\]]*\]/.test(sg.t)) { d.appendChild(document.createTextNode(sg.t)); continue; }
      if (!sg.c) { appendRedacted(d, sg.t); continue; }
      const s = document.createElement('span');
      s.className = sg.c.split(' ').map((c) => 't-' + c).join(' ');
      s.textContent = sg.t;
      d.appendChild(s);
    }
    return d;
  }

  print(lines) {
    const frag = document.createDocumentFragment();
    for (const l of [].concat(lines)) frag.appendChild(this.line(l));
    this.out.appendChild(frag);
    while (this.out.childElementCount > MAX_LINES) this.out.firstElementChild.remove();
    this.out.scrollTop = this.out.scrollHeight;
  }

  echo(cmd) {
    this.print({ seg: [...this.promptParts(), { t: cmd }] });
  }

  clear() { this.out.textContent = ''; }

  focus() { this.input.focus({ preventScroll: true }); }

  setInput(text, run = false) {
    this.input.value = text;
    this.focus();
    const n = text.length;
    this.input.setSelectionRange(n, n);
    if (run) this.submit();
  }

  // 버튼·3D 클릭으로 명령을 실행할 때도 입력한 것처럼 보이게
  run(cmd) {
    this.echo(cmd);
    this.onSubmit(cmd);
    this.renderPrompt();
  }

  // 커서 자리에 글자 끼워 넣기 (앞뒤 띄어쓰기 맞춤)
  insert(text) {
    const el = this.input;
    const a = el.selectionStart ?? el.value.length, b = el.selectionEnd ?? a;
    const before = el.value.slice(0, a), after = el.value.slice(b);
    const pre = before && !/\s$/.test(before) ? ' ' : '';
    const post = after && !/^\s/.test(after) ? ' ' : '';
    el.value = before + pre + text + post + after;
    const pos = (before + pre + text + post).length;
    this.focus();
    el.setSelectionRange(pos, pos);
  }

  submit() {
    if (this.busy) return;
    const v = this.input.value;
    this.input.value = '';
    this.hi = -1;
    this.echo(v);
    this.onSubmit(v);
    this.renderPrompt();
  }

  key(e) {
    const hist = this.sh ? this.sh.history : [];
    if (e.key === 'Enter') { e.preventDefault(); this.submit(); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      if (!this.sh) return;
      const r = this.sh.complete(this.input.value);
      this.input.value = r.line;
      if (r.options.length > 1) { this.echo(this.input.value); this.print({ t: r.options.join('   '), c: 'opts' }); }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!hist.length) return;
      if (this.hi === -1) { this.draft = this.input.value; this.hi = hist.length; }
      this.hi = Math.max(0, this.hi - 1);
      this.input.value = hist[this.hi];
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (this.hi === -1) return;
      this.hi++;
      if (this.hi >= hist.length) { this.hi = -1; this.input.value = this.draft; } else this.input.value = hist[this.hi];
      return;
    }
    if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); this.clear(); return; }
    if (e.ctrlKey && (e.key === 'c' || e.key === 'C') && !window.getSelection().toString() && this.input.selectionStart === this.input.selectionEnd) {
      e.preventDefault();
      this.print({ seg: [...this.promptParts(), { t: this.input.value + '^C' }] });
      this.input.value = '';
    }
  }
}

// "[가려짐: …]" 부분을 가림 표시로 감싸서 넣는다 (텍스트 노드만 사용)
export function appendRedacted(parent, text) {
  const re = /\[가려짐[^\]]*\]/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
    const s = document.createElement('span');
    s.className = 'redact';
    s.textContent = m[0];
    s.title = '위험한 입력은 관제실 기록에서 가려서 보여준다';
    parent.appendChild(s);
    last = m.index + m[0].length;
  }
  if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
}
