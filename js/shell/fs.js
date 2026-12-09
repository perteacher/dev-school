// 가상 파일 시스템. 사건 데이터의 { "경로": 내용 } 지도를 나무 구조로 바꾼다.
// 그래픽·DOM에 의존하지 않아서 node에서도 그대로 테스트할 수 있다.

const DEF_TIME = 'Dec  8 09:00';

function mkDir(meta = {}) {
  return { type: 'd', children: new Map(), mode: meta.mode || 'drwxr-xr-x', owner: meta.owner || 'root', group: meta.group || meta.owner || 'root', mtime: meta.mtime || DEF_TIME };
}
function mkFile(content, meta = {}) {
  return { type: 'f', content: String(content), mode: meta.mode || '-rw-r--r--', owner: meta.owner || 'root', group: meta.group || meta.owner || 'root', mtime: meta.mtime || DEF_TIME };
}

export function splitPath(p) {
  return p.split('/').filter(Boolean);
}

export class VFS {
  constructor(spec = {}) {
    this.root = mkDir();
    for (const [path, value] of Object.entries(spec)) this.put(path, value);
  }

  // 경로에 파일이나 폴더를 넣는다. 중간 폴더는 자동으로 만든다.
  put(path, value) {
    const parts = splitPath(path);
    const isDir = value === null || (typeof value === 'object' && value.dir);
    let node = this.root;
    for (let i = 0; i < parts.length; i++) {
      const last = i === parts.length - 1;
      const name = parts[i];
      if (last) {
        if (isDir) {
          if (!node.children.has(name)) node.children.set(name, mkDir(typeof value === 'object' && value ? value : {}));
        } else if (typeof value === 'string') {
          node.children.set(name, mkFile(value));
        } else {
          node.children.set(name, mkFile(value.content || '', value));
        }
      } else {
        if (!node.children.has(name)) node.children.set(name, mkDir());
        node = node.children.get(name);
        if (node.type !== 'd') throw new Error('not a directory: ' + name);
      }
    }
  }

  // 사용자가 친 경로를 절대 경로로 바꾼다. ~, ., .. 을 처리한다.
  resolve(input, cwd, home) {
    let p = input == null || input === '' ? cwd : String(input);
    if (p === '~') p = home;
    else if (p.startsWith('~/')) p = home + p.slice(1);
    const base = p.startsWith('/') ? [] : splitPath(cwd);
    for (const part of splitPath(p)) {
      if (part === '.') continue;
      if (part === '..') base.pop();
      else base.push(part);
    }
    return '/' + base.join('/');
  }

  get(abs) {
    let node = this.root;
    for (const part of splitPath(abs)) {
      if (node.type !== 'd' || !node.children.has(part)) return null;
      node = node.children.get(part);
    }
    return node;
  }

  isDir(abs) { const n = this.get(abs); return !!n && n.type === 'd'; }
  isFile(abs) { const n = this.get(abs); return !!n && n.type === 'f'; }

  list(abs) {
    const n = this.get(abs);
    if (!n || n.type !== 'd') return [];
    return [...n.children.keys()].sort((a, b) => a.replace(/^\./, '').localeCompare(b.replace(/^\./, '')));
  }

  // 폴더 아래 모든 파일·폴더를 깊이 우선으로 돈다 (find, grep -r 용).
  walk(abs, fn, rel = abs) {
    const n = this.get(abs);
    if (!n) return;
    fn(abs, n);
    if (n.type === 'd') {
      for (const name of this.list(abs)) this.walk(abs === '/' ? '/' + name : abs + '/' + name, fn);
    }
  }

  size(node) {
    if (node.type === 'd') return 4096;
    return new TextEncoder().encode(node.content).length;
  }
}
