// 사건 진행·판정 엔진. DOM·그래픽 없이 동작해서 node 에서 자동 테스트할 수 있다.
// 화면은 emit(종류, 내용) 으로 알림을 받아 그린다.
import { VFS } from './shell/fs.js';
import { level } from './state.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export class CaseRunner {
  constructor(data, answers, state, emit = () => {}) {
    this.d = data;
    this.a = answers;
    this.s = state;
    this.emit = emit;
    if (!state.cur || state.cur.id !== data.id) this.fresh();
    this.vfs = new VFS(data.fs);
    // 플레이어가 > 로 저장한 파일을 되살린다
    for (const [p, c] of Object.entries(state.cur.files || {})) this.vfs.put(p, { content: c, owner: 'student' });
  }

  fresh(keepClues = []) {
    this.s.cur = {
      id: this.d.id,
      step: 0,
      doneSteps: [],
      ap: this.d.ap,
      timer: 0,
      timerStopped: !this.d.timer,
      spread: false,
      hintsUsed: this.s.cur && this.s.cur.id === this.d.id ? this.s.cur.hintsUsed : 0,
      hintLevel: {},
      clues: keepClues,
      marks: [],
      links: [],
      patches: {},
      wrongMarks: 0,
      briefed: false,
      files: {},
    };
  }

  get cur() { return this.s.cur; }
  get steps() { return this.d.steps; }
  get stepIndex() { return this.cur.step; }
  get currentStep() { return this.d.steps[this.cur.step] || null; }
  get finished() { return this.cur.step >= this.d.steps.length; }

  brief() {
    if (this.cur.briefed) return;
    this.cur.briefed = true;
    for (const m of this.d.brief || []) this.emit('msg', m);
  }

  // ── 자원 ─────────────────────────────────────────
  get easy() { return !!(this.s.settings && this.s.settings.easy); }

  spend(n = 1) {
    if (this.finished) return;
    // 연습 모드: 행동력과 확산 타이머가 줄지 않는다
    if (this.easy) { this.emit('ap', { ap: this.cur.ap, max: this.d.ap }); return; }
    this.cur.ap = Math.max(0, this.cur.ap - n);
    if (!this.cur.timerStopped && this.d.timer) {
      this.cur.timer = Math.min(this.d.timer, this.cur.timer + n);
      this.emit('timer', { value: this.cur.timer, max: this.d.timer });
      if (this.cur.timer >= this.d.timer && !this.cur.spread) {
        this.cur.spread = true;
        this.cur.timerStopped = true;
        this.s.trust = clamp(this.s.trust - 20, 0, 100);
        this.emit('spread', { trust: this.s.trust });
        this.emit('msg', { from: 'system', text: '경보: 피해가 번졌다. 신뢰도 −20. 원인 진단을 서둘러.' });
        this.checkTrust();
      }
    }
    this.emit('ap', { ap: this.cur.ap, max: this.d.ap });
    if (this.cur.ap <= 0 && !this.finished) this.resetCase();
  }

  resetCase() {
    const clues = [...this.cur.clues];
    const hintsUsed = this.cur.hintsUsed;
    this.s.trust = clamp(this.s.trust - 10, 0, 100);
    this.fresh(clues);
    this.cur.hintsUsed = hintsUsed;
    this.cur.briefed = true;
    this.emit('reset', { trust: this.s.trust });
    this.emit('msg', { from: '서하은', text: '행동력이 바닥났어. 이 사건은 처음부터 다시 조사하자. 이미 본 단서는 증거 보드에 남아 있으니 이번엔 더 빨리 갈 수 있을 거야. (신뢰도 −10)' });
    this.checkTrust();
  }

  checkTrust() {
    if (this.s.trust <= 0) {
      this.s.trust = 40;
      this.emit('emergency', {});
      this.emit('msg', { from: '강도윤 선생님', text: '긴급 점검이야. 잠깐 멈추고 이번 시즌 핵심을 다시 짚자: 입력이 어디서 들어와서(source) 어디에 쓰이는지(sink)를 따라가면 원인이 보여. 신뢰도는 40으로 다시 시작한다.' });
    }
  }

  // ── 판정 도우미 ──────────────────────────────────
  // 지금 풀 수 있는 단계: 현재 단계부터, 첫 번째 '조사가 아닌' 단계까지
  eligible() {
    const out = [];
    for (let i = this.cur.step; i < this.d.steps.length; i++) {
      if (this.cur.doneSteps.includes(i)) continue;
      out.push(i);
      const k = this.d.steps[i].kind;
      if (k !== 'cmd') break;
    }
    return out;
  }

  static pathHit(paths, want) {
    if (!want) return true;
    return paths.some((p) => p === want || p.startsWith(want + '/') || want.startsWith(p === '/' ? '/' : p + '/'));
  }

  static matchOne(rec, m) {
    if (!rec || !rec.ok) return false;
    const names = [].concat(m.name);
    // pipe: 앞에서부터 이 순서로 이어진 명령이면 통과 (뒤에 더 붙여도 된다)
    if (m.pipe) {
      const st = rec.stages || [];
      if (!m.pipe.every((w, i) => st[i] && [].concat(w.name).includes(st[i].name) && (w.flags || []).every((f) => st[i].flags.includes(f)) && (!w.raw || new RegExp(w.raw).test(st[i].raw.join(' '))))) return false;
      if (m.last && (!st.length || st.length !== m.pipe.length)) return false;
    } else if (!names.includes(rec.name)) return false;
    if (m.sql && !new RegExp(m.sql).test(rec.sql || '')) return false;
    if (m.save && rec.redirect !== m.save) return false;
    if (m.flags && !m.flags.every((f) => rec.flags.includes(f))) return false;
    if (m.raw && !m.raw.every((r) => (rec.raw || []).includes(r))) return false;
    if (m.path && !CaseRunner.pathHit(rec.paths.length ? rec.paths : [rec.cwd], m.path)) return false;
    if (m.allPaths && !m.allPaths.every((p) => rec.paths.includes(p))) return false;
    if (m.out && !rec.out.includes(m.out)) return false;
    if (m.app && rec.app !== m.app) return false;
    return true;
  }

  completeStep(i) {
    if (this.cur.doneSteps.includes(i)) return;
    this.cur.doneSteps.push(i);
    const st = this.d.steps[i];
    for (const c of st.reveal || []) this.addClue(c);
    if (st.after) for (const m of [].concat(st.after)) this.emit('msg', m);
    // 첫 진단(mark) 단계를 끝내면 확산 타이머가 멈춘다
    if (st.kind === 'mark' && !this.cur.timerStopped) {
      this.cur.timerStopped = true;
      this.emit('timerStop', {});
    }
    while (this.cur.doneSteps.includes(this.cur.step)) this.cur.step++;
    this.emit('step', { index: i, next: this.cur.step });
    if (this.finished) this.complete();
  }

  addClue(id) {
    if (this.cur.clues.includes(id)) return;
    this.cur.clues.push(id);
    this.emit('clue', { id, clue: this.d.clues[id] });
  }

  // ── 입력 처리 ────────────────────────────────────
  onCommand(rec) {
    if (this.finished || !rec) return [];
    const hits = [];
    // 파일을 읽으면 그 파일에 딸린 단서(헛다리 포함)가 증거 보드에 붙는다
    if (rec.ok && ['cat', 'head', 'tail', 'open'].includes(rec.name)) {
      for (const p of rec.paths) if (this.d.fileClues && this.d.fileClues[p]) this.addClue(this.d.fileClues[p]);
    }
    for (const i of this.eligible()) {
      const st = this.d.steps[i];
      if (st.kind !== 'cmd') continue;
      const m = this.a.steps[st.id];
      if (!m) continue;
      if (m.any.some((one) => CaseRunner.matchOne(rec, one))) { this.completeStep(i); hits.push(i); }
    }
    // 미션이 '이 명령으로' 를 요구하는데 다른 명령으로 같은 걸 봤을 때 알려주기
    if (!hits.length && rec.ok) {
      for (const i of this.eligible()) {
        const st = this.d.steps[i];
        const m = this.a.steps[st.id];
        if (st.kind === 'cmd' && m && m.nudge && m.any.some((one) => one.path && CaseRunner.pathHit(rec.paths, one.path)) && !m.any.some((one) => [].concat(one.name).includes(rec.name))) {
          this.emit('msg', { from: '서하은', text: m.nudge });
          break;
        }
      }
    }
    return hits;
  }

  // mark 파일 줄 종류  → {ok, done, msg}
  onMark(file, line, kind) {
    if (this.finished) return { ok: false, msg: '이 사건은 이미 끝났어.' };
    const i = this.eligible().find((k) => this.d.steps[k].kind === 'mark');
    if (i === undefined) return { ok: false, msg: '아직 진단할 단계가 아니야. 사건 파일의 지금 목표를 먼저 해결해.' };
    const st = this.d.steps[i];
    const need = this.a.marks[st.id] || [];
    const hit = need.find((n) => n.file === file && n.line === line && n.kind === kind);
    if (!hit) {
      this.cur.wrongMarks++;
      this.spend(1);
      this.emit('wrong', { what: 'mark' });
      const nearby = need.some((n) => n.file === file && n.kind === kind);
      return { ok: false, msg: nearby ? '그 파일은 맞는데, 그 줄은 아니야. 값이 어디서 와서 어디에 쓰이는지 다시 따라가 봐. (행동력 −1)' : '그 표시는 원인이 아닌 것 같아. (행동력 −1)' };
    }
    if (!this.cur.marks.some((m) => m.file === file && m.line === line && m.kind === kind)) this.cur.marks.push({ file, line, kind });
    const left = need.filter((n) => !this.cur.marks.some((m) => m.file === n.file && m.line === n.line && m.kind === n.kind));
    if (!left.length) { this.completeStep(i); return { ok: true, done: true, msg: '정확해. 원인을 찾았어.' }; }
    return { ok: true, done: false, msg: `맞아. 표시할 곳이 ${left.length}군데 더 있어.` };
  }

  onLink(a, b) {
    if (this.finished) return { ok: false, msg: '이 사건은 이미 끝났어.' };
    if (!this.cur.clues.includes(a) || !this.cur.clues.includes(b)) return { ok: false, msg: '아직 찾지 못한 단서야. 증거 보드에 있는 카드 번호를 써.' };
    const i = this.eligible().find((k) => this.d.steps[k].kind === 'link');
    if (i === undefined) return { ok: false, msg: '지금은 단서를 이을 단계가 아니야.' };
    const st = this.d.steps[i];
    const need = this.a.links[st.id] || [];
    const same = (p, q) => (p[0] === q[0] && p[1] === q[1]) || (p[0] === q[1] && p[1] === q[0]);
    if (!need.some((p) => same(p, [a, b]))) {
      this.spend(1);
      this.emit('wrong', { what: 'link' });
      return { ok: false, msg: '두 단서는 이 사건의 원인과 결과로 이어지지 않아. (행동력 −1)' };
    }
    if (!this.cur.links.some((p) => same(p, [a, b]))) this.cur.links.push([a, b]);
    this.emit('link', { a, b });
    const left = need.filter((p) => !this.cur.links.some((q) => same(p, q)));
    if (!left.length) { this.completeStep(i); return { ok: true, done: true, msg: '연결됐어. 사건의 흐름이 보인다.' }; }
    return { ok: true, done: false, msg: `연결됐어. 이어야 할 단서가 ${left.length}쌍 더 있어.` };
  }

  currentPatch() {
    const i = this.eligible().find((k) => this.d.steps[k].kind === 'patch');
    if (i === undefined) return null;
    const st = this.d.steps[i];
    return { index: i, id: st.patch, def: this.d.patches[st.patch], tests: this.a.patches[st.patch].tests };
  }

  // results: [{ok:bool}] — 샌드박스 실행 결과
  onPatchResult(optionIndex, results) {
    const p = this.currentPatch();
    if (!p) return { ok: false };
    this.cur.patches[p.id] = optionIndex;
    const ok = results.length > 0 && results.every((r) => r.ok);
    if (ok) this.completeStep(p.index);
    else { this.spend(1); this.emit('wrong', { what: 'patch' }); }
    return { ok };
  }

  // picks: 문항별 고른 번호(0부터)
  onReport(picks) {
    const i = this.eligible().find((k) => this.d.steps[k].kind === 'report');
    if (i === undefined) return null;
    const ans = this.a.report || [];
    const right = picks.map((p, k) => p === ans[k]);
    this.cur.report = right.filter(Boolean).length;
    this.cur.reportTotal = ans.length;
    this.completeStep(i);
    return { right, answers: ans };
  }

  hint() {
    if (this.finished) return { ok: false, msg: '사건이 이미 끝났어.' };
    if (this.s.hints <= 0 && !this.easy) return { ok: false, msg: '힌트 토큰이 없어. 사건을 하나 해결하면 1개 생겨. (설정에서 연습 모드를 켜면 힌트가 무료야)' };
    const st = this.currentStep;
    const hs = st.hints || [];
    const lv = this.cur.hintLevel[st.id] || 0;
    if (lv >= hs.length) return { ok: false, msg: '이 단계 힌트는 다 봤어.' };
    if (!this.easy) this.s.hints--;
    this.cur.hintsUsed++;
    this.cur.hintLevel[st.id] = lv + 1;
    this.emit('msg', { from: '서하은', text: `힌트 ${lv + 1}/${hs.length}: ${hs[lv]}` });
    return { ok: true, level: lv + 1, total: hs.length };
  }

  saveFile(path, content) { (this.cur.files || (this.cur.files = {}))[path] = content; }

  complete() {
    const c = this.cur;
    const noHint = c.hintsUsed === 0;
    const reportFull = c.reportTotal && c.report === c.reportTotal;
    const before = level(this.s.xp);
    const replay = !!this.s.done[this.d.id];
    const gain = replay ? 0 : 100 + (noHint ? 50 : 0) + (this.easy ? 0 : c.ap * 5) + (reportFull ? 30 : 0);
    this.s.xp += gain;
    if (!replay) {
      this.s.trust = clamp(this.s.trust + (noHint ? 10 : 5), 0, 100);
      this.s.hints = Math.min(5, this.s.hints + 1);
    }
    for (const card of this.d.codex || []) if (!this.s.codex.includes(card)) this.s.codex.push(card);
    if (this.d.cipher && !this.s.cipher.includes(this.d.cipher)) this.s.cipher.push(this.d.cipher);
    if (!replay) {
      this.s.done[this.d.id] = { xp: gain, noHint, report: c.report || 0, reportTotal: c.reportTotal || 0, ap: c.ap };
      this.s.day++;
    }
    const summary = { replay, gain, noHint, ap: c.ap, report: c.report || 0, reportTotal: c.reportTotal || 0, levelUp: level(this.s.xp) > before, codex: this.d.codex || [], cipher: this.d.cipher };
    for (const m of this.d.outro || []) this.emit('msg', m);
    this.emit('complete', summary);
    return summary;
  }
}
