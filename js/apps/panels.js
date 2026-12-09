// 메신저 · 증거 보드 · 도감
const PEOPLE = {
  '서하은': { cls: 'f-ha', av: '하', role: '블루랜턴 부장' },
  '강도윤 선생님': { cls: 'f-kang', av: '강', role: '정보 선생님 · 동아리 지도' },
  '문 주무관': { cls: 'f-moon', av: '문', role: '전산 담당 주무관' },
  'NULL': { cls: 'f-null', av: '∅', role: '알 수 없음' },
};

export class Messenger {
  constructor(list, typing, opts = {}) {
    this.list = list;
    this.typing = typing;
    this.q = [];
    this.running = false;
    this.speed = opts.speed ?? 1;
    this.onShow = opts.onShow || (() => {});
  }

  el(m) {
    const p = PEOPLE[m.from];
    const d = document.createElement('div');
    d.className = 'msg ' + (p ? p.cls : 'f-sys') + (m.tone ? ' ' + m.tone : '');
    const av = document.createElement('div');
    av.className = 'av';
    av.textContent = p ? p.av : '';
    const body = document.createElement('div');
    const who = document.createElement('div');
    who.className = 'who';
    who.textContent = m.from;
    const bub = document.createElement('div');
    bub.className = 'bub';
    bub.textContent = m.text;
    body.append(who, bub);
    d.append(av, body);
    return d;
  }

  add(m) {
    this.list.appendChild(this.el(m));
    while (this.list.childElementCount > 120) this.list.firstElementChild.remove();
    this.list.scrollTop = this.list.scrollHeight;
  }

  push(m) {
    this.q.push(m);
    if (!this.running) this.pump();
  }

  async pump() {
    this.running = true;
    while (this.q.length) {
      const m = this.q.shift();
      if (this.speed > 0 && PEOPLE[m.from]) {
        const wait = Math.min(1400, 260 + m.text.length * 14) / this.speed / (this.q.length > 3 ? 3 : 1);
        this.typing.innerHTML = '';
        const s = document.createElement('span');
        s.textContent = `${m.from} 입력 중…`;
        this.typing.appendChild(s);
        await new Promise((r) => setTimeout(r, wait));
      }
      this.typing.textContent = '';
      this.add(m);
      this.onShow(m);
    }
    this.running = false;
  }

  flush() { while (this.q.length) { const m = this.q.shift(); this.add(m); } this.typing.textContent = ''; }
  clear() { this.q = []; this.list.textContent = ''; this.typing.textContent = ''; }
}

export class EvidenceBoard {
  constructor(root, { onLinkPick }) {
    this.root = root;
    this.onLinkPick = onLinkPick;
    this.sel = [];
    this.clues = [];
    this.links = [];
    new ResizeObserver(() => this.drawLinks()).observe(root);
  }

  render(clues, links) {
    this.clues = clues;
    this.links = links;
    this.sel = this.sel.filter((id) => clues.some((c) => c.id === id));
    const root = this.root;
    root.textContent = '';
    const board = document.createElement('div');
    board.className = 'board';
    const hint = document.createElement('div');
    hint.className = 'bhint';
    hint.textContent = clues.length
      ? '카드 두 장을 차례로 누르면 터미널에 link 명령이 채워진다. 원인과 결과로 이어지는 단서만 이어야 해. 관계없는 카드(헛다리)도 섞여 있다.'
      : '아직 찾은 단서가 없어. 조사를 하면 단서 카드가 여기 붙는다.';
    board.appendChild(hint);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    board.appendChild(svg);
    const grid = document.createElement('div');
    grid.className = 'cards';
    clues.forEach((c, i) => {
      const card = document.createElement('div');
      card.className = 'ecard' + (this.sel.includes(c.id) ? ' sel' : '');
      card.dataset.id = c.id;
      card.style.transform = `rotate(${((i * 37) % 7) - 3}deg)`;
      const id = document.createElement('div'); id.className = 'id'; id.textContent = c.id;
      const tt = document.createElement('div'); tt.className = 'tt'; tt.textContent = c.title;
      const tx = document.createElement('div'); tx.textContent = c.text;
      card.append(id, tt, tx);
      card.addEventListener('click', () => this.pick(c.id));
      grid.appendChild(card);
    });
    board.appendChild(grid);
    root.appendChild(board);
    this.svg = svg;
    this.board = board;
    requestAnimationFrame(() => this.drawLinks());
  }

  pick(id) {
    if (this.sel.includes(id)) this.sel = this.sel.filter((x) => x !== id);
    else this.sel.push(id);
    if (this.sel.length === 2) {
      const [a, b] = this.sel;
      this.sel = [];
      this.onLinkPick(a, b);
    }
    this.root.querySelectorAll('.ecard').forEach((el) => el.classList.toggle('sel', this.sel.includes(el.dataset.id)));
  }

  drawLinks() {
    if (!this.svg || !this.board) return;
    const svg = this.svg;
    svg.textContent = '';
    const br = this.board.getBoundingClientRect();
    if (!br.width) return;
    svg.setAttribute('viewBox', `0 0 ${br.width} ${this.board.scrollHeight}`);
    svg.style.height = this.board.scrollHeight + 'px';
    for (const [a, b] of this.links) {
      const ea = this.board.querySelector(`.ecard[data-id="${a}"]`);
      const eb = this.board.querySelector(`.ecard[data-id="${b}"]`);
      if (!ea || !eb) continue;
      const ra = ea.getBoundingClientRect(), rb = eb.getBoundingClientRect();
      const x1 = ra.left - br.left + ra.width / 2, y1 = ra.top - br.top + 2;
      const x2 = rb.left - br.left + rb.width / 2, y2 = rb.top - br.top + 2;
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const mx = (x1 + x2) / 2, my = Math.max(y1, y2) + 40;
      p.setAttribute('d', `M${x1},${y1} Q${mx},${my} ${x2},${y2}`);
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', '#d3223f');
      p.setAttribute('stroke-width', '2.5');
      p.setAttribute('stroke-linecap', 'round');
      p.style.filter = 'drop-shadow(0 2px 2px rgba(0,0,0,.5))';
      svg.appendChild(p);
    }
  }
}

export function renderCodex(root, cards, unlocked) {
  root.textContent = '';
  const wrap = document.createElement('div');
  wrap.className = 'codex';
  for (const c of cards) {
    const open = unlocked.includes(c.id);
    const d = document.createElement('div');
    d.className = 'ccard' + (open ? '' : ' locked');
    const k = document.createElement('div'); k.className = 'k'; k.textContent = open ? c.kind : '잠김';
    const h = document.createElement('h4'); h.textContent = open ? c.title : '??????';
    d.append(k, h);
    if (open) {
      const l = document.createElement('div'); l.className = 'l'; l.textContent = c.line;
      const p = document.createElement('p'); p.textContent = c.body;
      d.append(l, p);
      for (const ln of c.links || []) {
        const a = document.createElement('a');
        a.href = ln.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = '↗ ' + ln.label;
        d.appendChild(a);
      }
    } else {
      const p = document.createElement('p'); p.textContent = '사건을 해결하면 열린다.';
      d.appendChild(p);
    }
    wrap.appendChild(d);
  }
  root.appendChild(wrap);
}
