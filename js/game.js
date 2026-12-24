// 게임 본체: 사건 불러오기, 셸·판정기·화면·3D 방을 잇는다
import { createShell, GAME_HELP, HELP, COSTING } from './shell/commands.js';
import { CaseRunner } from './case-runner.js';
import { save, level, title, toBackup, fromBackup, newState } from './state.js';
import { runPatch } from './sandbox.js';
import { Terminal } from './apps/terminal.js';
import { CodeView } from './apps/codeview.js';
import { Messenger, EvidenceBoard, renderCodex } from './apps/panels.js';
import { h, openModal, closeModal, modalOpen, toast } from './apps/modal.js';

const $ = (s) => document.querySelector(s);

Object.assign(GAME_HELP, {
  open: ['open code 파일 | open evidence | open codex | open map', '관제실 앱을 연다. open code 파일 은 줄 번호가 붙은 코드 화면으로 파일을 연다(행동력 1). evidence 는 증거 보드, codex 는 도감, map 은 사건 지도.', ['open code /srv/hanbitnet/board/render.js', 'open evidence']],
  mark: ['mark [파일] 줄번호 sink|source', '원인이 되는 줄을 표시한다. sink 는 값이 위험하게 쓰이는 곳, source 는 남이 정할 수 있는 값이 들어오는 곳. 파일을 생략하면 지금 코드 화면에 열린 파일. 틀리면 행동력 1.', ['mark 10 sink', 'mark /srv/hanbitnet/admin/settings.js 5 sink']],
  link: ['link 카드 카드', '증거 보드의 단서 카드 두 장을 원인과 결과로 잇는다. 틀리면 행동력 1.', ['link E1 E2']],
  patch: ['patch show | patch apply 번호 | patch test', '패치 후보를 보고(show), 하나를 고르고(apply), 격리된 시험 화면에서 숨겨진 테스트로 확인한다(test). 실패하면 행동력 1.', ['patch show', 'patch apply 2', 'patch test']],
  report: ['report', '사건 보고서를 쓴다. 마지막 목표.', ['report']],
  hint: ['hint', '지금 목표의 힌트를 한 단계 본다. 힌트 토큰 1개를 쓰고, 사건 보상이 줄어든다.', ['hint']],
  status: ['status', '지금 사건, 목표, 행동력, 신뢰도를 보여준다.', ['status']],
  lesson: ['lesson', '이번 사건의 브리핑(오늘 배울 것)을 다시 연다.', ['lesson']],
  clues: ['clues', '지금까지 찾은 단서 카드 목록을 보여준다.', ['clues']],
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Game {
  constructor({ state, chapters, cases, answers, codex, help, room }) {
    this.s = state;
    this.chapters = chapters;
    this.cases = cases;
    this.ans = answers;
    this.codex = codex;
    this.help = help || { glossary: [], tips: {} };
    this.room = room;
    this.codePath = null;
    this.patchSel = null;
    this.patchRes = null;
    this.ui = {};
    this.saveT = 0;

    this.term = new Terminal({ out: $('#tout'), input: $('#tinput'), prompt: $('#tprompt'), onSubmit: (v) => this.submit(v) });
    this.code = new CodeView($('#pane-code'), { onMarkPick: (n, kind) => this.term.setInput(`mark ${n} ${kind}`) });
    this.msgr = new Messenger($('#msgs'), $('#typing'), { speed: this.s.settings.speed ?? 1, onShow: (m) => this.onMsgShown(m) });
    this.board = new EvidenceBoard($('#pane-evidence'), { onLinkPick: (a, b) => { this.term.setInput(`link ${a} ${b}`); toast(`터미널에 link ${a} ${b} 를 채웠어. Enter 로 실행.`); } });

    document.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => this.act(b.dataset.act)));
    document.querySelectorAll('#vtabs button').forEach((b) => b.addEventListener('click', () => this.showPane(b.dataset.pane)));
    $('#vclose').addEventListener('click', () => { $('#viewer').classList.add('hidden'); this.term.focus(); });
    document.addEventListener('keydown', (e) => {
      if (modalOpen()) return;
      const a = document.activeElement;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return;
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) this.term.focus();
    });
    if (room) room.onPick((name) => this.onPick(name));
  }

  // ── 시작과 사건 전환 ──────────────────────────
  start() {
    ['#hud', '#casefile', '#messenger', '#term', '#viewer'].forEach((s) => { $(s).hidden = false; });
    $('#title').classList.add('gone');
    this.applySettings();
    this.starting = true;
    const cur = this.s.cur;
    const curData = cur && this.cases.find((c) => c.id === cur.id);
    if (curData && cur.step < curData.steps.length) this.openCase(curData.id, { resume: true });
    else {
      const next = this.nextCase();
      if (next) this.openCase(next.id);
      else { this.openCase(this.cases[this.cases.length - 1].id, { resume: true }); setTimeout(() => this.openMap(), 400); }
    }
    this.starting = false;
    this.term.focus();
    if (!this.s.seen.__tour) setTimeout(() => this.tour(() => this.maybeLesson()), 700);
    else setTimeout(() => this.maybeLesson(), 500);
  }

  maybeLesson() {
    if (this.data && this.data.lesson && !this.runner.finished && !this.s.seen['lesson:' + this.data.id] && !modalOpen()) this.openLesson();
  }

  // ── 사건 브리핑: 오늘 배울 것 ──────────────────
  openLesson() {
    const L = this.data.lesson;
    if (!L) return;
    this.s.seen['lesson:' + this.data.id] = 1;
    this.saveSoon();
    const body = h('div', { class: 'lesson' },
      L.paras.map((t) => h('p', { text: t })),
      L.figure ? h('pre', { class: 'lfig', text: L.figure.join('\n') }) : null,
      L.code ? h('div', { class: 'lcode' },
        h('div', { class: 'bad' }, h('b', { text: '✗ 위험한 모양' }), h('pre', { text: L.code.bad })),
        h('div', { class: 'good' }, h('b', { text: '✓ 안전한 모양' }), h('pre', { text: L.code.good }))) : null,
      h('div', { class: 'cf-h', text: '이번 사건 순서' }),
      h('ol', { class: 'lflow' }, L.flow.map((f) => h('li', { text: f }))),
      h('p', { class: 'lnote', text: '막히면: 왼쪽 목표 아래 설명 상자를 먼저 읽고 → 그래도 모르겠으면 "힌트 보기". 용어는 위쪽 창의 "용어" 탭에 모아뒀어. 너무 빡빡하면 설정에서 연습 모드(행동력·타이머 없음)를 켜.' }));
    openModal({ k: `CASE ${String(this.data.no).padStart(2, '0')} · 오늘 배울 것`, title: L.title, body, foot: [h('button', { class: 'btn primary', text: '조사 시작', onclick: () => closeModal() })], onClose: () => this.term.focus() });
  }

  // ── 첫 화면 안내 ──────────────────────────────
  tour(done) {
    const steps = [
      ['#casefile', '사건 파일', '지금 할 일(목표)이 여기 있어. ▶ 표시가 지금 목표고, 그 아래 설명 상자에 명령 모양과 이유를 적어놨어. 행동력 칸은 조사 명령을 쓸 때마다 하나씩 줄어.'],
      ['#term', '터미널', '여기에 명령을 치고 Enter. Tab 은 자동완성, ↑ 는 이전 명령. 모르는 건 help, 명령 하나의 사용법은 help 명령이름.'],
      ['#messenger', '관제실 메신저', '부장 서하은이 길을 알려주고, 가끔 NULL 이 끼어들어. 목표를 끝낼 때마다 다음 할 일을 말해줘.'],
      ['#hud', '상단 표시줄', '신뢰도·경험치·힌트 토큰. 오른쪽 버튼으로 사건 지도, 도감, 설정. 설정에서 연습 모드를 켜면 행동력·확산 타이머 걱정 없이 연습할 수 있어.'],
    ];
    let i = 0;
    const veil = h('div', { class: 'tour-veil' });
    const card = h('div', { class: 'tour-card' });
    document.body.append(veil, card);
    const show = () => {
      document.querySelectorAll('.tour-spot').forEach((e) => e.classList.remove('tour-spot'));
      if (i >= steps.length) { veil.remove(); card.remove(); this.s.seen.__tour = 1; this.saveSoon(); this.term.focus(); done && done(); return; }
      const [sel, t, txt] = steps[i];
      const el = $(sel);
      el.classList.add('tour-spot');
      card.textContent = '';
      card.append(h('div', { class: 'k', text: `안내 ${i + 1}/${steps.length}` }), h('h3', { text: t }), h('p', { text: txt }),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost small', text: '건너뛰기', onclick: () => { i = steps.length; show(); } }), h('button', { class: 'btn primary small', text: i === steps.length - 1 ? '시작하기' : '다음', onclick: () => { i++; show(); } })));
      const r = el.getBoundingClientRect(), cw = 340;
      let x = r.right + 14, y = r.top + 20;
      if (x + cw > innerWidth - 10) x = r.left - cw - 14;
      if (x < 10) { x = Math.max(10, r.left + r.width / 2 - cw / 2); y = r.bottom + 14; }
      if (sel === '#term') { x = r.left + 30; y = r.top - 190; }
      card.style.left = x + 'px'; card.style.top = Math.max(10, Math.min(innerHeight - 220, y)) + 'px';
    };
    show();
  }

  // ── 장(chapter) ──────────────────────────────
  chapterOf(id) { return this.chapters.find((ch) => ch.list.some((c) => c.id === id)); }
  casesDone(ch) { return ch.list.filter((c) => this.s.done[c.id]).length; }
  allDone(ch) { return this.casesDone(ch) === ch.list.length; }
  pieces(ch) { return ch.list.filter((c) => this.s.done[c.id]).map((c) => c.cipher); }
  solved(ch) { return ch.id === 's1' ? !!this.s.cipherSolved : !!(this.s.solved || {})[ch.id]; }
  setSolved(ch) { if (ch.id === 's1') this.s.cipherSolved = true; else (this.s.solved || (this.s.solved = {}))[ch.id] = true; }
  gateOpen(id) { return !id || !!(this.s.gate[id] || {}).open; }
  nextCase() { return this.cases.find((c, i) => !this.s.done[c.id] && this.unlocked(i)) || null; }
  // 앞 사건을 풀면 열린다. 새 장은 앞 장 관문까지 통과해야 하고, 미리보기 사건만 예외
  unlocked(i) {
    if (i === 0) return true;
    const c = this.cases[i], ch = this.chapterOf(c.id), k = ch.list.indexOf(c);
    return !!this.s.done[this.cases[i - 1].id] && (k < (ch.preview || 0) || this.gateOpen(ch.needGate));
  }

  openCase(id, { resume = false } = {}) {
    const data = this.cases.find((c) => c.id === id);
    if (!resume && this.s.cur && this.s.cur.id === id) this.s.cur = null;
    if (!resume) this.s.cur = null;
    this.data = data;
    this.runner = new CaseRunner(data, this.ans[data.id], this.s, (t, p) => this.onEvent(t, p));
    this.sh = createShell(this.runner.vfs, { extra: this.commands(), pipes: !!data.pipes, dbs: data.dbs, onWrite: (p, c) => { this.runner.saveFile(p, c); this.saveSoon(); } });
    this.term.setShell(this.sh);
    this.term.clear();
    this.codePath = null;
    this.code.empty();
    this.patchSel = null;
    this.patchRes = null;
    this.pendingResult = null;
    $('#viewer').classList.add('hidden');
    this.term.print([
      { t: '한빛넷 관제 단말 · 블루랜턴', c: 'banner' },
      { t: '────────────────────────────────────────', c: 'dim' },
      { seg: [{ t: `CASE ${String(data.no).padStart(2, '0')}  `, c: 'dim' }, { t: data.title, c: 'hl' }, { t: `  — ${data.subtitle}`, c: 'dim' }] },
      { t: 'help 명령 목록 · help 명령 사용법 · Tab 자동완성 · ↑ 이전 명령 · Ctrl+L 화면 지우기', c: 'dim' },
      { t: '' },
    ]);
    this.msgr.clear();
    const log = this.s.log;
    if (resume && log && log.id === data.id && this.runner.cur.briefed) {
      for (const m of log.items) this.msgr.add(m);
    } else {
      this.s.log = { id: data.id, items: [] };
      this.runner.brief();
    }
    if (this.runner.finished) this.term.print({ t: '이 사건은 해결됐어. 사건 지도에서 다음 사건을 고르거나, 다시 해볼 수 있어.', c: 'gloss' });
    this.renderAll();
    this.room.setTime(data.time);
    { const ch = this.chapterOf(this.data.id); this.room.setProgress(this.casesDone(ch), ch.list.length); }
    this.room.setPins(this.runner.cur.clues.length, this.runner.cur.links.length);
    this.syncScreens();
    this.saveSoon();
    if (!this.starting) setTimeout(() => this.maybeLesson(), 400);
  }

  // ── 명령 입력 ────────────────────────────────
  submit(line) {
    const r = this.sh.run(line);
    if (r.clear) this.term.clear();
    if (r.lines.length) this.term.print(r.lines);
    const rec = r.record;
    // 처음 쓴 명령 설명과 결과 읽는 법 (파이프면 칸마다 설명하고, 읽는 법은 마지막 칸 것만)
    const stages = rec && rec.ok ? rec.stages || [rec] : [];
    for (const st of stages) {
      if (!HELP[st.name] || this.s.seen[st.name] || ['help', 'clear', 'history'].includes(st.name)) continue;
      this.s.seen[st.name] = 1;
      this.term.print({ t: `↳ 처음 쓴 명령 ${st.name}: ${HELP[st.name][1].split('. ')[0].replace(/\.$/, '')}.`, c: 'gloss' });
    }
    const lastSt = stages[stages.length - 1];
    if (lastSt && HELP[lastSt.name] && !rec.redirect) {
      const n = lastSt.name, f = lastSt.flags || [];
      const key = n === 'ls' && f.includes('l') ? 'ls-l' : n === 'grep' && f.includes('c') ? 'grep-c' : n === 'grep' && (f.includes('n') || f.includes('r')) ? 'grep-n' : n === 'sort' && f.includes('n') ? 'sort-n' : n;
      const tip = n === 'sqlite3' && String(rec.sql || '').startsWith('.') ? null : this.help.tips[key];
      if (tip && (this.s.seen['tip:' + key] || 0) < 2) { this.s.seen['tip:' + key] = (this.s.seen['tip:' + key] || 0) + 1; this.term.print({ t: tip, c: 'tip' }); }
    }
    if (rec) this.runner.onCommand(rec);
    if (r.cost && !this.runner.finished) {
      this.runner.spend(r.cost);
      this.term.print({ t: `(행동력 −${r.cost})`, c: 'cost' });
    }
    this.room.typePulse();
    this.syncScreens();
    this.renderHUD();
    this.saveSoon();
  }

  commands() {
    const err = (t) => ({ t, c: 'err' });
    const gl = (t) => ({ t: '↳ ' + t, c: 'gloss' });
    return {
      open: (a, sh) => {
        const [what, target] = a.pos;
        if (!what) return { lines: [err('open: 무엇을 열지 써줘'), gl('예) open code /srv/hanbitnet/board/render.js · open evidence · open codex · open map')], ok: false };
        if (what === 'evidence' || what === 'board') { this.showPane('evidence'); return { lines: [{ t: '증거 보드를 열었어.', c: 'dim' }], ok: true, cost: 0 }; }
        if (what === 'codex') { this.showPane('codex'); return { lines: [{ t: '도감을 열었어.', c: 'dim' }], ok: true, cost: 0 }; }
        if (what === 'map') { setTimeout(() => this.openMap(), 0); return { lines: [{ t: '사건 지도를 열었어.', c: 'dim' }], ok: true, cost: 0 }; }
        const file = what === 'code' ? target : what;
        if (!file) return { lines: [err('open code: 열 파일 경로를 써줘'), gl('예) open code /srv/hanbitnet/board/render.js')], ok: false };
        const abs = this.runner.vfs.resolve(file, sh.cwd, sh.home);
        const n = this.runner.vfs.get(abs);
        if (!n) {
          const hits = sh.locate ? sh.locate(file) : [];
          return { lines: [err(`open: ${file}: No such file or directory`), hits.length ? gl(`'${file}' 는 지금 위치에 없어. 실제 위치: ${hits.join(' , ')}  →  예) open code ${hits[0]}`) : gl('그런 파일이 없어. ls 나 find 로 경로를 확인해.')], ok: false };
        }
        if (n.type === 'd') return { lines: [err(`open: ${file}: Is a directory`), gl('폴더는 열 수 없어. 안의 파일 경로를 써줘.')], ok: false };
        this.codePath = abs;
        this.code.show(abs, n.content, this.runner.cur.marks);
        this.showPane('code');
        this.room.focus('desk');
        return { lines: [{ t: `코드 화면에 ${abs} 를 열었어.`, c: 'dim' }], ok: true, paths: [abs], cost: 1 };
      },
      mark: (a, sh) => {
        let file = this.codePath, ln, kind;
        if (a.pos.length >= 3) { file = this.runner.vfs.resolve(a.pos[0], sh.cwd, sh.home); ln = a.pos[1]; kind = a.pos[2]; }
        else { ln = a.pos[0]; kind = a.pos[1]; }
        if (!ln || !kind) return { lines: [err('mark: 줄 번호와 종류를 써줘'), gl('예) mark 10 sink  ·  다른 파일이면 mark 경로 줄번호 sink')], ok: false };
        kind = String(kind).toLowerCase();
        if (kind !== 'sink' && kind !== 'source') return { lines: [err(`mark: 종류는 sink 또는 source: '${kind}'`)], ok: false };
        if (!file) return { lines: [err('mark: 열린 코드가 없어'), gl('먼저 open code 파일 로 열거나, mark 경로 줄번호 종류 로 파일까지 써줘.')], ok: false };
        const node = this.runner.vfs.get(file);
        if (!node || node.type !== 'f') return { lines: [err(`mark: ${file}: No such file`)], ok: false };
        const num = parseInt(ln, 10);
        const total = node.content.replace(/\n$/, '').split('\n').length;
        if (!(num >= 1 && num <= total)) return { lines: [err(`mark: 줄 번호는 1~${total} 사이여야 해`)], ok: false };
        const r = this.runner.onMark(file, num, kind);
        if (this.codePath === file) this.code.setMarks(this.runner.cur.marks);
        else if (r.ok) { this.codePath = file; this.code.show(file, node.content, this.runner.cur.marks); this.showPane('code'); }
        return { lines: [{ t: r.msg, c: r.ok ? 'ok' : 'err' }], ok: true, cost: 0 };
      },
      link: (a) => {
        if (a.pos.length < 2) return { lines: [err('link: 카드 두 장의 번호를 써줘'), gl('예) link E1 E2  ·  번호는 open evidence 나 clues 로 확인')], ok: false };
        const [x, y] = a.pos.map((s) => s.toUpperCase());
        const r = this.runner.onLink(x, y);
        this.renderBoard();
        return { lines: [{ t: r.msg, c: r.ok ? 'ok' : 'err' }], ok: true, cost: 0 };
      },
      patch: (a) => this.patchCmd(a),
      report: () => {
        if (this.runner.finished) return { lines: [{ t: '이 사건 보고서는 이미 냈어.', c: 'dim' }], ok: true, cost: 0 };
        const st = this.runner.eligible().map((i) => this.data.steps[i]).find((s) => s.kind === 'report');
        if (!st) return { lines: [err('report: 아직 보고서를 쓸 단계가 아니야'), gl('사건 파일의 지금 목표를 먼저 끝내.')], ok: false };
        setTimeout(() => this.openReport(), 0);
        return { lines: [{ t: '보고서 양식을 열었어.', c: 'dim' }], ok: true, cost: 0 };
      },
      hint: () => {
        const r = this.runner.hint();
        if (!r.ok) return { lines: [{ t: r.msg, c: 'err' }], ok: false };
        this.renderAll();
        return { lines: [{ t: `힌트 ${r.level}/${r.total} 을 메신저로 받았어. (힌트 토큰 −1)`, c: 'dim' }], ok: true, cost: 0 };
      },
      status: () => {
        const c = this.runner.cur, d = this.data, st = this.runner.currentStep;
        const lines = [
          { t: `사건    CASE ${String(d.no).padStart(2, '0')} ${d.title}` },
          { t: `목표    ${st ? st.text : '해결 완료'}` },
          { t: `행동력  ${c.ap}/${d.ap}` + (d.timer ? `   확산 ${c.timer}/${d.timer}${c.timerStopped ? ' (멈춤)' : ''}` : '') },
          { t: `신뢰도  ${this.s.trust}   힌트 ${this.s.hints}   Lv ${level(this.s.xp)} ${title(this.s.xp)}` },
        ];
        return { lines, ok: true, cost: 0 };
      },
      lesson: () => { setTimeout(() => this.openLesson(), 0); return { lines: [{ t: '이번 사건 브리핑을 열었어.', c: 'dim' }], ok: true, cost: 0 }; },
      clues: () => {
        const list = this.runner.cur.clues;
        if (!list.length) return { lines: [{ t: '아직 찾은 단서가 없어.', c: 'dim' }], ok: true, cost: 0 };
        return { lines: list.map((id) => ({ seg: [{ t: id.padEnd(4), c: 'hl' }, { t: this.data.clues[id].title }] })), ok: true, cost: 0 };
      },
    };
  }

  // ── 패치 ─────────────────────────────────────
  patchCmd(a) {
    const err = (t) => ({ t, c: 'err' });
    const p = this.runner.currentPatch();
    if (!p) return { lines: [err('patch: 지금은 고칠 단계가 아니야'), { t: '↳ 원인(sink)을 먼저 찾아 표시해야 패치할 수 있어.', c: 'gloss' }], ok: false };
    const sub = a.pos[0] || 'show';
    if (sub === 'show') {
      setTimeout(() => this.openPatch(), 0);
      return { lines: [{ t: `패치 대상: ${p.def.title}`, c: 'hl' }, ...p.def.options.map((o, i) => ({ seg: [{ t: `  ${i + 1}) `, c: 'gnum' }, { t: o.label }] })), { t: '↳ patch apply 번호 로 고르고, patch test 로 시험해.', c: 'gloss' }], ok: true, cost: 0 };
    }
    if (sub === 'apply') {
      const n = parseInt(a.pos[1], 10);
      if (!(n >= 1 && n <= p.def.options.length)) return { lines: [err(`patch apply: 1~${p.def.options.length} 중에서 골라줘`)], ok: false };
      this.patchSel = n - 1;
      this.patchRes = null;
      this.updatePatchUI();
      return { lines: [{ t: `패치 ${n} 적용 준비: ${p.def.options[n - 1].label}`, c: 'ok' }, { t: '↳ 이제 patch test 로 시험해.', c: 'gloss' }], ok: true, cost: 0 };
    }
    if (sub === 'test') {
      if (this.patchSel == null) return { lines: [err('patch test: 적용할 패치를 먼저 골라'), { t: '↳ patch apply 번호', c: 'gloss' }], ok: false };
      if (this.testing) return { lines: [{ t: '테스트가 이미 돌고 있어.', c: 'dim' }], ok: true, cost: 0 };
      this.runPatchTest(p, this.patchSel);
      return { lines: [{ t: `격리된 시험 화면에서 패치 ${this.patchSel + 1} 테스트 중… (테스트 입력은 공개하지 않음)`, c: 'dim' }], ok: true, cost: 0 };
    }
    return { lines: [err(`patch: 모르는 하위 명령 '${sub}'`), { t: '↳ patch show | patch apply 번호 | patch test', c: 'gloss' }], ok: false };
  }

  async runPatchTest(p, sel) {
    this.testing = true;
    this.term.busy = false;
    this.patchRes = 'run';
    this.updatePatchUI();
    let results;
    try { results = await runPatch(p.def.harness, p.def.options[sel].code, p.tests); }
    catch (e) { results = p.tests.map(() => ({ ok: false })); }
    this.testing = false;
    this.patchRes = results;
    const names = p.def.tests;
    this.term.print(results.map((r, i) => ({ seg: [{ t: r.ok ? '  PASS  ' : '  FAIL  ', c: r.ok ? 'ok' : 'err' }, { t: names[i] || `테스트 ${i + 1}` }] })));
    const ok = results.every((r) => r.ok);
    this.term.print(ok ? { t: '모든 테스트 통과. 패치를 서버에 반영했어.', c: 'ok' } : { t: '실패한 테스트가 있어. 다른 패치를 골라봐. (행동력 −1)', c: 'err' });
    const why = ((this.ans[this.data.id].patches[p.id] || {}).why || [])[sel];
    if (why) this.term.print({ t: '↳ 해설: ' + why, c: 'gloss' });
    this.patchWhy = why ? { sel, ok, text: why } : null;
    this.runner.onPatchResult(sel, results);
    this.updatePatchUI();
    if (ok) { this.patchSel = null; setTimeout(() => { if (this.ui.patch) closeModal(); }, 4500); }
    this.renderAll();
    this.saveSoon();
  }

  openPatch() {
    const p = this.runner.currentPatch();
    if (!p) return;
    const opts = h('div', { class: 'opts' }, p.def.options.map((o, i) => h('div', { class: 'opt', 'data-i': i },
      h('div', { class: 'oh', onclick: () => this.term.run(`patch apply ${i + 1}`) }, h('span', { class: 'no', text: `${i + 1})` }), h('span', { class: 'lb', text: o.label }), h('span', { class: 'kbd', text: `patch apply ${i + 1}` })),
      h('pre', { text: o.code.replace(/\n$/, '') }))));
    const tests = h('ul', { class: 'tests' }, p.def.tests.map((t) => h('li', {}, h('span', { class: 'st', text: '대기' }), h('span', { text: t }))));
    const body = h('div', {},
      h('p', { style: 'margin-top:0;color:var(--dim)', text: '패치 후보 하나를 골라 격리된 시험 화면(sandbox)에서 확인해. 시험에 쓰는 위험한 입력은 화면에 보여주지 않고 결과만 알려줘. 공격 예시가 퍼지지 않게 하려는 거야.' }),
      opts, h('div', { class: 'cf-h', text: '테스트' }), tests,
      h('div', { class: 'pwhy' }),
      h('div', { class: 'sandbox-note', text: '시험 화면은 이 페이지와 분리된 iframe 안에서 돌아가고, 저장소·쿠키·실제 서버에 닿지 않는다.' }));
    this.patchWhy = null;
    const testBtn = h('button', { class: 'btn primary', text: '테스트 실행 (patch test)', onclick: () => this.term.run('patch test') });
    const m = openModal({ k: `PATCH · ${p.id}`, title: p.def.title, body, foot: [h('span', { class: 'note', text: '명령으로도 돼: patch apply 번호 → patch test' }), h('button', { class: 'btn ghost', text: '닫기', onclick: () => closeModal() }), testBtn], onClose: () => { this.ui.patch = null; this.term.focus(); }, dock: true });
    this.ui.patch = { m, opts, tests, testBtn };
    this.updatePatchUI();
    this.term.focus();
  }

  updatePatchUI() {
    const u = this.ui.patch;
    if (!u) return;
    u.opts.querySelectorAll('.opt').forEach((el, i) => el.classList.toggle('on', i === this.patchSel));
    u.testBtn.disabled = this.patchSel == null || this.testing;
    const pw = u.m.el.querySelector('.pwhy');
    if (pw) {
      pw.textContent = '';
      pw.className = 'pwhy';
      if (this.patchWhy) { pw.classList.add('on', this.patchWhy.ok ? 'ok' : 'bad'); pw.append(h('b', { text: `패치 ${this.patchWhy.sel + 1} 해설 — ${this.patchWhy.ok ? '통과한 이유' : '실패한 이유'}` }), h('div', { text: this.patchWhy.text })); pw.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    }
    u.tests.querySelectorAll('li').forEach((li, i) => {
      const st = li.querySelector('.st');
      li.className = '';
      if (this.patchRes === 'run') { li.className = 'run'; st.textContent = '실행 중'; }
      else if (Array.isArray(this.patchRes)) { const ok = this.patchRes[i] && this.patchRes[i].ok; li.className = ok ? 'ok' : 'bad'; st.textContent = ok ? 'PASS' : 'FAIL'; }
      else st.textContent = '대기';
    });
  }

  // ── 보고서 · 결과 ─────────────────────────────
  openReport() {
    const qs = this.data.report;
    const picks = new Array(qs.length).fill(null);
    const submit = h('button', { class: 'btn primary', text: '보고서 제출', disabled: true });
    const body = h('div', {}, qs.map((q, qi) => h('div', { class: 'q' },
      h('div', { class: 'qt', text: `${qi + 1}. ${q.q}` }),
      q.o.map((o, oi) => h('label', {}, h('input', { type: 'radio', name: 'q' + qi, onchange: () => { picks[qi] = oi; submit.disabled = picks.includes(null); } }), h('span', { text: o }))))));
    const m = openModal({ k: `REPORT · CASE ${String(this.data.no).padStart(2, '0')}`, title: '사건 보고서', body, foot: [h('span', { class: 'note', text: '다 맞히면 보너스 경험치 +30' }), submit], onClose: () => { this.ui.report = null; if (this.pendingResult) this.openResult(this.pendingResult); } });
    this.ui.report = m;
    submit.addEventListener('click', () => {
      const res = this.runner.onReport(picks);
      if (!res) return;
      body.querySelectorAll('.q').forEach((qel, qi) => {
        qel.querySelectorAll('label').forEach((lb, oi) => {
          lb.querySelector('input').disabled = true;
          if (oi === res.answers[qi]) lb.classList.add('right');
          else if (oi === picks[qi]) lb.classList.add('wrong');
        });
      });
      submit.replaceWith(h('button', { class: 'btn primary', text: '결과 보기', onclick: () => closeModal() }));
    });
  }

  openResult(sum) {
    this.pendingResult = null;
    const cards = sum.codex.map((id) => this.codex.find((c) => c.id === id)).filter(Boolean);
    const ch = this.chapterOf(this.data.id);
    const allDone = this.allDone(ch);
    const next = this.nextCase();
    const body = h('div', {},
      sum.replay ? h('p', { style: 'color:var(--dim);margin-top:0', text: '다시 해본 사건이라 보상은 없어. 실력 점검용!' }) : null,
      h('div', { class: 'result-grid' },
        h('div', { class: 'rbox' }, h('div', { class: 'v', text: '+' + sum.gain }), h('div', { class: 'l', text: '경험치' })),
        h('div', { class: 'rbox' }, h('div', { class: 'v', text: sum.ap }), h('div', { class: 'l', text: '남은 행동력 (×5)' })),
        h('div', { class: 'rbox' }, h('div', { class: 'v', text: `${sum.report}/${sum.reportTotal}` }), h('div', { class: 'l', text: '보고서' })),
        h('div', { class: 'rbox' }, h('div', { class: 'v', text: sum.noHint ? '0' : '사용' }), h('div', { class: 'l', text: '힌트' }))),
      sum.levelUp ? h('p', { style: 'color:var(--amber);font-weight:700', text: `레벨 업! 이제 Lv ${level(this.s.xp)} · ${title(this.s.xp)}` }) : null,
      cards.length ? h('div', {}, h('div', { class: 'cf-h', text: '새로 열린 도감' }), h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px' }, cards.map((c) => h('span', { class: 'tag', text: c.title })))) : null,
      sum.cipher ? h('div', { style: 'margin-top:16px' }, h('div', { class: 'cf-h', text: 'NULL 이 남긴 암호 조각' }), h('span', { class: 'piece', text: sum.cipher }), h('span', { style: 'margin-left:10px;color:var(--dim);font-size:12.5px', text: `${this.pieces(ch).length}/${ch.cipher.parts} 모음` })) : null,
    );
    const foot = [h('button', { class: 'btn ghost', text: '도감 보기', onclick: () => { closeModal(); this.showPane('codex'); } })];
    if (allDone && !this.solved(ch)) foot.push(h('button', { class: 'btn primary', text: 'NULL 의 암호 풀기', onclick: () => this.openCipher(ch) }));
    else if (next) foot.push(h('button', { class: 'btn primary', text: `다음 사건: ${next.title}`, onclick: () => { closeModal(); this.openCase(next.id); } }));
    else foot.push(h('button', { class: 'btn primary', text: '사건 지도', onclick: () => this.openMap() }));
    openModal({ k: 'CASE CLOSED', title: `${this.data.title} — 해결`, body, foot, onClose: () => this.term.focus() });
    this.room.celebrate();
    this.sfx('ok');
  }

  // ── 지도 · 암호 · 관문 ────────────────────────
  openMap() {
    const curId = this.data && this.data.id;
    const node = (c) => {
      const i = this.cases.indexOf(c), ch = this.chapterOf(c.id), k = ch.list.indexOf(c);
      const done = !!this.s.done[c.id], open = done || this.unlocked(i), now = c.id === curId && !this.runner.finished;
      const why = i && !this.s.done[this.cases[i - 1].id] ? '앞 사건을 해결하면 열린다' : '앞 장 관문을 통과하면 열린다';
      const preview = k < (ch.preview || 0) && !this.gateOpen(ch.needGate);
      return h('div', { class: 'node' + (done ? ' done' : '') + (open ? '' : ' lock') + (now ? ' now' : '') },
        h('div', { class: 'n', text: `CASE ${String(c.no).padStart(2, '0')}` + (preview ? ' · 미리보기' : '') }),
        h('h4', { text: open ? c.title : '???' }),
        h('div', { class: 's', text: open ? `${c.subtitle} · ${c.time === 'night' ? '밤' : '낮'}` : why }),
        open ? h('button', { class: 'btn small', text: now ? '진행 중' : done ? '다시 하기' : '시작', disabled: now, onclick: () => { closeModal(); this.openCase(c.id); } }) : null);
    };
    const section = (ch) => {
      const all = this.allDone(ch), sol = this.solved(ch), g = this.s.gate[ch.id] || {};
      return h('section', { class: 'chap' },
        h('h3', { class: 'chap-h' }, ch.title, h('span', { text: `${this.casesDone(ch)}/${ch.list.length}` })),
        h('div', { class: 'map' }, ch.list.map(node)),
        h('div', { class: 'gate-row' },
          h('div', { class: 'g' }, h('b', { text: `${ch.chapter} 관문 · 실전 과제` }), h('span', { text: !all ? '사건 5개를 모두 해결하면 열린다' : !sol ? '먼저 NULL 의 암호를 풀어야 해' : g.open ? `통과 · ${g.date}` : '게임 밖 실습장 과제 + 블로그 풀이 1편' })),
          all && !sol ? h('button', { class: 'btn primary', text: '암호 풀기', onclick: () => this.openCipher(ch) }) : null,
          all && sol ? h('button', { class: 'btn primary', text: g.open ? '관문 기록 보기' : '실전 과제 열기', onclick: () => this.openGate(ch) }) : null));
    };
    openModal({ k: '한빛넷 관제 지도', title: '사건 지도', body: h('div', {}, this.chapters.map(section)), foot: [h('button', { class: 'btn', text: '닫기', onclick: () => closeModal() })], onClose: () => this.term.focus() });
  }

  openCipher(ch) {
    const K = ch.cipher, isB64 = K.kind === 'base64';
    const parts = this.pieces(ch), enc = parts.join(isB64 ? '' : ' ');
    const shiftText = (s, k) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 65 - k + 26 * 3) % 26) + 65));
    const truth = isB64 ? atob(enc) : shiftText(enc, K.shift);
    const ans = h('input', { placeholder: '풀어낸 문장을 그대로 써줘 (영어 대문자)', autocomplete: 'off' });
    const msg = h('div', { class: 'err-line' });
    let puzzle;
    if (isB64) {
      puzzle = [
        h('p', { style: 'margin-top:0', text: '이번 조각은 대문자, 소문자, 숫자가 섞여 있어. 밀어서 푸는 암호가 아니라 base64 라는 인코딩의 모양이야. 조각을 순서대로 띄어쓰기 없이 이어서, 아래 터미널에서 되돌려봐.' }),
        h('div', { class: 'cipher-line enc', style: 'letter-spacing:.04em', text: parts.join(' ') }),
        h('p', {}, '명령 모양: ', h('code', { class: 'c', text: 'echo 이어붙인글자 | base64 -d' })),
        h('p', { style: 'color:var(--faint);font-size:12.5px', text: '열쇠 없이 누구나 되돌릴 수 있으니 base64 는 암호가 아니야. 비밀번호를 base64 로 바꿔 저장하는 건 숨긴 게 아니라 글씨체만 바꾼 것과 같아.' })];
    } else {
      const dec = h('div', { class: 'cipher-line dec', text: enc });
      const val = h('b', { text: '0' });
      const range = h('input', { type: 'range', min: 0, max: 25, value: 0, oninput: () => { dec.textContent = shiftText(enc, +range.value); val.textContent = range.value; } });
      puzzle = [
        h('p', { style: 'margin-top:0', text: '사건마다 NULL 이 남긴 알파벳 조각이야. 알파벳을 일정한 칸 수만큼 밀어서 만든 암호(카이사르 암호)로 보인다. 몇 칸을 되돌려야 뜻이 통할까?' }),
        h('div', { class: 'cipher-line enc', text: enc }),
        h('div', { class: 'field' }, h('label', {}, '되돌릴 칸 수: ', val), range), dec,
        h('p', { style: 'color:var(--faint);font-size:12.5px', text: '카이사르 암호는 경우의 수가 25개뿐이라 전부 시도해보면 바로 풀린다(무차별 대입). 그래서 진짜 비밀을 지키는 데는 쓰지 않는다.' })];
    }
    const body = h('div', {}, puzzle, h('div', { class: 'field' }, h('label', { text: '해독한 문장' }), ans), msg);
    const check = () => {
      const norm = (s) => s.toUpperCase().replace(/[^A-Z]/g, '');
      if (norm(ans.value) === norm(truth)) {
        this.setSolved(ch);
        this.saveSoon();
        this.msgr.push({ from: 'NULL', text: truth + '. ' + (K.nullMsg || '데이터베이스에서 기다릴게.') });
        this.msgr.push({ from: '강도윤 선생님', text: K.reveal });
        openModal({ k: 'DECODED', title: truth, body: h('div', {}, h('p', { text: K.reveal }), h('p', { style: 'color:var(--dim)', text: K.next || '2장이 모두 열리려면 게임 밖 실습장에서 1장 실력을 증명해야 해. (2장 첫 사건은 미리보기로 바로 할 수 있어)' })), foot: [h('button', { class: 'btn primary', text: '실전 과제 보기', onclick: () => this.openGate(ch) })] });
      } else { msg.textContent = isB64 ? '아직 아니야. 터미널에 나온 문장을 그대로 옮겼는지 봐.' : '아직 뜻이 통하지 않아. 칸 수를 바꿔 봐.'; this.sfx('bad'); }
    };
    ans.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
    openModal({ k: 'CIPHER · 5/5', title: 'NULL 의 암호', body, foot: [h('button', { class: 'btn ghost', text: '나중에', onclick: () => closeModal() }), h('button', { class: 'btn primary', text: '확인', onclick: check })], narrow: !isB64, dock: isB64, onClose: () => this.term.focus() });
    if (isB64) { if (!this.sh.pipes) this.openCaseShellForCipher(); this.term.focus(); } else setTimeout(() => ans.focus(), 50);
  }

  // 암호 풀기에는 파이프가 필요하다. 1장 사건을 보고 있었다면 셸의 파이프만 켜준다
  openCaseShellForCipher() { this.sh.pipes = true; }

  openGate(ch) {
    const G = ch.gate;
    const g = this.s.gate[ch.id] || (this.s.gate[ch.id] = { checks: {}, blog: '', open: false });
    const msg = h('div', { class: 'err-line' });
    const url = h('input', { value: g.blog || '', placeholder: 'https://… 내 블로그 풀이 글 주소' });
    const submit = h('button', { class: 'btn primary', text: g.open ? '통과함' : '관문 통과 신청' });
    const valid = (u) => { try { const p = new URL(u).protocol; return p === 'https:' || p === 'http:'; } catch (e) { return false; } };
    const refresh = () => { submit.disabled = !!g.open || !(G.tasks.every((t) => g.checks[t.id]) && valid(url.value.trim())); };
    const checks = h('div', { class: 'checks' }, G.tasks.map((t) => h('label', {},
      h('input', { type: 'checkbox', checked: !!g.checks[t.id], disabled: !!g.open, onchange: (e) => { g.checks[t.id] = e.target.checked; this.saveSoon(); refresh(); } }),
      h('span', {}, t.label, ' ', h('a', { href: t.url, target: '_blank', rel: 'noopener', text: '↗ 열기' })))));
    url.addEventListener('input', () => { g.blog = url.value.trim(); this.saveSoon(); refresh(); msg.textContent = url.value && !valid(url.value.trim()) ? 'http 나 https 로 시작하는 주소여야 해. (3번 사건에서 배운 그 검사!)' : ''; });
    const body = h('div', {},
      h('p', { style: 'margin-top:0', text: G.lead }),
      checks,
      h('div', { class: 'field' }, h('label', { text: G.blog }), url), msg,
      h('p', { style: 'color:var(--faint);font-size:12.5px;line-height:1.7', text: '스스로 체크하는 방식이야. 아무도 검사하지 않지만, 체크만 하고 넘어가면 다음 장부터는 진짜로 막힌다. 실습장마다 풀이 공개 규칙이 다르니(정답·플래그 공개 금지 등) 확인하고 써. 실습은 허락된 곳에서만.' }),
      g.open ? h('p', { style: 'color:var(--ok);font-weight:700', text: `통과 · ${g.date}` }) : null);
    submit.addEventListener('click', () => {
      g.open = true;
      g.date = new Date().toISOString().slice(0, 10);
      this.saveSoon();
      const next = this.nextCase();
      this.msgr.push({ from: '서하은', text: `${ch.chapter} 졸업 축하해! 블로그 글 링크는 동아리방 게시판에 걸어둘게.` });
      openModal({ k: 'GATE PASSED', title: `${ch.chapter} 통과`, body: h('div', {}, h('p', { text: G.done || '1장을 끝냈어. 2장 · 급식 게시판의 비밀이 모두 열렸다.' })), foot: [h('button', { class: 'btn primary', text: next ? `다음 사건: ${next.title}` : '확인', onclick: () => { closeModal(); if (next) this.openCase(next.id); } })], narrow: true });
    });
    refresh();
    openModal({ k: `GATE · ${ch.chapter}`, title: G.title, body, foot: [h('button', { class: 'btn ghost', text: '닫기', onclick: () => closeModal() }), submit], onClose: () => this.term.focus() });
  }

  // ── 설정 ─────────────────────────────────────
  openSettings() {
    const st = this.s.settings;
    const seg = (items, cur, on) => { const box = h('div', { class: 'seg' }); items.forEach(([v, l]) => box.appendChild(h('button', { class: v === cur ? 'on' : '', text: l, onclick: (e) => { box.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); on(v); } }))); return box; };
    const code = h('textarea', { readonly: true }); code.value = toBackup(this.s);
    const imp = h('textarea', { placeholder: 'DS1. 로 시작하는 백업 코드를 붙여넣기' });
    const msg = h('div', { class: 'err-line' });
    let resetArmed = false;
    const resetBtn = h('button', { class: 'btn small', text: '저장 초기화' });
    resetBtn.addEventListener('click', () => {
      if (!resetArmed) { resetArmed = true; resetBtn.textContent = '한 번 더 누르면 모두 지워져'; return; }
      Object.assign(this.s, newState(), { name: this.s.name });
      save(this.s); location.reload();
    });
    const body = h('div', {},
      h('div', { class: 'set-row' }, h('span', { text: '그래픽 품질' }), seg([[null, '자동'], ['high', '높음'], ['mid', '보통'], ['low', '낮음']], st.quality, (v) => { st.quality = v; this.room.setQuality(v); this.saveSoon(); })),
      h('div', { class: 'set-row' }, h('span', { text: '화면 주사선(CRT) 효과' }), seg([[true, '켜기'], [false, '끄기']], st.crt, (v) => { st.crt = v; this.applySettings(); this.saveSoon(); })),
      h('div', { class: 'set-row' }, h('span', { text: '메시지 속도' }), seg([[0.6, '느리게'], [1, '보통'], [0, '바로']], st.speed ?? 1, (v) => { st.speed = v; this.msgr.speed = v; this.saveSoon(); })),
      h('div', { class: 'set-row' }, h('span', {}, '연습 모드', h('small', { style: 'display:block;color:var(--dim);font-size:12px', text: '행동력·확산 타이머가 줄지 않고 힌트가 무료. 대신 남은 행동력 보너스 경험치는 없어.' })), seg([[true, '켜기'], [false, '끄기']], !!st.easy, (v) => { st.easy = v; this.renderAll(); this.saveSoon(); })),
      h('div', { class: 'set-row' }, h('span', { text: '효과음' }), seg([[true, '켜기'], [false, '끄기']], st.sound, (v) => { st.sound = v; this.saveSoon(); })),
      h('div', { class: 'field' }, h('label', { text: '백업 코드 (다른 컴퓨터로 옮길 때)' }), code, h('div', {}, h('button', { class: 'btn small', text: '복사', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(code.value).then(() => toast('복사했어', 'good'), () => { code.select(); }); } }))),
      h('div', { class: 'field' }, h('label', { text: '백업 코드 불러오기' }), imp, h('div', {}, h('button', { class: 'btn small', text: '불러오기', onclick: () => {
        try { const s = fromBackup(imp.value.trim()); save(s); location.reload(); }
        catch (e) { msg.textContent = '코드를 읽지 못했어: ' + e.message; }
      } }))), msg,
      h('div', { class: 'set-row', style: 'border:0' }, h('span', { style: 'color:var(--dim)', text: '처음부터 다시 하기 (이름은 유지)' }), resetBtn));
    openModal({ k: 'SETTINGS', title: '설정', body, foot: [h('button', { class: 'btn primary', text: '닫기', onclick: () => closeModal() })], narrow: true, onClose: () => this.term.focus() });
  }

  applySettings() {
    document.body.classList.toggle('crt', this.s.settings.crt !== false);
    this.msgr.speed = this.s.settings.speed ?? 1;
  }

  // ── 이벤트 ───────────────────────────────────
  onEvent(t, p) {
    switch (t) {
      case 'msg':
        this.msgr.push(p);
        if (this.s.log) { this.s.log.items.push(p); if (this.s.log.items.length > 80) this.s.log.items.shift(); }
        break;
      case 'step': {
        const st = this.data.steps[p.index];
        this.term.print({ seg: [{ t: ' 목표 달성 ', c: 'goal' }, { t: '  ' + st.text, c: 'ok' }] });
        this.renderCase(p.index);
        this.sfx('ok');
        break;
      }
      case 'clue':
        toast(`단서 카드 ${p.id} · ${p.clue.title} 가 증거 보드에 붙었어`, 'good');
        this.renderBoard();
        this.room.setPins(this.runner.cur.clues.length, this.runner.cur.links.length);
        break;
      case 'link':
        this.renderBoard();
        this.room.setPins(this.runner.cur.clues.length, this.runner.cur.links.length);
        break;
      case 'ap': case 'timer': case 'timerStop':
        this.renderCase();
        break;
      case 'wrong':
        this.room.glitch(0.35, 350);
        this.sfx('bad');
        break;
      case 'spread':
        document.body.classList.remove('alarm'); void document.body.offsetWidth; document.body.classList.add('alarm');
        setTimeout(() => document.body.classList.remove('alarm'), 3800);
        this.room.alarm(4000);
        this.room.glitch(0.9, 900);
        this.sfx('alarm');
        toast('피해가 번졌다! 신뢰도 −20', 'bad');
        break;
      case 'reset':
        this.term.print([{ t: '' }, { t: '── 행동력 소진: 사건을 처음부터 다시 조사한다 (단서 카드는 유지) ──', c: 'err' }]);
        this.codePath = null; this.code.empty(); this.patchSel = null;
        this.room.glitch(0.8, 700);
        this.renderAll();
        break;
      case 'emergency':
        toast('신뢰도 0 — 긴급 점검. 신뢰도 40 으로 다시 시작', 'bad');
        break;
      case 'complete':
        this.renderAll();
        { const ch = this.chapterOf(this.data.id); this.room.setProgress(this.casesDone(ch), ch.list.length); }
        this.pendingResult = p;
        if (!this.ui.report) setTimeout(() => { if (this.pendingResult) this.openResult(this.pendingResult); }, 600);
        break;
    }
    this.renderHUD();
    this.saveSoon();
  }

  onMsgShown(m) {
    this.syncScreens();
    if (m.from === 'NULL') { this.room.glitch(0.5, 500); this.room.nullFlash(); }
    if (this.s.settings.sound) this.sfx('msg');
  }

  onPick(name) {
    if (modalOpen()) return;
    if (name === 'terminal') { this.room.focus('desk'); this.term.focus(); }
    else if (name === 'code') { this.showPane('code'); }
    else if (name === 'board') { this.room.focus('board'); this.showPane('evidence'); }
    else if (name === 'shelf') { this.room.focus('shelf'); this.showPane('codex'); }
    else if (name === 'holo') { this.openMap(); }
    else if (name === 'rack') { this.room.focus('rack'); this.term.run('status'); }
    else if (name === 'lantern') toast('블루랜턴: 어둠 속에서 길을 비추는 동아리 등불.');
  }

  act(a) {
    if (a === 'map') this.openMap();
    else if (a === 'codex') this.showPane('codex');
    else if (a === 'settings') this.openSettings();
    else if (a === 'hint') this.term.run('hint');
    else if (a === 'evidence') this.showPane('evidence');
    else if (a === 'report') {
      if (this.runner.finished) { const n = this.nextCase(); if (n) this.openCase(n.id); else this.openMap(); }
      else this.term.run('report');
    }
  }

  showPane(name) {
    $('#viewer').classList.remove('hidden');
    document.querySelectorAll('#vtabs button').forEach((b) => b.classList.toggle('on', b.dataset.pane === name));
    document.querySelectorAll('.vpane').forEach((p) => p.classList.toggle('on', p.id === 'pane-' + name));
    if (name === 'evidence') this.renderBoard();
    if (name === 'codex') renderCodex($('#pane-codex'), this.codex, this.s.codex);
    if (name === 'glossary') this.renderGlossary();
  }

  renderGlossary() {
    const root = $('#pane-glossary');
    root.textContent = '';
    const q = h('input', { class: 'gsearch', placeholder: '용어 찾기 (예: sink, 경로, eval)' });
    const list = h('dl', { class: 'gloss' });
    const draw = () => {
      list.textContent = '';
      const k = q.value.trim().toLowerCase();
      for (const [t, d] of this.help.glossary) if (!k || (t + d).toLowerCase().includes(k)) list.append(h('dt', { text: t }), h('dd', { text: d }));
    };
    q.addEventListener('input', draw);
    root.append(h('div', { class: 'gwrap' }, q, list));
    draw();
  }

  // ── 그리기 ───────────────────────────────────
  renderAll() { this.renderHUD(); this.renderCase(); this.renderBoard(); }

  renderHUD() {
    const s = this.s;
    $('#h-name').textContent = s.name;
    $('#h-title').textContent = title(s.xp);
    $('#h-lv').textContent = 'Lv ' + level(s.xp);
    const tr = $('#h-trust');
    tr.querySelector('i').style.width = s.trust + '%';
    tr.querySelector('.val').textContent = s.trust + '/100';
    tr.classList.toggle('low', s.trust < 35);
    const xp = $('#h-xp');
    xp.querySelector('i').style.width = ((s.xp % 300) / 3) + '%';
    xp.querySelector('.val').textContent = `${s.xp % 300}/300`;
    $('#h-hints').textContent = `힌트 ${s.hints}`;
    $('#h-day').textContent = `D+${s.day}`;
    $('#h-day').classList.toggle('night', this.data && this.data.time === 'night');
  }

  renderCase(justIdx) {
    const d = this.data, r = this.runner, c = r.cur;
    const body = $('#cf-body');
    body.textContent = '';
    const cells = (n, on, cls) => h('div', { class: 'cells ' + cls }, Array.from({ length: n }, (_, i) => h('i', { class: i < on ? 'on' : '' })));
    const elig = r.finished ? [] : r.eligible();
    const lastShown = elig.length ? Math.max(...elig) : d.steps.length - 1;
    const steps = h('ul', { class: 'steps' });
    const first = elig.length ? Math.min(...elig) : -1;
    d.steps.forEach((st, i) => {
      if (i > lastShown) return;
      const done = c.doneSteps.includes(i), now = elig.includes(i);
      const li = h('li', { class: (done ? 'done' : now ? 'now' : 'lock') + (i === justIdx ? ' just' : '') },
        h('span', { class: 'ic', text: done ? '✓' : now ? '▶' : '·' }),
        h('div', {}, h('div', { text: st.text }), i === first && st.cmdHint ? h('span', { class: 'need', text: '명령: ' + st.cmdHint }) : null,
          i === first && st.where ? h('div', { class: 'where' }, h('span', { class: 'wl', text: '대상' }),
            st.where.map((w) => h('button', { class: 'wpath', title: '누르면 터미널에 이 경로가 들어가', text: w, onclick: () => { this.term.insert(w); toast('터미널에 경로를 넣었어: ' + w); } }))) : null,
          i === first && st.explain ? h('details', { class: 'explain', open: !this.s.seen.__explainClosed },
            h('summary', { text: '설명', onclick: (e) => { setTimeout(() => { this.s.seen.__explainClosed = !e.target.parentElement.open; this.saveSoon(); }, 0); } }),
            h('div', { text: st.explain })) : null));
      steps.appendChild(li);
    });
    const locked = d.steps.length - 1 - lastShown;
    if (locked > 0) steps.appendChild(h('li', { class: 'lock' }, h('span', { class: 'ic', text: '·' }), h('div', { text: `잠긴 목표 ${locked}개 — 앞 목표를 끝내면 열린다` })));
    body.append(
      h('div', { class: 'cf-no', text: `CASE ${String(d.no).padStart(2, '0')}` + (d.no === 0 ? ' · 프롤로그' : '') }),
      h('div', { class: 'cf-title', text: d.title }),
      h('div', { class: 'cf-sub', text: d.subtitle }),
      h('div', { class: 'cf-tags' }, h('span', { class: 'tag', text: d.concept }), h('span', { class: 'tag time-' + d.time, text: d.time === 'night' ? '야간 관제' : '주간' }), h('span', { class: 'tag', text: '난이도 ' + '★'.repeat(d.difficulty) }), this.s.settings.easy ? h('span', { class: 'tag easy', text: '연습 모드' }) : null),
      d.lesson ? h('button', { class: 'btn small lesson-btn', text: '📘 오늘 배울 것 다시 보기', onclick: () => this.openLesson() }) : null,
      h('div', { class: 'res' },
        h('div', { class: 'res-row' }, h('span', { text: this.s.settings.easy ? '행동력 (연습 모드: 줄지 않음)' : '행동력 (조사 명령마다 −1)' }), h('b', { text: `${c.ap}/${d.ap}` })),
        cells(d.ap, c.ap, 'ap' + (c.ap <= 3 ? ' low' : '')),
        d.timer ? h('div', { class: 'res-row' }, h('span', { text: c.timerStopped ? '확산 타이머 (멈춤)' : '확산 타이머 (원인을 표시하면 멈춤)' }), h('b', { text: `${c.timer}/${d.timer}` })) : null,
        d.timer ? cells(d.timer, c.timer, 'timer' + (c.timerStopped ? ' stopped' : '')) : null),
      h('div', { class: 'cf-h', text: r.finished ? '해결 완료' : '목표' }),
      steps,
    );
    const rep = $('#cf-report');
    if (r.finished) { rep.disabled = false; rep.textContent = this.nextCase() ? '다음 사건으로' : '사건 지도'; }
    else { rep.textContent = '보고서 쓰기'; rep.disabled = !elig.some((i) => d.steps[i].kind === 'report'); }
    $('#term-ap').textContent = r.finished ? '해결 완료' : `행동력 ${c.ap}/${d.ap}`;
  }

  renderBoard() {
    if (!this.runner) return;
    const c = this.runner.cur;
    this.board.render(c.clues.map((id) => ({ id, ...this.data.clues[id] })), c.links);
  }

  syncScreens() {
    const out = $('#tout');
    const lines = [];
    for (let el = out.lastElementChild; el && lines.length < 16; el = el.previousElementSibling) lines.unshift(el.textContent);
    lines.push('student@hanbit:~$ _');
    const code = this.codePath ? { path: this.codePath, lines: this.runner.vfs.get(this.codePath).content.split('\n') } : null;
    const chat = [...$('#msgs').children].slice(-6).map((m) => ({ from: m.querySelector('.who') ? m.querySelector('.who').textContent : '', text: m.querySelector('.bub').textContent }));
    this.room.screens({ term: lines, code, chat, title: this.data ? this.data.title : '' });
  }

  saveSoon() {
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => save(this.s), 250);
  }

  sfx(kind) {
    if (!this.s.settings.sound) return;
    try {
      const ac = this.ac || (this.ac = new (window.AudioContext || window.webkitAudioContext)());
      const o = ac.createOscillator(), g = ac.createGain();
      const t = ac.currentTime;
      const spec = { ok: [660, 990, 0.12], bad: [220, 150, 0.18], msg: [880, 880, 0.06], alarm: [520, 300, 0.9] }[kind] || [440, 440, 0.1];
      o.type = kind === 'alarm' ? 'sawtooth' : 'sine';
      o.frequency.setValueAtTime(spec[0], t);
      o.frequency.linearRampToValueAtTime(spec[1], t + spec[2]);
      g.gain.setValueAtTime(0.06, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + spec[2] + 0.05);
      o.connect(g).connect(ac.destination);
      o.start(t); o.stop(t + spec[2] + 0.06);
    } catch (e) { /* 소리는 없어도 된다 */ }
  }
}
