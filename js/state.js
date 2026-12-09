// 진행 상태: 자원, 도감, 암호 조각, 설정. 브라우저 저장소에 자동 저장하고 백업 코드로 옮긴다.
const KEY = 'devschool:v1';

export const TITLES = [
  [1, '신입'], [3, '조사원'], [6, '분석가'], [11, '관제 요원'], [21, '블루랜턴'],
];

export function newState() {
  return {
    v: 1,
    name: '',
    trust: 70,
    xp: 0,
    hints: 3,
    day: 1,
    done: {},       // 사건 id → { xp, noHint, report }
    codex: [],      // 열린 도감 카드 id
    cipher: [],     // 모은 NULL 암호 조각
    cur: null,      // 진행 중인 사건
    seen: {},       // 처음 본 명령 (부장 설명용)
    gate: {},       // 시즌 관문: { s1: { checks: {}, blog: '', open: false } }
    settings: { quality: null, crt: true, sound: false },
  };
}

export function level(xp) { return Math.floor(xp / 300) + 1; }
export function title(xp) {
  const lv = level(xp);
  let t = TITLES[0][1];
  for (const [min, name] of TITLES) if (lv >= min) t = name;
  return t;
}

export function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return newState();
    const s = JSON.parse(raw);
    return { ...newState(), ...s, settings: { ...newState().settings, ...(s.settings || {}) } };
  } catch {
    return newState();
  }
}

export function save(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}

// 백업 코드: 글자 한 줄. 다른 컴퓨터에서 붙여 넣으면 진행이 옮겨진다.
export function toBackup(s) {
  const json = JSON.stringify(s);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return 'DS1.' + btoa(bin);
}

export function fromBackup(code) {
  const c = String(code).trim();
  if (!c.startsWith('DS1.')) throw new Error('백업 코드 모양이 아니야 (DS1. 으로 시작해야 해)');
  const bin = atob(c.slice(4));
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  const s = JSON.parse(new TextDecoder().decode(bytes));
  if (!s || s.v !== 1) throw new Error('지원하지 않는 버전의 백업 코드야');
  return { ...newState(), ...s };
}
