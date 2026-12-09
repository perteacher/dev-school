// 3D 관제실: 절차적으로 만든 로우폴리 방. 그림 파일 없이 도형과 캔버스 텍스처만 쓴다.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const GlitchShader = {
  uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float amount; uniform float time; varying vec2 vUv;
    float rnd(vec2 c){ return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      if (amount > 0.001) {
        float band = step(1.0 - amount * 0.35, rnd(vec2(floor(uv.y * 38.0), floor(time * 24.0))));
        uv.x += band * (rnd(vec2(time, floor(uv.y * 38.0))) - 0.5) * 0.09 * amount;
      }
      float s = 0.007 * amount;
      vec4 c = vec4(texture2D(tDiffuse, uv + vec2(s, 0.0)).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - vec2(s, 0.0)).b, 1.0);
      c.rgb += (rnd(uv * (time + 1.0)) - 0.5) * 0.1 * amount;
      gl_FragColor = c;
    }`,
};

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const MONO = '"D2Coding", "Consolas", "Menlo", monospace';

const VIEWS = {
  title: { pos: [3.4, 2.4, 3.9], tgt: [-0.3, 1.2, -2.0] },
  overview: { pos: [1.55, 1.95, 2.3], tgt: [-0.1, 1.05, -2.7] },
  desk: { pos: [0.3, 1.42, -0.55], tgt: [0, 1.1, -2.85] },
  board: { pos: [2.0, 1.6, -0.2], tgt: [4.9, 1.55, -0.7] },
  shelf: { pos: [-2.2, 1.55, 0.6], tgt: [-4.9, 1.3, -1.0] },
  rack: { pos: [2.0, 1.45, -0.9], tgt: [3.6, 1.15, -3.1] },
};

export function createRoom(canvas, { quality = null } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    return null;
  }
  const gl = renderer.getContext();
  let gpu = '';
  try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); if (ext) gpu = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)); } catch (e) { /* 정보 없음 */ }
  const software = /swiftshader|llvmpipe|software|basic render/i.test(gpu);

  renderer.info.autoReset = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05080f);
  scene.fog = new THREE.Fog(0x05080f, 9, 18);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 40);
  camera.position.set(...VIEWS.title.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(...VIEWS.title.tgt);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.rotateSpeed = 0.45;
  controls.zoomSpeed = 0.6;
  controls.minDistance = 1.0;
  controls.maxDistance = 6.5;
  controls.minPolarAngle = 0.55;
  controls.maxPolarAngle = 1.62;

  // ── 재질 도우미 ──
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...o });
  const box = (w, hh, d, mat, x, y, z, parent = scene, cast = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, d), mat);
    m.position.set(x, y, z);
    m.castShadow = cast; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const canvasTex = (w, hh, draw) => {
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    const ctx = c.getContext('2d'); draw(ctx, w, hh);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };

  // ── 방 ──
  const floorTex = canvasTex(512, 512, (x, w) => {
    const n = 8, s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const v = (i + j) % 2 ? 46 : 38;
      x.fillStyle = `rgb(${v},${v + 4},${v + 12})`; x.fillRect(i * s, j * s, s, s);
      x.strokeStyle = 'rgba(0,0,0,.35)'; x.strokeRect(i * s + 0.5, j * s + 0.5, s - 1, s - 1);
    }
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping; floorTex.repeat.set(3, 2.5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 8), std(0xffffff, { map: floorTex, roughness: 0.55 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

  const wallTex = canvasTex(512, 256, (x, w, hh) => {
    x.fillStyle = '#2b3446'; x.fillRect(0, 0, w, hh);
    x.fillStyle = '#222a39'; x.fillRect(0, hh * 0.68, w, hh * 0.32);
    x.fillStyle = '#3a4660'; x.fillRect(0, hh * 0.665, w, 4);
  });
  wallTex.wrapS = THREE.RepeatWrapping; wallTex.repeat.set(3, 1);
  const wallMat = std(0xffffff, { map: wallTex, roughness: 0.9 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.2), wallMat); back.position.set(0, 1.6, -4); back.receiveShadow = true; scene.add(back);
  const leftW = new THREE.Mesh(new THREE.PlaneGeometry(8, 3.2), wallMat); leftW.rotation.y = Math.PI / 2; leftW.position.set(-5, 1.6, 0); leftW.receiveShadow = true; scene.add(leftW);
  const rightW = new THREE.Mesh(new THREE.PlaneGeometry(8, 3.2), wallMat); rightW.rotation.y = -Math.PI / 2; rightW.position.set(5, 1.6, 0); rightW.receiveShadow = true; scene.add(rightW);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(10, 8), std(0x1a2030)); ceil.rotation.x = Math.PI / 2; ceil.position.y = 3.2; scene.add(ceil);

  // 천장 형광등
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x222833, emissive: 0xeaf3ff, emissiveIntensity: 1.2 });
  for (const z of [-2.2, 0.6]) box(2.4, 0.04, 0.3, panelMat, 0, 3.17, z, scene, false);

  // ── 창문과 하늘 ──
  const skyCanvas = document.createElement('canvas'); skyCanvas.width = 512; skyCanvas.height = 320;
  const skyTex = new THREE.CanvasTexture(skyCanvas); skyTex.colorSpace = THREE.SRGBColorSpace;
  function drawSky(time) {
    const x = skyCanvas.getContext('2d'), w = 512, hh = 320;
    const g = x.createLinearGradient(0, 0, 0, hh);
    if (time === 'night') { g.addColorStop(0, '#040714'); g.addColorStop(1, '#16213f'); }
    else { g.addColorStop(0, '#5fa8e8'); g.addColorStop(1, '#d6ecff'); }
    x.fillStyle = g; x.fillRect(0, 0, w, hh);
    let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    if (time === 'night') {
      for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(255,255,255,${0.3 + r() * 0.7})`; x.fillRect(r() * w, r() * hh * 0.6, 1.5, 1.5); }
      x.fillStyle = '#f4f1dc'; x.beginPath(); x.arc(400, 70, 22, 0, Math.PI * 2); x.fill();
      x.fillStyle = '#16213f'; x.beginPath(); x.arc(410, 64, 20, 0, Math.PI * 2); x.fill();
    } else {
      x.fillStyle = 'rgba(255,255,255,.85)';
      for (let i = 0; i < 5; i++) { const cx = r() * w, cy = 40 + r() * 80; for (let k = 0; k < 5; k++) { x.beginPath(); x.ellipse(cx + k * 18, cy + (k % 2) * 6, 24, 12, 0, 0, Math.PI * 2); x.fill(); } }
    }
    // 학교 건물과 산 실루엣
    x.fillStyle = time === 'night' ? '#0b1224' : '#7f9cb8';
    x.beginPath(); x.moveTo(0, 230); for (let i = 0; i <= 8; i++) x.lineTo(i * 64, 200 + Math.sin(i * 1.7) * 26); x.lineTo(w, hh); x.lineTo(0, hh); x.fill();
    x.fillStyle = time === 'night' ? '#0f182d' : '#c9b9a2';
    x.fillRect(60, 210, 300, 110); x.fillRect(180, 180, 60, 30);
    for (let i = 0; i < 9; i++) for (let j = 0; j < 3; j++) {
      const lit = time === 'night' ? r() < 0.22 : true;
      x.fillStyle = time === 'night' ? (lit ? '#ffcf73' : '#18223a') : '#7aa2c2';
      x.fillRect(75 + i * 31, 222 + j * 30, 18, 16);
    }
    skyTex.needsUpdate = true;
  }
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5), new THREE.MeshBasicMaterial({ map: skyTex }));
  sky.position.set(-3.0, 1.78, -3.98); scene.add(sky);
  const frameMat = std(0xcfd6e2, { roughness: 0.5 });
  box(2.56, 0.08, 0.1, frameMat, -3.0, 2.56, -3.95); box(2.56, 0.08, 0.1, frameMat, -3.0, 1.0, -3.95);
  box(0.08, 1.6, 0.1, frameMat, -4.24, 1.78, -3.95); box(0.08, 1.6, 0.1, frameMat, -1.76, 1.78, -3.95); box(0.05, 1.5, 0.06, frameMat, -3.0, 1.78, -3.94);
  box(2.7, 0.05, 0.25, frameMat, -3.0, 0.96, -3.86);

  // ── 책상과 모니터 ──
  const deskMat = std(0x6b5641, { roughness: 0.65 });
  const metal = std(0x30384a, { metalness: 0.6, roughness: 0.4 });
  box(3.0, 0.06, 0.95, deskMat, 0, 0.76, -2.6);
  for (const x of [-1.42, 1.42]) box(0.06, 0.74, 0.85, metal, x, 0.37, -2.6);
  box(2.8, 0.4, 0.03, metal, 0, 0.5, -3.02);

  const SCR = { w: quality === 'low' ? 512 : 1024, h: quality === 'low' ? 288 : 576 };
  const screens = {};
  function makeMonitor(name, x, ry) {
    const g = new THREE.Group(); g.position.set(x, 0.79, -2.84); g.rotation.y = ry; scene.add(g);
    box(0.08, 0.02, 0.22, metal, 0, 0.0, 0.02, g); box(0.04, 0.22, 0.04, metal, 0, 0.12, 0, g);
    box(0.98, 0.6, 0.04, std(0x0d1018, { roughness: 0.3, metalness: 0.4 }), 0, 0.5, 0.0, g);
    const c = document.createElement('canvas'); c.width = SCR.w; c.height = SCR.h;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.52), new THREE.MeshBasicMaterial({ map: tex }));
    scr.position.set(0, 0.5, 0.021); scr.userData.pick = name; g.add(scr);
    screens[name] = { c, ctx: c.getContext('2d'), tex, mesh: scr };
    return g;
  }
  makeMonitor('chat', -1.0, 0.32);
  makeMonitor('terminal', 0, 0);
  makeMonitor('code', 1.0, -0.32);
  box(0.7, 0.025, 0.22, std(0x1b202c), 0, 0.8, -2.35);
  box(0.09, 0.025, 0.13, std(0x1b202c), 0.52, 0.8, -2.33);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 16), std(0xe8e2d4)); mug.position.set(0.78, 0.84, -2.35); mug.castShadow = true; scene.add(mug);
  const monLight = new THREE.PointLight(0x7fc8ff, 1.6, 4.5, 2); monLight.position.set(0, 1.2, -2.3); scene.add(monLight);

  // 의자
  const chairMat = std(0x1f2a3d);
  const chair = new THREE.Group(); chair.position.set(0.15, 0, -1.65); chair.rotation.y = 0.25; scene.add(chair);
  box(0.5, 0.07, 0.5, chairMat, 0, 0.47, 0, chair); box(0.5, 0.55, 0.06, chairMat, 0, 0.8, 0.24, chair);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 8), metal); post.position.y = 0.22; chair.add(post);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 5), metal); base.position.y = 0.03; chair.add(base);

  // 블루랜턴 (동아리 등불)
  const lantern = new THREE.Group(); lantern.position.set(-1.25, 0.79, -2.42); scene.add(lantern);
  const lanternGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0x0a1a2a, emissive: 0x3cb8ff, emissiveIntensity: 2.2 }));
  lanternGlass.position.y = 0.12; lanternGlass.userData.pick = 'lantern'; lantern.add(lanternGlass);
  box(0.18, 0.03, 0.18, metal, 0, 0.02, 0, lantern); box(0.18, 0.03, 0.18, metal, 0, 0.215, 0, lantern);
  const lanternLight = new THREE.PointLight(0x46b8ff, 2.2, 3.5, 2); lanternLight.position.set(0, 0.15, 0.05); lantern.add(lanternLight);

  // ── 서버 랙 ──
  const rack = new THREE.Group(); rack.position.set(3.6, 0, -3.15); scene.add(rack);
  const rackBody = box(0.72, 2.0, 0.9, std(0x141922, { metalness: 0.5, roughness: 0.45 }), 0, 1.0, 0, rack);
  rackBody.userData.pick = 'rack';
  for (let i = 0; i < 12; i++) box(0.64, 0.12, 0.02, std(0x222a38, { metalness: 0.5 }), 0, 0.2 + i * 0.145, 0.451, rack, false).userData.pick = 'rack';
  const LED_N = 12 * 6;
  const leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.022, 0.022, 0.01), new THREE.MeshBasicMaterial({ color: 0xffffff }), LED_N);
  const m4 = new THREE.Matrix4(); const ledCol = new THREE.Color();
  for (let i = 0; i < 12; i++) for (let j = 0; j < 6; j++) {
    m4.makeTranslation(0.16 + j * 0.035, 0.2 + i * 0.145, 0.465); leds.setMatrixAt(i * 6 + j, m4);
    leds.setColorAt(i * 6 + j, ledCol.set(0x2aff9a));
  }
  leds.userData.pick = 'rack'; rack.add(leds);
  const ledState = new Float32Array(LED_N).map(() => Math.random());

  // ── 증거 코르크보드 (오른쪽 벽) ──
  const board = new THREE.Group(); board.position.set(4.97, 1.55, -0.7); board.rotation.y = -Math.PI / 2; scene.add(board);
  const corkTex = canvasTex(256, 160, (x, w, hh) => {
    x.fillStyle = '#7a5a36'; x.fillRect(0, 0, w, hh);
    for (let i = 0; i < 1600; i++) { x.fillStyle = `rgba(${40 + Math.random() * 60},${25 + Math.random() * 40},10,.35)`; x.fillRect(Math.random() * w, Math.random() * hh, 2, 2); }
  });
  const cork = box(2.1, 1.3, 0.05, std(0xffffff, { map: corkTex }), 0, 0, 0, board, false); cork.userData.pick = 'board';
  box(2.2, 0.06, 0.07, deskMat, 0, 0.68, 0, board); box(2.2, 0.06, 0.07, deskMat, 0, -0.68, 0, board);
  const PIN_MAX = 10;
  const paperPos = [];
  for (let i = 0; i < PIN_MAX; i++) paperPos.push([-0.8 + (i % 5) * 0.4, (i < 5 ? 0.3 : -0.25) + ((i * 37) % 5) * 0.02 - 0.04]);
  const papers = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.28, 0.2), std(0xf1e6c8, { roughness: 0.9, side: THREE.DoubleSide }), PIN_MAX);
  paperPos.forEach(([px, py], i) => { m4.makeRotationZ((((i * 53) % 9) - 4) * 0.02).setPosition(px, py, 0.03); papers.setMatrixAt(i, m4); });
  papers.count = 0; papers.userData.pick = 'board'; board.add(papers);
  const stringMat = new THREE.LineBasicMaterial({ color: 0xff2a4a });
  const stringGeo = new THREE.BufferGeometry(); stringGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6 * 2 * 3), 3));
  const strings = new THREE.LineSegments(stringGeo, stringMat); strings.position.z = 0.035; board.add(strings);
  stringGeo.setDrawRange(0, 0);

  // ── 책장 (왼쪽 벽) ──
  const shelf = new THREE.Group(); shelf.position.set(-4.78, 0, -1.0); shelf.rotation.y = Math.PI / 2; scene.add(shelf);
  const shelfMat = std(0x4d3b2a);
  box(1.8, 2.0, 0.04, shelfMat, 0, 1.0, -0.2, shelf).userData.pick = 'shelf';
  for (const x of [-0.9, 0.9]) box(0.04, 2.0, 0.4, shelfMat, x, 1.0, 0, shelf);
  for (let i = 0; i < 5; i++) box(1.8, 0.035, 0.4, shelfMat, 0, 0.05 + i * 0.47, 0, shelf).userData.pick = 'shelf';
  const BOOKS = 64;
  const books = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), std(0xffffff, { roughness: 0.7 }), BOOKS);
  const bookCols = [0x2d5d8a, 0x8a2d3b, 0x2e7a55, 0xc79a3c, 0x4b3f8a, 0x9aa4b5, 0x1f3550];
  let bi = 0; const qt = new THREE.Quaternion(); const sc = new THREE.Vector3(); const ps = new THREE.Vector3();
  for (let row = 0; row < 4 && bi < BOOKS; row++) {
    let x = -0.85;
    while (x < 0.8 && bi < BOOKS) {
      const w = 0.035 + ((bi * 13) % 5) * 0.008, hh = 0.26 + ((bi * 7) % 6) * 0.025;
      sc.set(w, hh, 0.26); ps.set(x + w / 2, 0.07 + row * 0.47 + hh / 2, 0.02);
      const tilt = bi % 11 === 0 ? 0.18 : 0;
      qt.setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt);
      m4.compose(ps, qt, sc); books.setMatrixAt(bi, m4); books.setColorAt(bi, ledCol.set(bookCols[(bi * 5) % bookCols.length]));
      x += w + 0.006 + (tilt ? 0.05 : 0); bi++;
    }
  }
  books.count = bi; books.castShadow = true; books.userData.pick = 'shelf'; shelf.add(books);

  // ── 네트워크 홀로그램 (사건 지도) ──
  const holo = new THREE.Group(); holo.position.set(-2.55, 0, -2.55); scene.add(holo);
  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.9, 6), metal); ped.position.y = 0.45; ped.castShadow = true; ped.userData.pick = 'holo'; holo.add(ped);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 6, 32), new THREE.MeshBasicMaterial({ color: 0x4cc3ff })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.91; holo.add(ring);
  const holoTop = new THREE.Group(); holoTop.position.y = 1.35; holo.add(holoTop);
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.28, 1)), new THREE.LineBasicMaterial({ color: 0x4cc3ff, transparent: true, opacity: 0.35 }));
  holoTop.add(wire);
  const nodeGeo = new THREE.SphereGeometry(0.035, 10, 8);
  const holoNodes = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const n = new THREE.Mesh(nodeGeo, new THREE.MeshBasicMaterial({ color: 0x2a3550 }));
    n.position.set(Math.cos(a) * 0.4, Math.sin(a * 2) * 0.06, Math.sin(a) * 0.4); n.userData.pick = 'holo';
    holoTop.add(n); holoNodes.push(n);
  }
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.07), new THREE.MeshBasicMaterial({ color: 0xff3b6b })); core.userData.pick = 'holo'; holoTop.add(core);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.2, 0.5, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0x4cc3ff, transparent: true, opacity: 0.06, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.position.y = 1.15; holo.add(beam);
  const hitHolo = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); hitHolo.position.y = 1.35; hitHolo.userData.pick = 'holo'; holo.add(hitHolo);

  // ── 경보등 ──
  const alarmG = new THREE.Group(); alarmG.position.set(2.6, 2.95, -3.9); scene.add(alarmG);
  const alarmMat = new THREE.MeshStandardMaterial({ color: 0x3a0a12, emissive: 0xff1e46, emissiveIntensity: 0.15 });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), alarmMat); dome.rotation.x = Math.PI / 2; alarmG.add(dome);
  const alarmLight = new THREE.SpotLight(0xff1e46, 0, 9, 0.5, 0.6, 1.5); alarmLight.position.set(0, -0.05, 0.1); alarmG.add(alarmLight); alarmG.add(alarmLight.target);

  // 동아리 현수막
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.5), new THREE.MeshStandardMaterial({ roughness: 0.9, map: canvasTex(760, 200, (x, w, hh) => {
    x.fillStyle = '#0d2238'; x.fillRect(0, 0, w, hh); x.strokeStyle = '#4cc3ff'; x.lineWidth = 6; x.strokeRect(8, 8, w - 16, hh - 16);
    x.fillStyle = '#4cc3ff'; x.font = 'bold 64px "Pretendard Variable", "Malgun Gothic", sans-serif'; x.textAlign = 'center'; x.fillText('BLUE LANTERN', w / 2, 92);
    x.fillStyle = '#cfe6ff'; x.font = '36px "Pretendard Variable", "Malgun Gothic", sans-serif'; x.fillText('한빛중 정보보호 동아리 · 블루랜턴', w / 2, 160);
  }) }));
  banner.position.set(1.3, 2.45, -3.98); scene.add(banner);

  // 먼지 (창문 빛)
  const DUST = 260;
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) { dustPos[i * 3] = -4 + Math.random() * 3; dustPos[i * 3 + 1] = 0.3 + Math.random() * 2.6; dustPos[i * 3 + 2] = -3.8 + Math.random() * 3.4; }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xfff3d6, size: 0.012, transparent: true, opacity: 0.5, depthWrite: false }));
  scene.add(dust);

  // ── 빛 ──
  const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x1a1410, 0.5); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d6, 2.0);
  sun.position.set(-6, 5, -7); sun.target.position.set(0, 0, -1); scene.add(sun); scene.add(sun.target);
  sun.castShadow = true; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 5, bottom: -4, near: 1, far: 20 });
  const fill = new THREE.PointLight(0xffe2b8, 1.2, 8, 2); fill.position.set(0, 2.9, -0.8); scene.add(fill);

  // ── 화면 그리기 ──
  let screenData = { term: [], code: null, chat: [], title: '' };
  let screensDirty = true, nullFlashT = 0;
  function drawScreens() {
    const W = SCR.w, H = SCR.h, k = W / 1024;
    { // 터미널
      const { ctx: x, tex } = screens.terminal;
      x.fillStyle = '#03070c'; x.fillRect(0, 0, W, H);
      x.font = `${Math.round(22 * k)}px ${MONO}`; x.textBaseline = 'top';
      const lines = screenData.term.slice(-19);
      lines.forEach((ln, i) => {
        x.fillStyle = /목표 달성/.test(ln) ? '#46e3a0' : /^student@hanbit/.test(ln) ? '#7ee2a8' : /error|No such|not found|틀|−/.test(ln) ? '#ff8aa5' : '#cfe0f5';
        x.fillText(ln.slice(0, 74), 18 * k, (14 + i * 29) * k);
      });
      tex.needsUpdate = true;
    }
    { // 코드
      const { ctx: x, tex } = screens.code;
      x.fillStyle = '#0a0f1a'; x.fillRect(0, 0, W, H);
      x.font = `${Math.round(19 * k)}px ${MONO}`; x.textBaseline = 'top';
      if (screenData.code) {
        x.fillStyle = '#4cc3ff'; x.fillText(screenData.code.path, 16 * k, 12 * k);
        screenData.code.lines.slice(0, 20).forEach((ln, i) => {
          x.fillStyle = '#4a5875'; x.fillText(String(i + 1).padStart(2), 16 * k, (48 + i * 26) * k);
          x.fillStyle = /innerHTML|eval|href/.test(ln) ? '#ff9db2' : /^\s*\/\//.test(ln) ? '#637190' : '#c9d6ee';
          x.fillText(ln.slice(0, 64), 60 * k, (48 + i * 26) * k);
        });
      } else {
        x.fillStyle = '#1e2a40'; for (let i = 0; i < 16; i++) x.fillRect(60 * k, (40 + i * 30) * k, (120 + ((i * 97) % 420)) * k, 12 * k);
        x.fillStyle = '#56627a'; x.font = `${Math.round(24 * k)}px ${MONO}`; x.fillText('open code <파일>', 300 * k, 260 * k);
      }
      tex.needsUpdate = true;
    }
    { // 메신저
      const { ctx: x, tex } = screens.chat;
      x.fillStyle = nullFlashT > 0 ? '#1a0309' : '#08101d'; x.fillRect(0, 0, W, H);
      x.fillStyle = '#4cc3ff'; x.font = `bold ${Math.round(26 * k)}px ${MONO}`; x.textBaseline = 'top'; x.fillText('BLUE LANTERN · 관제 메신저', 20 * k, 16 * k);
      x.font = `${Math.round(20 * k)}px "Pretendard Variable", "Malgun Gothic", sans-serif`;
      let y = 66;
      for (const m of screenData.chat.slice(-5)) {
        x.fillStyle = m.from === 'NULL' ? '#ff3b6b' : '#ffb84d'; x.fillText(m.from || 'system', 20 * k, y * k);
        x.fillStyle = m.from === 'NULL' ? '#ffd3de' : '#c9d6ee';
        x.fillText(m.text.slice(0, 40) + (m.text.length > 40 ? '…' : ''), 20 * k, (y + 26) * k);
        y += 90;
      }
      if (nullFlashT > 0) { x.fillStyle = 'rgba(255,59,107,.9)'; x.font = `bold ${Math.round(120 * k)}px ${MONO}`; x.fillText('NULL', 330 * k, 210 * k); }
      tex.needsUpdate = true;
    }
  }

  // ── 품질 ──
  let q = quality || (software ? 'low' : 'high');
  let composer = null, bloom = null, glitchPass = null;
  function applyQuality() {
    const dpr = window.devicePixelRatio || 1;
    renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 2) : q === 'mid' ? Math.min(dpr, 1.25) : 1);
    renderer.shadowMap.enabled = q !== 'low';
    sun.shadow.mapSize.set(q === 'high' ? 4096 : 1024, q === 'high' ? 4096 : 1024);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    scene.traverse((o) => { if (o.material && o.material.needsUpdate !== undefined) o.material.needsUpdate = true; });
    dust.visible = q !== 'low';
    if (composer) { composer.dispose && composer.dispose(); composer = null; }
    if (q !== 'low') {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.45, 0.82);
      composer.addPass(bloom);
      glitchPass = new ShaderPass(GlitchShader);
      composer.addPass(glitchPass);
      composer.addPass(new OutputPass());
    } else { bloom = null; glitchPass = null; }
    resize();
  }

  // ── 크기 · 화면 중심 ──
  let vp = null; // 패널 사이 빈 영역 (CSS px)
  function resize() {
    const w = window.innerWidth, hh = window.innerHeight;
    renderer.setSize(w, hh, false);
    if (composer) composer.setSize(w, hh);
    camera.aspect = w / hh;
    if (vp) {
      const cx = vp.x + vp.w / 2, cy = vp.y + vp.h / 2;
      camera.setViewOffset(w, hh, w / 2 - cx, hh / 2 - cy, w, hh);
    } else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  // ── 집기 (클릭) ──
  const pickables = [];
  scene.traverse((o) => { if (o.userData.pick) pickables.push(o); });
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let onPickFn = () => {}, downAt = null, hoverName = null;
  const label = document.createElement('div');
  label.style.cssText = 'position:fixed;z-index:15;pointer-events:none;padding:4px 9px;border-radius:6px;background:rgba(9,14,28,.9);border:1px solid rgba(76,195,255,.45);color:#dfe8f7;font:12px "Pretendard Variable",sans-serif;display:none';
  document.body.appendChild(label);
  const NAMES = { terminal: '터미널', code: '코드 화면', chat: '메신저 화면', board: '증거 보드', shelf: '도감 책장', holo: '사건 지도', rack: '서버 상태', lantern: '블루랜턴' };
  function pickAt(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables, false)[0];
    return hit ? hit.object.userData.pick : null;
  }
  canvas.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', (e) => {
    if (!downAt || titleMode) return;
    const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
    downAt = null;
    if (moved > 5) return;
    const n = pickAt(e);
    if (n) onPickFn(n === 'chat' ? 'terminal' : n);
  });
  let hoverT = 0;
  canvas.addEventListener('pointermove', (e) => {
    if (titleMode) return;
    const now = performance.now(); if (now - hoverT < 50) return; hoverT = now;
    hoverName = pickAt(e);
    canvas.style.cursor = hoverName ? 'pointer' : 'grab';
    if (hoverName) { label.textContent = NAMES[hoverName] || hoverName; label.style.left = e.clientX + 14 + 'px'; label.style.top = e.clientY + 12 + 'px'; label.style.display = 'block'; }
    else label.style.display = 'none';
  });
  canvas.addEventListener('pointerleave', () => { label.style.display = 'none'; });

  // ── 카메라 이동 ──
  let fly = null;
  function flyTo(name, dur = 1.3) {
    const v = VIEWS[name]; if (!v) return;
    fly = { t: 0, dur, p0: camera.position.clone(), t0: controls.target.clone(), p1: new THREE.Vector3(...v.pos), t1: new THREE.Vector3(...v.tgt) };
  }

  // ── 상태 ──
  let titleMode = true, time = 'night', glitchAmt = 0, glitchUntil = 0, alarmUntil = 0, celebrateT = 0, typePulseT = 0;
  let progress = 0, progressMax = 5;
  function setTime(t) {
    time = t;
    drawSky(t);
    const night = t === 'night';
    sun.color.set(night ? 0x8fa8ff : 0xfff0d6); sun.intensity = night ? 0.35 : 2.2;
    hemi.intensity = night ? 0.12 : 0.55;
    panelMat.emissiveIntensity = night ? 0.0 : 1.2;
    fill.intensity = night ? 0.0 : 1.4;
    monLight.intensity = night ? 2.4 : 1.2;
    lanternLight.intensity = night ? 3.0 : 1.2;
    scene.background.set(night ? 0x03050b : 0x0a0f1a);
    dust.material.opacity = night ? 0.15 : 0.5;
    if (bloom) bloom.strength = night ? 0.7 : 0.45;
  }
  function setProgress(n, max) {
    progress = n; progressMax = max;
    holoNodes.forEach((node, i) => node.material.color.set(i < n ? 0x46e3a0 : i === n ? 0x4cc3ff : 0x2a3550));
  }
  function setPins(nClues, nLinks) {
    papers.count = Math.min(PIN_MAX, nClues);
    const arr = stringGeo.attributes.position.array;
    const L = Math.min(6, nLinks, Math.max(0, papers.count - 1));
    for (let i = 0; i < L; i++) {
      const a = paperPos[i * 2 % papers.count], b = paperPos[(i * 2 + 1) % papers.count];
      arr.set([a[0], a[1] + 0.08, 0, b[0], b[1] + 0.08, 0], i * 6);
    }
    stringGeo.attributes.position.needsUpdate = true;
    stringGeo.setDrawRange(0, L * 2);
  }

  // ── 루프 (고정 타임스텝) ──
  const STEP = 1 / 60;
  let acc = 0, last = performance.now(), simT = 0, ledT = 0, screenT = 0;
  let fpsFrames = 0, fpsT = performance.now(), fps = 60, fpsLog = [];
  let autoChecks = quality ? 99 : 0;
  function update(dt) {
    simT += dt;
    if (fly) {
      fly.t += dt / fly.dur; const k = ease(Math.min(1, fly.t));
      camera.position.lerpVectors(fly.p0, fly.p1, k); controls.target.lerpVectors(fly.t0, fly.t1, k);
      if (fly.t >= 1) fly = null;
    }
    if (titleMode && !fly) {
      const a = simT * 0.05;
      camera.position.set(Math.sin(a) * 1.2 + 2.2, 2.3 + Math.sin(simT * 0.2) * 0.08, 3.6 + Math.cos(a) * 0.4);
      controls.target.set(-0.3, 1.2, -2.0);
    }
    holoTop.rotation.y += dt * 0.35;
    wire.rotation.x += dt * 0.1;
    core.rotation.y -= dt * 1.2;
    core.scale.setScalar(1 + Math.sin(simT * 3) * 0.12);
    ledT += dt;
    if (ledT > 0.09) {
      ledT = 0;
      const busy = typePulseT > 0 ? 0.55 : 0.12;
      for (let i = 0; i < LED_N; i++) {
        if (Math.random() < busy) ledState[i] = Math.random();
        const alarm = alarmUntil > performance.now();
        const c = i % 6 === 5 ? (alarm ? 0xff1e46 : 0xffb84d) : ledState[i] > 0.35 ? 0x2aff9a : 0x0b3322;
        leds.setColorAt(i, ledCol.set(c));
      }
      leds.instanceColor.needsUpdate = true;
    }
    typePulseT = Math.max(0, typePulseT - dt);
    const pos = dustGeo.attributes.position.array;
    if (dust.visible) {
      for (let i = 0; i < DUST; i++) { pos[i * 3 + 1] += Math.sin(simT + i) * 0.0006; pos[i * 3] += 0.0004; if (pos[i * 3] > -1) pos[i * 3] = -4; }
      dustGeo.attributes.position.needsUpdate = true;
    }
    const now = performance.now();
    if (alarmUntil > now) {
      alarmLight.intensity = 30; alarmMat.emissiveIntensity = 3 + Math.sin(simT * 20) * 1.5;
      alarmLight.target.position.set(Math.sin(simT * 7) * 3, -2.5, Math.cos(simT * 7) * 3 + 2);
    } else { alarmLight.intensity = 0; alarmMat.emissiveIntensity = 0.15; }
    if (celebrateT > 0) { celebrateT -= dt; lanternGlass.material.emissive.setHSL(0.38 + Math.sin(simT * 6) * 0.05, 0.9, 0.55); if (celebrateT <= 0) lanternGlass.material.emissive.set(0x3cb8ff); }
    if (nullFlashT > 0) { nullFlashT -= dt; if (nullFlashT <= 0) screensDirty = true; }
    glitchAmt = glitchUntil > now ? Math.max(glitchAmt * 0.97, 0.2) : glitchAmt * 0.85;
    screenT += dt;
    if (screensDirty && screenT > 0.15) { screenT = 0; screensDirty = false; drawScreens(); }
  }
  let running = true;
  document.addEventListener('visibilitychange', () => { running = !document.hidden; last = performance.now(); if (running) requestAnimationFrame(loop); });
  function loop(now) {
    if (!running) return;
    let dt = Math.min(0.25, (now - last) / 1000); last = now;
    acc += dt;
    while (acc >= STEP) { update(STEP); acc -= STEP; }
    controls.update();
    if (glitchPass) { glitchPass.uniforms.amount.value = glitchAmt; glitchPass.uniforms.time.value = simT; glitchPass.enabled = glitchAmt > 0.005; }
    renderer.info.reset();
    if (composer) composer.render(); else renderer.render(scene, camera);
    fpsFrames++;
    if (now - fpsT > 1000) {
      fps = (fpsFrames * 1000) / (now - fpsT); fpsFrames = 0; fpsT = now;
      fpsLog.push(fps);
      // 자동 품질: 처음 몇 초 평균이 낮으면 한 단계씩 내린다
      if (autoChecks < 2 && fpsLog.length >= 4) {
        const avg = fpsLog.slice(-3).reduce((a, b) => a + b, 0) / 3;
        if (avg < 42 && q !== 'low') { q = q === 'high' ? 'mid' : 'low'; applyQuality(); fpsLog = []; autoChecks++; }
        else autoChecks = 99;
      }
    }
    requestAnimationFrame(loop);
  }

  setTime('night');
  setProgress(0, 5);
  applyQuality();
  drawScreens();
  requestAnimationFrame(loop);

  return {
    onPick(fn) { onPickFn = fn; },
    setViewport(r) { vp = r; resize(); },
    titleMode(on) { titleMode = on; controls.enabled = !on; if (!on) flyTo('overview', 1.8); },
    focus(name) { if (!titleMode) flyTo(name); },
    setTime, setProgress, setPins,
    screens(d) { screenData = d; screensDirty = true; },
    alarm(ms = 3000) { alarmUntil = performance.now() + ms; },
    glitch(amount = 0.5, ms = 400) { glitchAmt = Math.max(glitchAmt, amount); glitchUntil = performance.now() + ms; },
    celebrate() { celebrateT = 2.5; },
    nullFlash() { nullFlashT = 1.2; screensDirty = true; },
    typePulse() { typePulseT = 0.6; },
    setQuality(v) { autoChecks = 99; q = v || (software ? 'low' : 'high'); applyQuality(); },
    stats() { return { fps: Math.round(fps), quality: q, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, gpu, software }; },
  };
}

// WebGL 이 없을 때 쓰는 빈 방 (게임은 그대로 돌아간다)
export function stubRoom() {
  const noop = () => {};
  return { onPick: noop, setViewport: noop, titleMode: noop, focus: noop, setTime: noop, setProgress: noop, setPins: noop, screens: noop, alarm: noop, glitch: noop, celebrate: noop, nullFlash: noop, typePulse: noop, setQuality: noop, stats: () => ({ fps: 0, quality: 'none' }) };
}
