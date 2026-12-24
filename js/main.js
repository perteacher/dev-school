// 시작: 데이터 불러오기 → 타이틀 → 게임
import { load, save, newState, level, title, fromBackup } from './state.js';
import { decode } from './answers.js';
import { Game } from './game.js';
import { h } from './apps/modal.js';

const $ = (s) => document.querySelector(s);
const noop = () => {};
const STUB = { onPick: noop, setViewport: noop, titleMode: noop, focus: noop, setTime: noop, setProgress: noop, setPins: noop, screens: noop, alarm: noop, glitch: noop, celebrate: noop, nullFlash: noop, typePulse: noop, setQuality: noop, stats: () => ({ fps: 0, quality: 'none' }) };

async function getJSON(p) { const r = await fetch(p); if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); }

async function boot() {
  let state = load();
  const chapter = async (dir) => {
    const [season, ans] = await Promise.all([getJSON(dir + 'season.json'), fetch(dir + 'answers.dat').then((r) => r.text())]);
    season.list = await Promise.all(season.cases.map((f) => getJSON(dir + f)));
    season.answers = decode(ans.trim());
    return season;
  };
  const [codex, help, ...chapters] = await Promise.all([getJSON('data/codex/cards.json'), getJSON('data/codex/help.json'), chapter('data/seasons/s1/'), chapter('data/seasons/s1c2/')]);
  const cases = chapters.flatMap((ch) => ch.list);
  const answers = Object.assign({}, ...chapters.map((ch) => ch.answers));

  let room = STUB;
  try {
    const mod = await import('./render/room.js');
    room = mod.createRoom($('#scene'), { quality: state.settings.quality }) || STUB;
  } catch (e) {
    console.warn('3D 관제실을 켜지 못해 2D 화면으로 진행한다:', e && e.message);
  }
  if (room === STUB) document.body.classList.add('no3d');
  window.__room = room;

  const layout = () => {
    if ($('#casefile').hidden) { room.setViewport(null); return; }
    const l = $('#casefile').getBoundingClientRect(), r = $('#messenger').getBoundingClientRect(), t = $('#hud').getBoundingClientRect(), b = $('#term').getBoundingClientRect();
    room.setViewport({ x: l.right, y: t.bottom, w: r.left - l.right, h: b.top - t.bottom });
  };
  window.addEventListener('resize', layout);

  function startGame(s) {
    state = s;
    save(state);
    const game = new Game({ state, chapters, cases, answers, codex, help, room });
    window.__game = game;
    game.start();
    layout();
    room.titleMode(false);
  }

  // ── 타이틀 화면 ──
  const form = $('#tform');
  function renderTitle() {
    form.textContent = '';
    const has = state && state.name;
    const err = h('div', { class: 'err-line' });
    if (has) {
      const n = Object.keys(state.done).length;
      form.append(
        h('div', { style: 'color:var(--dim);font-size:13px', text: `저장된 기록 · ${state.name} · Lv ${level(state.xp)} ${title(state.xp)} · 사건 ${n}/${cases.length}` }),
        h('div', { class: 'row' }, h('button', { class: 'btn primary', text: '이어하기', onclick: () => startGame(state) })),
      );
      let armed = false;
      const fresh = h('button', { class: 'btn ghost', text: '새로 시작' });
      fresh.addEventListener('click', () => {
        if (!armed) { armed = true; fresh.textContent = '기존 기록이 지워져. 한 번 더 누르면 새로 시작'; return; }
        state = newState(); renderTitle();
      });
      form.append(h('div', { class: 'row' }, fresh, h('button', { class: 'btn ghost', text: '백업 코드로 불러오기', onclick: () => showImport() })));
    } else {
      const name = h('input', { placeholder: '관제 요원 이름 (게임 속 별명, 실명 X)', maxlength: 12, autocomplete: 'off' });
      const go = () => {
        const v = name.value.trim();
        if (!v) { err.textContent = '이름을 써줘. 실명 대신 별명을 쓰자.'; name.focus(); return; }
        const s = newState(); s.name = v; startGame(s);
      };
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      form.append(name, h('div', { class: 'row' }, h('button', { class: 'btn primary', text: '관제실 들어가기', onclick: go })),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost', text: '백업 코드로 불러오기', onclick: () => showImport() })));
      setTimeout(() => name.focus(), 50);
    }
    form.append(err);
  }
  function showImport() {
    form.textContent = '';
    const ta = h('textarea', { placeholder: 'DS1. 로 시작하는 백업 코드', style: 'width:100%;min-height:90px;background:rgba(0,0,0,.35);border:1px solid var(--line-2);border-radius:8px;padding:10px;font-family:var(--mono);font-size:12px;outline:none' });
    const err = h('div', { class: 'err-line' });
    form.append(ta, err, h('div', { class: 'row' },
      h('button', { class: 'btn ghost', text: '뒤로', onclick: () => renderTitle() }),
      h('button', { class: 'btn primary', text: '불러오기', onclick: () => {
        try { state = fromBackup(ta.value); save(state); renderTitle(); } catch (e) { err.textContent = e.message; }
      } })));
  }
  renderTitle();
}

boot().catch((e) => {
  console.error(e);
  const f = document.getElementById('tform');
  if (f) f.textContent = '게임 데이터를 불러오지 못했어. 파일을 더블클릭하지 말고 로컬 서버(예: python -m http.server)나 GitHub Pages 주소로 열어줘.';
});
