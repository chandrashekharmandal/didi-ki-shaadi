import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* =====================================================================
   Coordinates: x = across the 140 ft width (-70 left … +70 right, seen
   from the entrance); d = depth from the front edge (0 … 200 ft).
   World z = -d. 1 unit = 1 ft.
   ===================================================================== */
const $ = s => document.querySelector(s);
const SMALL = matchMedia('(max-width: 700px)').matches;
const COARSE = matchMedia('(pointer: coarse)').matches;
const D = d => -d;
const SITE_DEPTH = 200;
const STORE_KEY = 'dks-layout-v1';

/* ---------- renderer / scene ---------- */
const appEl = $('#app');
const W = () => appEl.clientWidth || innerWidth, H = () => appEl.clientHeight || innerHeight;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, SMALL || COARSE ? 1.5 : 2));
renderer.setSize(W(), H());
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
appEl.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer({ element: $('#labels') });
labelRenderer.setSize(W(), H());

const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.fog = new THREE.Fog(0xe9e2d4, 450, 1500);

const camera = new THREE.PerspectiveCamera(SMALL ? 55 : 42, W() / H(), 0.5, 4000);
// Map-style navigation: drag = move across the site, pinch / scroll = zoom to that point,
// two fingers (or right-drag / Shift+drag) = rotate and tilt.
const controls = new MapControls(camera, renderer.domElement);
controls.enableDamping = true; controls.dampingFactor = .12;
controls.screenSpacePanning = false; controls.zoomToCursor = true;
controls.maxPolarAngle = Math.PI / 2 - 0.06;
controls.minDistance = 8; controls.maxDistance = 750;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W(), H()), 0.15, 0.55, 0.88);
composer.addPass(bloom);
composer.addPass(new OutputPass());
// film look (vignette, gentle contrast, warm grade, grain) — only on while the film plays or exports
const cinePass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 p = vUv - .5;
      c.rgb *= mix(1., smoothstep(.9, .3, length(p * vec2(1., .8))), .5);
      c.rgb = mix(c.rgb, c.rgb * c.rgb * (3. - 2. * c.rgb), .3);
      c.rgb *= vec3(1.04, 1., .94);
      float n = fract(sin(dot(vUv * vec2(1920., 1080.) + fract(time) * 61., vec2(12.9898, 78.233))) * 43758.5453);
      c.rgb += (n - .5) * .03; gl_FragColor = c; }`
});
cinePass.enabled = false; composer.addPass(cinePass);

/* ---------- utilities ---------- */
let seed = 1;
const reseed = s => { seed = 0; for (const ch of String(s)) seed = Math.imul(seed ^ ch.charCodeAt(0), 2654435761); };
const rand = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const rr = (a, b) => a + rand() * (b - a);
const pick = a => a[Math.floor(rand() * a.length)];
const off = (x, z, ry, lx, lz) => [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const std = (c, r = .8, m = 0, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...extra });
const glowMats = [];
const glow = (c, e, base = .6, nightV = 4.5, extra = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, emissive: e, emissiveIntensity: base, roughness: .4, ...extra }); m.userData.day = base; m.userData.night = nightV; glowMats.push(m); return m; };
const M = {
  white: std(0xffffff, .85), ivory: std(0xf7f0e1, .7), gold: std(0xd4af37, .3, .85), silver: std(0xdfe2e6, .2, .9),
  dark: std(0x1c1c22, .45, .2), trunk: std(0x6b4a2f, .95), gloss: std(0xffffff, .12, .15),
  bulb: glow(0xfff1c8, 0xffbf5e, .5), fairy: glow(0x4b7d36, 0xffc46b, 0, 2.6), red: glow(0xb3121f, 0x8a0e1a, 0, .5, { roughness: .85 }), pinkGlow: glow(0xff6fae, 0xff3d9a, .8), cyanGlow: glow(0x9ff3ff, 0x31d6ff, .8),
};

/* ---------- per-item build context: instanced batches ---------- */
const uBox = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
const uCyl = new THREE.CylinderGeometry(1, 1, 1, 18).translate(0, .5, 0);
const uSph = new THREE.SphereGeometry(1, 14, 10);
const uPerson = new THREE.CylinderGeometry(.62, 1, 1, 12).translate(0, .5, 0);
const uSpark = new THREE.OctahedronGeometry(1, 0);
const lathe = pts => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 16);
const uWoman = lathe([[.001, 0], [1, 0], [.97, .05], [.8, .3], [.6, .5], [.46, .62], [.5, .7], [.62, .8], [.67, .87], [.52, .93], [.2, .97], [.16, 1]]);
const uMan = lathe([[.001, 0], [.64, 0], [.64, .04], [.6, .4], [.58, .56], [.62, .7], [.74, .83], [.77, .9], [.56, .95], [.2, .98], [.16, 1]]);
const SHARED = new Set([uBox, uCyl, uSph, uPerson, uSpark, uWoman, uMan]);
const FAB = { red: glow(0xb81422, 0x8a0e1a, 0, .6, { roughness: .9, side: THREE.DoubleSide }) };
const BATCHES = [
  ['floor', uBox, M.white, false], ['box', uBox, M.white, true], ['ivory', uBox, M.ivory, true], ['goldBox', uBox, M.gold, true],
  ['darkBox', uBox, M.dark, true], ['tile', uBox, M.gloss, false], ['cyl', uCyl, M.white, true], ['goldCyl', uCyl, M.gold, true],
  ['darkCyl', uCyl, M.dark, true], ['silverCyl', uCyl, M.silver, true], ['trunk', uCyl, M.trunk, true], ['sph', uSph, M.white, true],
  ['bulb', uSph, M.bulb, false], ['personF', uWoman, M.white, true], ['personM', uMan, M.white, true], ['head', uSph, M.white, true], ['fairy', uSph, M.fairy, false],
  ['redBox', uBox, M.red, true], ['redCyl', uCyl, M.red, true], ['spark', uSpark, M.bulb, false],
];
let cur = null, B = null, S = null, RIB = null;
function beginBuild(group, id) {
  cur = group; reseed(id); B = {};
  for (const [k, geo, m, cast] of BATCHES) B[k] = { geo, m, cast, items: [] };
  S = { tables: 0, seats: 0, chairs: 0, standing: 0, counters: 0, people: 0 }; RIB = {};
}
function endBuild() {
  const o = new THREE.Object3D(), col = new THREE.Color();
  for (const k in B) {
    const b = B[k]; if (!b.items.length) continue;
    const im = new THREE.InstancedMesh(b.geo, b.m, b.items.length);
    const colored = b.items.some(i => i[7] !== null);
    b.items.forEach((it, i) => {
      o.position.set(it[0], it[1], it[2]); o.rotation.set(0, it[3], 0); o.scale.set(it[4], it[5], it[6]);
      o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      if (colored) im.setColorAt(i, col.set(it[7] ?? 0xffffff));
    });
    im.castShadow = b.cast; im.receiveShadow = true; im.frustumCulled = false; im.userData.k = k;
    if (k === 'personF' || k === 'personM' || k === 'head') { im.userData.people = true; im.visible = peopleOn; }
    if (k === 'pool') { im.userData.night = true; im.visible = night; im.raycast = () => {}; im.renderOrder = 2; im.receiveShadow = false; }
    cur.add(im);
  }
  for (const k in RIB) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(RIB[k].pos, 3)); g.setIndex(RIB[k].idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, FAB[k]); m.castShadow = true; cur.add(m);
  }
  const stats = S; cur = B = S = RIB = null; return stats;
}
const pool = (x, z, r, c = 0xffb45a) => put('pool', x, .27, z, 0, r * 2, 1, r * 2, c);
const put = (k, x, y, z, ry = 0, sx = 1, sy = 1, sz = 1, c = null) => B[k].items.push([x, y, z, ry, sx, sy, sz, c]);
const rect = (x0, x1, d0, d1, h, c) => put('floor', (x0 + x1) / 2, 0, D((d0 + d1) / 2), 0, x1 - x0, h, d1 - d0, c);
function mesh(geo, mat, x, y, z) { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; cur.add(m); return m; }

/* ---------- pandal building blocks: fabric, light strings, lanterns ---------- */
const V = (x, y, z) => new THREE.Vector3(x, y, z), DOWN = new THREE.Vector3(0, -1, 0);
// A strip of fabric from A to B that sags in the middle. `side` is the direction of its width
// (default: horizontal, across the run); pass DOWN with cols [0, .5, 1] for a hanging valance.
function ribbon(A, B, { sag = 2, wA = 2, wB = wA, n = 10, side = null, cols = [-1, 0, 1], droop = .35, key = 'red' } = {}) {
  const r = RIB[key] || (RIB[key] = { pos: [], idx: [] });
  const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, w = side || new THREE.Vector3(-dz, 0, dx).normalize();
  const base = r.pos.length / 3;
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 2 * t - 1, bow = 1 - u * u, hw = wA + (wB - wA) * t;
    const cx = A.x + dx * t, cy = A.y + dy * t - sag * bow, cz = A.z + dz * t;
    cols.forEach((s, j) => r.pos.push(cx + w.x * hw * s, cy + w.y * hw * s - (j === 1 ? droop * bow : 0), cz + w.z * hw * s));
  }
  for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const a = base + i * 3 + j, b = a + 3; r.idx.push(a, b, a + 1, a + 1, b, b + 1); }
}
function lights(ax, ay, az, bx, by, bz, sag = 0, step = 1.5, size = .13) {
  const n = Math.max(2, Math.round(Math.hypot(bx - ax, by - ay, bz - az) / step));
  for (let i = 0; i <= n; i++) { const t = i / n, u = 2 * t - 1; put('spark', ax + (bx - ax) * t, ay + (by - ay) * t - sag * (1 - u * u), az + (bz - az) * t, 0, size, size, size); }
}
function strut(a, b, r, mat) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const m = mesh(new THREE.CylinderGeometry(r, r, len, 8), mat, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return m;
}
function lantern(x, y, z, s = 1, chain = 3) {
  put('goldCyl', x, y + 1.3 * s, z, 0, .04, chain, .04); put('goldCyl', x, y + .95 * s, z, 0, .28 * s, .4 * s, .28 * s);
  put('bulb', x, y + .1 * s, z, 0, .6 * s, .9 * s, .6 * s); put('goldCyl', x, y - .95 * s, z, 0, .3 * s, .2 * s, .3 * s);
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283; put('goldCyl', x + Math.cos(a) * .58 * s, y - .8 * s, z + Math.sin(a) * .58 * s, 0, .035, 1.8 * s, .035); }
}

/* ---------- palette & people ---------- */
const FLOWERS = [0xf7c5cc, 0xf4a6b5, 0xfdf6ec, 0xffffff, 0xf8d7da, 0xe9b1bc, 0xf9e4c8];
const ROSES = [0xffffff, 0xfdf6ec, 0xc2182b, 0xe23a4e, 0xf7c5cc, 0x8f0f1d];
const WALL = [0xf7c5cc, 0xf4a6b5, 0xfdf6ec, 0xffffff, 0xf8d7da, 0xe9b1bc, 0x9cc08a];
const MARIGOLD = [0xff9800, 0xffb300, 0xffc107];
const OUTFITS = [0xc2185b, 0xe91e63, 0xff8f00, 0xffc107, 0x8e24aa, 0x00897b, 0x1e88e5, 0xf5ecd7, 0x6d4c41, 0xc62828, 0x283593, 0x2e7d32, 0xf48fb1, 0xd4af37, 0x37474f];
const SKIN = [0x8d5524, 0xa0693d, 0xc68642, 0xb07a4f, 0x7a4a2a];
function person(x, z, c, h, y = 0) {
  const fem = c === undefined ? rand() < .5 : c === 0xb71c1c;
  c ??= pick(OUTFITS); h ??= fem ? rr(5.0, 5.6) : rr(5.4, 6.0);
  if (fem) put('personF', x, y, z, rand() * 6.28, .95, h - .95, .8, c); else put('personM', x, y, z, 0, 1, h - .95, .64, c);
  put('head', x, y + h - .47, z, 0, .4, .48, .4, pick(SKIN));
  put('head', x, y + h - .32, z + .06, 0, .41, .3, .41, 0x1d1410);
  if (fem) put('head', x, y + h - .5, z + .42, 0, .2, .22, .2, 0x1d1410);       // hair bun
  S.people++;
}
function seated(x, z) {
  const fem = rand() < .5;
  put(fem ? 'personF' : 'personM', x, 1.55, z, 0, fem ? .78 : .9, 2.5, fem ? .7 : .62, pick(OUTFITS));
  put('head', x, 4.5, z, 0, .4, .47, .4, pick(SKIN));
  put('head', x, 4.64, z + .06, 0, .41, .3, .41, 0x1d1410);
  S.people++;
}
function flowers(x, y, z, r, n, pal = FLOWERS, size = .38) {
  for (let i = 0; i < n; i++) { const a = rand() * 6.283, b = rand() * 1.4, rad = r * Math.sqrt(rand()); put('sph', x + Math.cos(a) * rad, y + Math.sin(b) * r * .6, z + Math.sin(a) * rad, 0, size, size, size, pick(pal)); }
}
function marigold(x, yTop, z, len) { for (let y = yTop, i = 0; y > yTop - len; y -= .42, i++) put('sph', x, y, z, 0, .22, .22, .22, MARIGOLD[i % 3]); }
function urn(x, z, h = 3.2, fr = 1.3) { put('goldCyl', x, 0, z, 0, .7, h, .7); put('goldCyl', x, h, z, 0, 1, .3, 1); flowers(x, h + .6, z, fr, 26); }
function tree(x, z, s = 1) { put('trunk', x, 0, z, 0, .7 * s, 9 * s, .7 * s); const g = [0x3e6e2f, 0x4b7d36, 0x36612a, 0x5a8a3f]; for (let i = 0; i < 4; i++) put('sph', x + rr(-2, 2) * s, (9 + rr(0, 5)) * s, z + rr(-2, 2) * s, 0, rr(4, 5.5) * s, rr(3.6, 5) * s, rr(4, 5.5) * s, pick(g));
  for (let i = 0; i < 14; i++) { const a = rand() * 6.283, e = rr(-.5, 1.1), R = 5.6 * s; put('fairy', x + Math.cos(a) * Math.cos(e) * R, 11.5 * s + Math.sin(e) * R * .8, z + Math.sin(a) * Math.cos(e) * R, 0, .16, .16, .16); }
  pool(x, z, 4 * s, 0xffa040); }

/* ---------- labels, dimensions, lights ---------- */
function label(text, sub, x, y, z, cls = 'lbl') {
  const el = document.createElement('div'); el.className = cls; el.textContent = text;
  if (sub) { const s = document.createElement('small'); s.textContent = sub; el.appendChild(s); }
  const o = new CSS2DObject(el); o.position.set(x, y, z); cur.add(o); return o;
}
const dimMat = new THREE.LineBasicMaterial({ color: 0xffe7a3, depthTest: false, transparent: true });
function dim(ax, ad, bx, bd, y, text) {
  const a = new THREE.Vector3(ax, y, D(ad)), b = new THREE.Vector3(bx, y, D(bd));
  const dir = b.clone().sub(a).normalize(), n = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(1.6);
  const g = new THREE.BufferGeometry().setFromPoints([a, b, a.clone().add(n), a.clone().sub(n), b.clone().add(n), b.clone().sub(n)]); g.setIndex([0, 1, 2, 3, 4, 5]);
  const l = new THREE.LineSegments(g, dimMat); l.renderOrder = 999; l.userData.dim = true; cur.add(l);
  label(text, '', (ax + bx) / 2, y + .5, D((ad + bd) / 2), 'dim');
}
let night = false;
let peopleOn = true, pandalOn = true;
try { pandalOn = localStorage.getItem('dks-pandal') !== '0'; } catch {}
try { peopleOn = localStorage.getItem('dks-people') !== '0'; } catch {}
function nl(color, intensity, x, y, z, dist = 70) { const l = new THREE.PointLight(color, intensity, dist, 2); l.position.set(x, y, z); l.userData.night = true; l.visible = night; cur.add(l); }
function catenary(xA, zA, xB, zB, yTop, sag, step = 2) {
  const n = Math.max(2, Math.round(Math.hypot(xB - xA, zB - zA) / step)), pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n, u = t * 2 - 1, p = new THREE.Vector3(xA + (xB - xA) * t, yTop - sag * (1 - u * u), zA + (zB - zA) * t); pts.push(p); if (i > 0 && i < n) put('bulb', p.x, p.y - .3, p.z, 0, .14, .18, .14); }
  cur.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x3a3025 })));
}

/* ---------- canvas textures ---------- */
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
reseed('textures');
const grassTex = canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#5c8c43'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 9000; i++) { g.fillStyle = pick(['#4f7d39', '#6b9a4c', '#577f3e', '#73a352', '#4a7535']); g.fillRect(rand() * w, rand() * h, 1.5, 3); }
});
grassTex.wrapS = grassTex.wrapT = THREE.RepeatWrapping; grassTex.repeat.set(90, 90);
const signTex = canvasTex(1024, 256, (g, w, h) => {
  g.fillStyle = '#f7efe0'; g.fillRect(0, 0, w, h); g.strokeStyle = '#c9a24a'; g.lineWidth = 14; g.strokeRect(10, 10, w - 20, h - 20);
  g.textAlign = 'center'; g.fillStyle = '#8b1e2d'; g.font = 'bold 72px "Kohinoor Devanagari", "Noto Sans Devanagari", serif'; g.fillText('शुभ विवाह', w / 2, 105);
  g.fillStyle = '#9a7425'; g.font = 'italic 64px Georgia, serif'; g.fillText('Poonam & Rishi', w / 2, 200);
});
const monoTex = canvasTex(1024, 512, (g, w) => {
  g.textAlign = 'center'; g.fillStyle = '#c9a24a'; g.font = 'bold 150px "Kohinoor Devanagari", "Noto Sans Devanagari", serif'; g.fillText('शुभ विवाह', w / 2, 260);
  g.font = 'italic 70px Georgia, serif'; g.fillText('Poonam ♥ Rishi', w / 2, 400);
});
const ledTex = canvasTex(640, 400, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w / 1.4); gr.addColorStop(0, '#ff4fa3'); gr.addColorStop(.5, '#6a1b9a'); gr.addColorStop(1, '#0d0a2e');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(255,220,150,${rand() * .6})`; g.beginPath(); g.arc(rand() * w, rand() * h, rand() * 5 + 1, 0, 7); g.fill(); }
  g.textAlign = 'center'; g.fillStyle = '#ffe9b0'; g.font = 'italic bold 72px Georgia, serif'; g.fillText('Poonam & Rishi', w / 2, h / 2 + 10);
  g.font = '34px sans-serif'; g.fillStyle = '#fff'; g.fillText("LET'S DANCE", w / 2, h / 2 + 70);
});
const ledMat = new THREE.MeshBasicMaterial({ map: ledTex, toneMapped: false });
const poolTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,255,255,.85)'); gr.addColorStop(.35, 'rgba(255,255,255,.4)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
const uPool = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); SHARED.add(uPool);
BATCHES.push(['pool', uPool, new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: .13, blending: THREE.AdditiveBlending, depthWrite: false }), false]);
// dance floors
const ledCanvas = document.createElement('canvas'); ledCanvas.width = ledCanvas.height = 160;
const ledCtx = ledCanvas.getContext('2d');
const ledFloorTex = new THREE.CanvasTexture(ledCanvas); ledFloorTex.colorSpace = THREE.SRGBColorSpace; ledFloorTex.wrapS = ledFloorTex.wrapT = THREE.RepeatWrapping; ledFloorTex.anisotropy = 8;
function drawLedFloor(t) {
  ledCtx.fillStyle = '#0b0710'; ledCtx.fillRect(0, 0, 160, 160);
  for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
    const r = Math.hypot(i - 4.5, j - 4.5), w = Math.sin(r * 1.1 - t * 3.2) * .5 + .5, w2 = Math.sin(i * .7 + j * .4 + t * 1.7) * .5 + .5;
    const hue = (300 + 60 * Math.sin(t * .4 + r * .35) + 50 * w2) % 360;
    ledCtx.fillStyle = `hsl(${hue.toFixed(0)},95%,${(16 + 54 * w).toFixed(0)}%)`; ledCtx.fillRect(i * 16 + 1.5, j * 16 + 1.5, 13, 13);
  }
  ledFloorTex.needsUpdate = true;
}
drawLedFloor(0);
const goldFloorTex = canvasTex(1024, 1024, (g, w) => {
  g.fillStyle = '#0d0b0c'; g.fillRect(0, 0, w, w); g.strokeStyle = '#d4af37'; g.fillStyle = '#d4af37';
  g.lineWidth = 10; g.strokeRect(24, 24, w - 48, w - 48); g.lineWidth = 4; g.strokeRect(52, 52, w - 104, w - 104);
  g.translate(w / 2, w / 2);
  for (const [r, lw] of [[330, 6], [300, 3], [190, 5], [80, 4]]) { g.lineWidth = lw; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
  for (let i = 0; i < 16; i++) { g.save(); g.rotate(i * Math.PI / 8); g.beginPath(); g.ellipse(0, -245, 26, 52, 0, 0, 7); g.lineWidth = 4; g.stroke(); g.beginPath(); g.ellipse(0, -135, 14, 40, 0, 0, 7); g.fill(); g.restore(); }
  for (let i = 0; i < 8; i++) { g.save(); g.rotate(i * Math.PI / 4); g.beginPath(); g.moveTo(0, -330); g.lineTo(0, -470); g.lineWidth = 3; g.stroke(); g.restore(); }
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { g.beginPath(); g.arc(x * 400, y * 400, 40, 0, 7); g.lineWidth = 4; g.stroke(); g.beginPath(); g.arc(x * 400, y * 400, 12, 0, 7); g.fill(); }
});
const whiteFloorTex = canvasTex(1024, 1024, (g, w) => {
  g.fillStyle = '#f5f1ea'; g.fillRect(0, 0, w, w);
  g.strokeStyle = 'rgba(150,140,130,.25)'; g.lineWidth = 1.5;
  for (let i = 0; i < 40; i++) { g.beginPath(); let x = rand() * w, y = rand() * w; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += rr(-90, 90); y += rr(-40, 90); g.lineTo(x, y); } g.stroke(); }
  g.strokeStyle = '#c9a24a'; g.lineWidth = 3;
  for (let k = -w; k < 2 * w; k += 128) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + w, w); g.stroke(); g.beginPath(); g.moveTo(k, w); g.lineTo(k + w, 0); g.stroke(); }
  g.lineWidth = 12; g.strokeRect(20, 20, w - 40, w - 40);
  g.translate(w / 2, w / 2); g.fillStyle = '#f5f1ea'; g.beginPath(); g.arc(0, 0, 230, 0, 7); g.fill();
  g.strokeStyle = '#c9a24a'; for (const r of [230, 200, 120]) { g.lineWidth = r === 200 ? 3 : 8; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke(); }
  for (let i = 0; i < 12; i++) { g.save(); g.rotate(i * Math.PI / 6); g.beginPath(); g.ellipse(0, -160, 18, 38, 0, 0, 7); g.lineWidth = 4; g.stroke(); g.restore(); }
});
const FLOOR_MATS = {
  led: new THREE.MeshBasicMaterial({ map: ledFloorTex, toneMapped: false }),
  gold: std(0xffffff, .14, .35, { map: goldFloorTex }),
  white: std(0xffffff, .1, .08, { map: whiteFloorTex }),
};
FLOOR_MATS.led.color.setScalar(.6);
const moon = new THREE.Mesh(new THREE.SphereGeometry(30, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff1d0, fog: false, toneMapped: false }));
moon.material.color.multiplyScalar(1.6); moon.position.set(-700, 520, -1300); moon.visible = false;
const jaliTex = canvasTex(512, 688, (g, w, h) => {
  g.fillStyle = '#f4ead4'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#c9a24a'; g.lineWidth = 2;
  for (let k = -h; k < w + h; k += 22) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h, h); g.stroke(); g.beginPath(); g.moveTo(k, h); g.lineTo(k + h, 0); g.stroke(); }
  g.fillStyle = '#b3121f'; for (let x = 11; x < w; x += 22) for (let y = 11; y < h; y += 22) { g.beginPath(); g.arc(x, y, 2.2, 0, 7); g.fill(); }
  g.lineWidth = 16; g.strokeStyle = '#b8892e'; g.strokeRect(8, 8, w - 16, h - 16); g.lineWidth = 4; g.strokeStyle = '#e7cf8a'; g.strokeRect(26, 26, w - 52, h - 52);
  const cx = w / 2, ow = w * .66, spring = h * .4, top = h * .15;
  const shape = grow => {
    g.beginPath(); g.rect(cx - ow / 2 - grow, spring, ow + 2 * grow, h - spring); g.fill();
    g.beginPath(); g.ellipse(cx, spring, ow / 2 + grow, spring - top + grow, 0, Math.PI, 2 * Math.PI); g.fill();
    for (let i = 0; i <= 8; i++) { const a = Math.PI + i * Math.PI / 8; g.beginPath(); g.arc(cx + (ow / 2) * Math.cos(a), spring + (spring - top) * Math.sin(a), ow * .1 + grow, 0, 7); g.fill(); }
    g.beginPath(); g.moveTo(cx - ow * .13, top + ow * .03); g.lineTo(cx, top - ow * .2 - grow * 1.6); g.lineTo(cx + ow * .13, top + ow * .03); g.fill();
  };
  g.fillStyle = '#b8892e'; shape(20); g.fillStyle = '#f8f0de'; shape(13); g.fillStyle = '#d4af37'; shape(5);
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; shape(0); g.globalCompositeOperation = 'source-over';
});
const jaliMat = std(0xffffff, .55, .1, { map: jaliTex, alphaTest: .5, side: THREE.DoubleSide });
const kilimTex = canvasTex(256, 1024, (g, w, h) => {
  const cols = ['#b3121f', '#e0862a', '#1f5f8b', '#f2e2b8', '#7a1d2e', '#2a8a7a', '#d4af37'];
  for (let j = 0; j < 6; j++) { const y = j * h / 6, cy = y + h / 12; g.fillStyle = pick(cols); g.fillRect(0, y, w, h / 6); for (let k = 4; k > 0; k--) { const r = k * w / 9; g.fillStyle = pick(cols); g.beginPath(); g.moveTo(w / 2, cy - r * 1.2); g.lineTo(w / 2 + r, cy); g.lineTo(w / 2, cy + r * 1.2); g.lineTo(w / 2 - r, cy); g.fill(); } }
  g.strokeStyle = '#d4af37'; g.lineWidth = 12; g.strokeRect(6, 6, w - 12, h - 12);
});
const kilimMat = std(0xffffff, .8, 0, { map: kilimTex });
const signMat = std(0xffffff, .5, 0, { map: signTex });
const monoMat = std(0xffffff, .35, .5, { map: monoTex, transparent: true });

/* ============ SKY, GROUND, LIGHT ============ */
const skyU = { top: { value: new THREE.Color(0x5e9bd6) }, bottom: { value: new THREE.Color(0xf4e7d2) } };
scene.add(new THREE.Mesh(new THREE.SphereGeometry(2500, 32, 16), new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = max(normalize(vP).y,0.); gl_FragColor = vec4(mix(bottom, top, pow(h,.55)),1.); }'
})));
const sp = [];
for (let i = 0; i < 1800; i++) { const a = rand() * 6.283, e = rr(.08, 1.5); sp.push(Math.cos(a) * Math.cos(e) * 2000, Math.sin(e) * 2000, Math.sin(a) * Math.cos(e) * 2000); }
const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false }));
stars.visible = false; scene.add(stars, moon);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), std(0xffffff, 1, 0, { map: grassTex }));
ground.rotation.x = -Math.PI / 2; ground.position.z = D(100); ground.receiveShadow = true; scene.add(ground);
const hemi = new THREE.HemisphereLight(0xe8f2ff, 0x5a7040, .55); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(130, 210, D(10)); sun.target.position.set(0, 0, D(100)); scene.add(sun, sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(SMALL || COARSE ? 2048 : 4096, SMALL || COARSE ? 2048 : 4096);
Object.assign(sun.shadow.camera, { left: -170, right: 170, top: 170, bottom: -170, near: 10, far: 600 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = .6;

/* =====================================================================
   ITEM TYPES
   Each type builds into its own group. `anchor` is the pivot of builders
   written in site coordinates; local builders use anchor [0, 0].
   ===================================================================== */
function ceremonyChair(x, z, ry = -Math.PI / 2) {
  put('goldBox', x, 1.3, z, ry, 1.6, .15, 1.6); put('ivory', x, 1.45, z, ry, 1.5, .22, 1.5);
  for (const [lx, lz] of [[.68, .68], [-.68, .68], [.68, -.68], [-.68, -.68]]) { const [px, pz] = off(x, z, ry, lx, lz); put('goldCyl', px, 0, pz, 0, .06, 1.3, .06); }
  const [bx, bz] = off(x, z, ry, 0, -.72); put('goldBox', bx, 1.45, bz, ry, 1.6, 1.9, .12);
}
function diningChair(x, z, ry) {
  put('ivory', x, .15, z, ry, 1.6, 1.4, 1.6);
  const [bx, bz] = off(x, z, ry, 0, -.7);
  put('ivory', bx, 1.55, bz, ry, 1.6, 1.9, .25);
  put('box', bx, 2.35, bz, ry, 1.72, .4, .38, pandalOn ? 0xb3121f : 0xf3b6c1);
}
function table4(cx, cz, occupancy = .55) {
  put('ivory', cx, .15, cz, 0, 3.8, 2.35, 3.8);
  put('box', cx, 2.5, cz, 0, 3.95, .06, 1.1, pandalOn ? 0xb3121f : 0xf2b8c0);
  put('goldCyl', cx, 2.56, cz, 0, .2, 1.1, .2); put('goldCyl', cx, 2.56, cz, 0, .34, .12, .34);
  flowers(cx, 3.85, cz, .62, 16, pandalOn ? ROSES : FLOWERS, .2);
  put('bulb', cx + 1.1, 2.56, cz + 1.1, 0, .12, .26, .12); put('bulb', cx - 1.1, 2.56, cz - 1.1, 0, .12, .26, .12);
  for (const [dx, dz, ry] of [[0, 2.75, Math.PI], [0, -2.75, 0], [2.75, 0, -Math.PI / 2], [-2.75, 0, Math.PI / 2]]) {
    diningChair(cx + dx, cz + dz, ry);
    if (rand() < occupancy) seated(cx + dx * .97, cz + dz * .97);
  }
  pool(cx, cz, 4.2, 0xffb45a);
  S.tables++; S.seats += 4;
}
function chandelier(x, y, z, s = 1) {
  mesh(new THREE.CylinderGeometry(.05, .05, 2.4 * s, 6), M.gold, x, y + 1.2 * s, z);
  const r1 = mesh(new THREE.TorusGeometry(1.7 * s, .09 * s, 8, 36), M.gold, x, y, z); r1.rotation.x = Math.PI / 2;
  const r2 = mesh(new THREE.TorusGeometry(1.05 * s, .08 * s, 8, 28), M.gold, x, y - .8 * s, z); r2.rotation.x = Math.PI / 2;
  put('bulb', x, y - .4 * s, z, 0, .55 * s, .7 * s, .55 * s);
  for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; put('bulb', x + Math.cos(a) * 1.7 * s, y + .2 * s, z + Math.sin(a) * 1.7 * s, 0, .17 * s, .22 * s, .17 * s); put('bulb', x + Math.cos(a) * 1.7 * s, y - .55 * s, z + Math.sin(a) * 1.7 * s, 0, .07 * s, .35 * s, .07 * s); }
  for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; put('bulb', x + Math.cos(a) * 1.05 * s, y - 1.3 * s, z + Math.sin(a) * 1.05 * s, 0, .07 * s, .3 * s, .07 * s); }
}
function counterBuild(len, name) {
  put('ivory', 0, .14, 0, 0, 5, 2.9, len);
  put('goldBox', -2.55, 2.2, 0, 0, .12, .35, len + .05); put('goldBox', -2.55, .3, 0, 0, .12, .25, len + .05);
  put('box', 0, 3.04, 0, 0, 5.5, .15, len + .4, 0xfbfaf7);
  for (let lz = -len / 2 + 1.6; lz < len / 2 - .8; lz += 2.45) { put('silverCyl', -.6, 3.19, lz, 0, .8, .55, .8); put('silverCyl', -.6, 3.74, lz, 0, .55, .12, .55); }
  for (const [lx, lz] of [[-3.2, -len / 2 - .3], [3.2, -len / 2 - .3], [-3.2, len / 2 + .3], [3.2, len / 2 + .3]]) put('goldCyl', lx, 0, lz, 0, .18, 10, .18);
  if (pandalOn) { put('redBox', 0, 10, 0, 0, 7.4, .45, len + 1.2); put('box', -3.35, 8.9, 0, 0, .15, 1.2, len + 1.2, 0xd4af37); for (const lx of [-3.2, 3.2]) for (const lz of [-len / 2 - .3, len / 2 + .3]) put('redCyl', lx, 0, lz, 0, .3, 7, .3); lights(-3.5, 9.5, -len / 2, -3.5, 9.5, len / 2, .5, .8); }
  else { put('box', 0, 10, 0, 0, 7.4, .45, len + 1.2, 0xead7b0); put('box', -3.35, 8.9, 0, 0, .15, 1.2, len + 1.2, 0xf2b8c0); }
  for (let lz = -len / 2; lz <= len / 2; lz += 2.2) marigold(-3.45, 8.9, lz, 1.6);
  put('ivory', 3.6, .14, 0, 0, .3, 6.5, len); flowers(3.6, 6.8, 0, 2.2, 14);
  put('bulb', 0, 9.65, 0, 0, .3, .12, len / 2.1);
  for (const lz of [-len / 4, len / 4]) person(2.2, lz, 0xffffff, 5.7);
  for (let q = 0; q < 3; q++) person(rr(-5.8, -4.2), rr(-len / 2 + 1, len / 2 - 1));
  label(name, 'buffet counter', 0, 13, 0);
  nl(0xffc98a, 260, 0, 9, 0, 30); pool(-3, 0, len * .55, 0xffc27a);
  S.counters++;
}

const TYPES = {
  /* ---- fixed site: boundary, walkways, landscaping ---- */
  site: {
    name: 'Site boundary', icon: '🗺️', locked: true, anchor: [0, 0], params: {},
    build() {
      const hedge = (x0, x1, d0, d1) => {
        put('box', (x0 + x1) / 2, 0, D((d0 + d1) / 2), 0, Math.max(x1 - x0, 2.5), 3.6, Math.max(d1 - d0, 2.5), 0x3f6b35);
        const len = Math.max(x1 - x0, d1 - d0);
        for (let s = 0; s <= len; s += 2.2) { const k = s / len, side = (Math.round(s / 2.2) % 2 ? 1 : -1) * 1.3; put('fairy', x0 + (x1 - x0) * k + (x1 === x0 ? side : 0), rr(2.4, 3.7), D(d0 + (d1 - d0) * k + (d1 === d0 ? side : 0)), 0, .14, .14, .14); }
      };
      hedge(-70, -11, 0, 0); hedge(11, 70, 0, 0); hedge(-70, 55, SITE_DEPTH, SITE_DEPTH);
      hedge(-71.3, -71.3, 0, SITE_DEPTH); hedge(71.3, 71.3, 0, SITE_DEPTH);
      for (let x = -68; x < 70; x += 4.5) if (Math.abs(x) > 12) flowers(x, 3.7, D(0), .9, 3);
      for (let d = 4; d < SITE_DEPTH; d += 6) { flowers(71.3, 3.7, D(d), .9, 2); flowers(-71.3, 3.7, D(d), .9, 2); }
      for (let d = -10; d < SITE_DEPTH + 20; d += 16) { tree(-82 + rr(-2, 2), D(d), rr(.9, 1.2)); tree(83 + rr(-2, 2), D(d), rr(.9, 1.2)); }
      for (let x = -78; x < 80; x += 16) tree(x, D(SITE_DEPTH + 13), rr(.9, 1.25));
      for (let x = -80; x < 85; x += 18) if (Math.abs(x) > 26) tree(x, D(-26), rr(.8, 1.1));
      rect(-70, 70, 0, 10, .1, 0xd9c9a7); label('Frontage strip', '10 ft', -45, 3, D(5));
      rect(-70, 70, 10, 30, .13, 0xdcc9a3);
      for (let x = -64; x < 68; x += 12) for (const d of [11.5, 28.5]) { if (d > 20 && x > 30) continue; if (pandalOn && Math.abs(x) < 10) continue; put('darkCyl', x, 0, D(d), 0, .22, 9, .22); put('goldBox', x, 9, D(d), 0, .9, .25, .9); put('bulb', x, 9.6, D(d), 0, .55, .75, .55); pool(x, D(d), 6); }
      for (const x of [-40, -20, 20]) urn(x, D(20), 2.6, 1.1);
      for (let i = 0; i < 14; i++) person(rr(-60, 28), D(rr(12, 28)));
      label('Entry promenade', '20 ft · main cross-aisle & fire access', -30, 4, D(20));
      rect(-70, -50.3, 100, 170, .12, 0xdcc9a3);
      for (let d = 104; d < 170; d += 10) { put('darkCyl', -60, 0, D(d), 0, .25, 2.6, .25); put('bulb', -60, 2.8, D(d), 0, .35, .35, .35); pool(-60, D(d), 3.5); }
      label('Guest walkway', '20 ft side margin', -60, 3, D(135));
      rect(56, 70, 100, 176, .12, 0xb5aa93);
      rect(-70, 70, 170, SITE_DEPTH, .1, 0xcfc3a6); label('Back strip', '30 ft', -48, 4, D(176));
      label('Service gate', '', 62.5, 4, D(SITE_DEPTH + 2));
      dim(-70, -12, 70, -12, .5, 'Site width 140 ft');
      for (const [a, b, t] of [[0, 10, '10 ft'], [10, 30, '20 ft'], [30, 100, '70 ft'], [100, 170, '70 ft'], [170, 200, '30 ft']]) dim(77, a, 77, b, .5, t);
      dim(88, 0, 88, SITE_DEPTH, .5, 'Total depth 200 ft');
    }
  },

  gate: {
    name: 'Entrance gate', icon: '🚪', anchor: [0, 0], params: {},
    build() {
      rect(-8, 8, -30, 10, .12, 0xa8323e);
      for (const px of [-11.5, 11.5]) {
        put('ivory', px, 0, 0, 0, 3.4, 17, 3.4); put('goldBox', px, 0, 0, 0, 3.8, 1.2, 3.8); put('goldBox', px, 17, 0, 0, 4, .8, 4);
        put('sph', px, 18.2, 0, 0, 1.6, 1.6, 1.6, 0xd4af37);
        for (let y = 2; y < 16.5; y += 1.3) { put('sph', px + 1.9, y, .6, 0, .45, .45, .45, pick(FLOWERS)); put('sph', px - 1.9, y, .6, 0, .45, .45, .45, pick(FLOWERS)); }
      }
      mesh(new THREE.TorusGeometry(11.5, 1.5, 14, 60, Math.PI), M.ivory, 0, 17, 0);
      mesh(new THREE.TorusGeometry(10, .28, 8, 60, Math.PI), M.gold, 0, 17, 1.2);
      for (let t = 0; t <= Math.PI; t += .045) flowers(Math.cos(t) * 11.5, 17 + Math.sin(t) * 11.5, 1.1, 1, 2, FLOWERS, .55);
      for (let t = .25; t < Math.PI; t += .25) marigold(Math.cos(t) * 9.6, 17 + Math.sin(t) * 9.6, .4, 4 + Math.sin(t) * 2);
      mesh(new THREE.PlaneGeometry(14, 3.5), signMat, 0, 22, 1.9).castShadow = false;
      urn(-16, D(-4), 4, 1.6); urn(16, D(-4), 4, 1.6);
      for (let d = -28; d < 0; d += 4) for (const x of [-9.5, 9.5]) { put('darkCyl', x, 0, D(d), 0, .22, 3, .22); put('bulb', x, 3.3, D(d), 0, .45, .55, .45); }
      nl(0xffc27a, 500, 0, 14, D(-6), 50); pool(0, D(-3), 15); for (let d = -28; d < 0; d += 4) for (const x of [-9.5, 9.5]) pool(x, D(d), 2.6);
      if (pandalOn) {
        // red-frame entrance tunnel under a ceiling of fairy lights
        const TH = 11.5, frames = [2.6, 9.3, 16, 22.7, 29.4];
        rect(-7, 7, 10, 29.8, .2, 0xa8323e);
        for (const d of frames) { for (const x of [-7.7, 7.7]) { put('redBox', x, 0, D(d), 0, .85, TH, .85); pool(x, D(d), 3, 0xff3040); } put('redBox', 0, TH, D(d), 0, 16.25, .85, .85); }
        for (const x of [-7.7, 7.7]) put('redBox', x, TH, D(16), 0, .6, .6, 27.6);
        for (let d = 2.6; d <= 29.4; d += .95) lights(-7.5, TH - .05, D(d), 7.5, TH - .05, D(d), .8, 1.25);
        for (const x of [-7.6, 7.6]) {
          for (let d = 3.2; d < 9.2; d += .7) lights(x, TH - .3, D(d), x, .9, D(d), 0, .8);
          for (let d = 10; d < 29.2; d += .9) lights(x, TH - .2, D(d), x, TH - 1.6 - rand() * 1.6, D(d), 0, .65);
        }
        lantern(0, TH - 4.5, D(9.3), 1, 3.5); lantern(0, TH - 4.5, D(22.7), 1, 3.5);
        for (const x of [-6, -2.2, 2.2, 6]) { const top = 17 + Math.sqrt(100 - x * x) - .6; marigold(x, top, .6, 5); for (let y = top - 5; y > top - 9; y -= .5) put('sph', x, y, .6, 0, .2, .26, .2, 0xffffff); put('goldCyl', x, top - 9.9, .6, 0, .3, .7, .3); }
        for (let t = 0; t <= Math.PI; t += .02) put('spark', Math.cos(t) * rr(10.4, 12.8), 17 + Math.sin(t) * rr(10.4, 12.8), 1.7, 0, .13, .13, .13);
        pool(0, D(16), 13, 0xffb45a);
      }
      label('Main entrance gate', pandalOn ? '20 ft clear opening · red tunnel of lights' : '20 ft clear opening', 0, 31, 0);
      for (let i = 0; i < 8; i++) person(rr(-7, 7), D(rr(-22, 8)));
    }
  },

  floralArch: {
    name: 'Floral arch', icon: '🌸', anchor: [0, 0], params: { name: { label: 'Label', type: 'text', def: 'Floral entrance arch' } },
    build(p) {
      for (const s of [-1, 1]) { put('ivory', s * 7.5, 0, 0, 0, 1.8, 8, 1.8); put('goldBox', s * 7.5, 8, 0, 0, 2.1, .5, 2.1); }
      mesh(new THREE.TorusGeometry(7.5, .7, 12, 48, Math.PI), M.ivory, 0, 8.4, 0);
      for (let t = 0; t <= Math.PI; t += .06) flowers(Math.cos(t) * 7.5, 8.4 + Math.sin(t) * 7.5, 0, .9, 3, FLOWERS, .45);
      for (let y = 1; y < 8; y += .9) { flowers(-7.5, y, 0, .9, 2, FLOWERS, .42); flowers(7.5, y, 0, .9, 2, FLOWERS, .42); }
      if (p.name) label(p.name, '', 0, 18.5, 0);
    }
  },

  photoBooth: {
    name: 'Photo booth & swing', icon: '📸', anchor: [50, 22], params: {},
    build() {
      put('box', 50, .13, D(28.6), 0, 18, 11, .6, 0xf6ebd8);
      for (let x = 41.5; x <= 58.5; x += 1) for (let y = .8; y < 10.8; y += 1) put('sph', x + rr(-.1, .1), y, D(28.2), 0, .52, .52, .52, pick(WALL));
      for (const x of [46, 54]) put('goldCyl', x, 0, D(22), 0, .25, 10, .25);
      put('goldBox', 50, 10, D(22), 0, 8.5, .35, .35);
      for (const x of [47.6, 52.4]) mesh(new THREE.CylinderGeometry(.04, .04, 7.6, 6), M.gold, x, 6.2, D(22));
      put('box', 50, 2.2, D(22), 0, 5.2, .35, 1.8, 0xf2b8c0);
      for (let y = 2.8; y < 10; y += .6) { put('sph', 47.6, y, D(22), 0, .25, .25, .25, pick(FLOWERS)); put('sph', 52.4, y, D(22), 0, .25, .25, .25, pick(FLOWERS)); }
      label('Photo booth & floral swing', '', 50, 14, D(24));
    }
  },

  stage: {
    name: 'Varmala stage', icon: '💍', anchor: [-56, 58], params: {},
    build() {
      const SH = 4, SX0 = -64, SX1 = -48, SD0 = 46, SD1 = 70, SDC = 58, P = pandalOn, FL = P ? ROSES : FLOWERS, CARPET = P ? 0x9c1620 : 0xd98a95;
      put('ivory', (SX0 + SX1) / 2, 0, D(SDC), 0, 16, SH, 24);
      put('goldBox', SX1 + .06, SH - .45, D(SDC), 0, .12, .45, 24.1); put('goldBox', SX1 + .06, .1, D(SDC), 0, .12, .35, 24.1);
      for (let d = SD0 + .5; d <= SD1 - .5; d += 1.15) P ? put('redBox', SX1 + .12, .5, D(d), 0, .1, 3, .6) : put('box', SX1 + .12, .5, D(d), 0, .08, 3, .5, 0xf3e3c7);
      put('box', (SX0 + SX1) / 2, SH, D(SDC), 0, 15.4, .08, 23.4, P ? 0x9c1620 : 0xf2d2d2);
      for (let d = SD0; d <= SD1; d += .9) if (Math.abs(d - SDC) > 5.2) { put('sph', SX1 + .3, SH + .1, D(d), 0, .45, .45, .45, pick(FL)); put('sph', SX1 + .55, .5, D(d), 0, .5, .5, .5, pick(FL)); }
      urn(SX1 + 2, D(SD0 - 1.5), 4.5, 1.7); urn(SX1 + 2, D(SD1 + 1.5), 4.5, 1.7);
      // runway into the guests
      const RW0 = 53, RW1 = 63, RX1 = -14;
      put('ivory', (SX1 + RX1) / 2, 0, D(SDC), 0, RX1 - SX1, 1, RW1 - RW0);
      put('box', (SX1 + RX1) / 2, 1, D(SDC), 0, RX1 - SX1 - .4, .06, RW1 - RW0 - .6, CARPET);
      [[4, 2], [2.67, 3], [1.33, 4]].forEach(([w, h]) => put('ivory', SX1 + w / 2, 0, D(SDC), 0, w, h, 8));
      for (let x = SX1 + 4.5; x < RX1; x += 1.1) for (const d of [RW0 + .3, RW1 - .3]) put('sph', x, 1.25, D(d), 0, .38, .38, .38, pick(FL));
      for (let x = SX1 + 8; x < RX1; x += 8) for (const d of [RW0 - .6, RW1 + .6]) { put('goldCyl', x, 0, D(d), 0, .14, 5.5, .14); flowers(x, 5.9, D(d), .6, 7, FL, .32); put('bulb', x, 5.4, D(d), 0, .25, .3, .25); }
      label('Bridal runway', '34 × 10 ft · 1 ft high', -31, 5, D(SDC));
      // pillars + top frame
      for (const x of [SX0 + 1, SX1 - 1]) for (const d of [SD0 + 1, SD1 - 1]) {
        put('goldBox', x, SH, D(d), 0, 1.8, .8, 1.8); put('goldCyl', x, SH + .8, D(d), 0, .55, 13.2, .55); put('goldBox', x, SH + 14, D(d), 0, 1.6, .7, 1.6);
        for (let y = SH + 1.5; y < SH + 13.5; y += 1.4) put('sph', x + .6, y, D(d), 0, .32, .32, .32, pick(FL));
      }
      const TOP = SH + 14.7;
      for (const x of [SX0 + 1, SX1 - 1, -56]) put('goldBox', x, TOP, D(SDC), 0, .7, .7, 22);
      for (const d of [SD0 + 1, SD1 - 1]) put('goldBox', -56, TOP, D(d), 0, 14, .7, .7);
      for (let d = SD0 + 1.5; d <= SD1 - 1.5; d += .9) marigold(SX1 - .55, TOP - .2, D(d), 1.5 + 1.8 * Math.abs(Math.sin(d * .55)));
      if (P) {
        for (let i = 0; i < 4; i++) ribbon(V(SX1 - 1.2, TOP, D(SD0 + 1 + i * 5.5)), V(SX1 - 1.2, TOP, D(SD0 + 6.5 + i * 5.5)), { sag: 1.1, wA: 2.8, side: DOWN, cols: [0, .5, 1], droop: 0, n: 8 });
        for (let i = 0; i < 6; i++) { const z = D(SD0 + 2 + i * 4); ribbon(V(SX0 + 1, TOP + .5, z), V(SX1 - 1, TOP + .5, z), { sag: 1.5, wA: 1.5, n: 8 }); if (i < 5) lights(SX0 + 1, TOP + .4, z - 2, SX1 - 1, TOP + .4, z - 2, 1.2, 1.1); }
      } else for (let d = SD0 + 2; d <= SD1 - 2; d += 2.2) put('box', SX1 - 1.4, TOP - 3.2, D(d), 0, .1, 3.2, 2.3, 0xf1e1c4);
      chandelier(-56, TOP - 3.3, D(SDC - 6), 1); chandelier(-56, TOP - 3.6, D(SDC), 1.25); chandelier(-56, TOP - 3.3, D(SDC + 6), 1);
      const BKX = -66.5;
      if (P) {
        // royal backdrop: red velvet curtains behind ivory-and-gold jali arches
        put('redBox', BKX, SH, D(SDC), 0, .6, 18.5, 35.4); put('goldBox', BKX, SH + 18.5, D(SDC), 0, 1, .5, 35.8);
        const panel = (zc, w, h) => {
          for (let o = -w / 2 + .8; o <= w / 2 - .8; o += .62) put('redCyl', BKX + .55, SH, zc + o, 0, .36, h - 1, .36);
          const pl = mesh(new THREE.PlaneGeometry(w, h), jaliMat, BKX + 1.05, SH + h / 2, zc); pl.rotation.y = Math.PI / 2;
          put('goldBox', BKX + 1, SH + h, zc, 0, .6, .45, w + .5);
        };
        panel(D(SDC), 13, 17.5); panel(D(SDC) + 11, 8.4, 13); panel(D(SDC) - 11, 8.4, 13);
        for (const s of [-1, 1]) {
          chandelier(BKX + 2.4, SH + 9.6, D(SDC) + s * 11, .5);
          const k = mesh(new THREE.PlaneGeometry(2.5, 12), kilimMat, BKX + .95, SH + 6, D(SDC) + s * 16.45); k.rotation.y = Math.PI / 2;
          for (let o = 6.9; o <= 17.4; o += .8) for (let y = SH + 13.8; y < SH + 18.3; y += .75) put('spark', BKX + .45, y + rr(-.15, .15), D(SDC) + s * o, 0, .12, .12, .12);
        }
        for (let o = -17; o <= 17; o += 1) lights(BKX + .5, SH + 24 + rr(0, 3), D(SDC) + o, BKX + .5, SH + 18.9, D(SDC) + o, 0, .8);
        // white royal sofas with gold trim
        const WH = 0xfaf6ee, sofa = (x, zc, w) => {
          put('box', x, SH, zc, 0, 3, 1.5, w, WH); put('box', x + .1, SH + 1.5, zc, 0, 2.6, .45, w - .8, 0xfffdf6); put('goldBox', x + 1.5, SH, zc, 0, .1, .4, w);
          put('box', x - 1.4, SH, zc, 0, .5, 4.4, w, WH); put('goldBox', x - 1.4, SH + 4.4, zc, 0, .6, .3, w + .2);
          mesh(new THREE.TorusGeometry(Math.min(1.4, w / 4), .16, 8, 24, Math.PI), M.gold, x - 1.4, SH + 4.6, zc).rotation.y = Math.PI / 2;
          for (const s of [-1, 1]) { put('box', x, SH, zc + s * w / 2, 0, 3, 2.7, .55, WH); put('sph', x + 1.3, SH + 2.9, zc + s * w / 2, 0, .3, .3, .3, 0xd4af37); }
        };
        sofa(-60.5, D(SDC), 7.5); sofa(-60.5, D(SDC) + 9.3, 4.4); sofa(-60.5, D(SDC) - 9.3, 4.4);
        for (const s of [-1, 1]) { put('goldCyl', -60.5, SH, D(SDC) + s * 5.5, 0, .7, 2, .7); flowers(-60.5, SH + 2.5, D(SDC) + s * 5.5, .7, 10, ROSES, .3); }
      } else {
        put('box', BKX, SH, D(SDC), 0, .8, 18, 34, 0xf6ebd8);
        put('goldBox', BKX, SH + 18, D(SDC), 0, 1, .5, 34.4);
        mesh(new THREE.TorusGeometry(7, .38, 10, 60, Math.PI), M.gold, BKX + .5, SH + 8, D(SDC)).rotation.y = Math.PI / 2;
        for (const s of [-1, 1]) put('goldBox', BKX + .5, SH, D(SDC) + s * 7, 0, .7, 8, .7);
        for (let t = 0; t <= Math.PI; t += .05) flowers(BKX + .7, SH + 8 + Math.sin(t) * 7.4, D(SDC) + Math.cos(t) * 7.4, .8, 2, FLOWERS, .42);
        for (const s of [-1, 1]) for (let o = 9; o <= 16.5; o += 1.05) for (let y = SH + .6; y < SH + 17.6; y += 1.05)
          put('sph', BKX + .5 + rr(0, .25), y, D(SDC) + s * o + rr(-.15, .15), 0, .55, .55, .55, pick(WALL));
        for (let o = -16.5; o <= 16.5; o += 1.1) marigold(BKX + .7, SH + 17.6, D(SDC) + o, 1.2 + rand() * 1.4);
        const mono = mesh(new THREE.PlaneGeometry(11, 5.5), monoMat, BKX + .45, SH + 11.5, D(SDC)); mono.rotation.y = Math.PI / 2; mono.castShadow = false;
        const x = -60.5, z = D(SDC);
        put('goldBox', x, SH, z, 0, 3, 1.6, 7.4); put('box', x, SH + 1.6, z, 0, 2.7, .45, 6.8, 0xf6e7d0);
        put('goldBox', x - 1.6, SH, z, 0, .5, 5.4, 7.4); put('box', x - 1.32, SH + 2.1, z, 0, .08, 3, 5.8, 0xf2c6cc);
        for (const s of [-1, 1]) { put('goldBox', x, SH, z + s * 3.5, 0, 3, 2.8, .5); put('sph', x + 1.2, SH + 3, z + s * 3.5, 0, .35, .35, .35, 0xd4af37); }
        mesh(new THREE.TorusGeometry(3.4, .25, 8, 40, Math.PI), M.gold, x - 1.6, SH + 5.4, z).rotation.y = Math.PI / 2;
        flowers(x - 1.6, SH + 8.6, z, 1.2, 16);
      }
      person(-52.5, D(SDC - 2), 0xb71c1c, 5.3, SH); person(-52.5, D(SDC + 2), 0xf1e3bf, 5.9, SH);
      put('head', -52.5, SH + 5.55, D(SDC + 2), 0, .46, .32, .46, 0xc62828);
      person(-55, D(SD0 + 3), pick(OUTFITS), 5.5, SH); person(-55, D(SD1 - 3), pick(OUTFITS), 5.5, SH);
      for (const [dd, c] of [[-2, 0xffffff], [2, 0xd32f2f]]) { const g = mesh(new THREE.TorusGeometry(.75, .12, 8, 24), std(c, .8), -52.5, SH + 3.9, D(SDC + dd)); g.rotation.x = Math.PI / 2 - .35; g.userData.people = true; g.visible = peopleOn; }
      pool(-36, D(SDC), 16, 0xffc27a); put('pool', -56, SH + .12, D(SDC), 0, 22, 1, 22, 0xffb070);
      label('Varmala stage', P ? '24 × 16 ft · 4 ft high · royal red & gold backdrop' : '24 × 16 ft · 4 ft high · faces the guests', -56, 27, D(SDC));
      label('Bride & groom seating', '', -60, SH + 10, D(SDC + 6));
      dim(SX1 + .3, SD0, SX1 + .3, SD1, SH + .5, '24 ft');
      dim(SX0, SD0 - 2, SX1, SD0 - 2, SH + .5, '16 ft');
      nl(0xffe2b0, 520, -52, TOP - 1, D(SDC), 60); nl(0xffd3a0, 320, -40, 12, D(SD0 - 4), 50); nl(0xffd3a0, 320, -40, 12, D(SD1 + 4), 50);
    }
  },

  seating: {
    name: 'Ceremony chairs', icon: '🪑', anchor: [0, 0],
    params: { rows: { label: 'Rows', type: 'number', def: 10, min: 1, max: 30 }, perSide: { label: 'Chairs per side', type: 'number', def: 5, min: 1, max: 15 }, aisle: { label: 'Centre aisle (ft)', type: 'number', def: 10, min: 0, max: 30 }, occupancy: { label: 'Guests shown (%)', type: 'number', def: 78, min: 0, max: 100 } },
    build(p) {
      const R = p.rows, N = p.perSide, inner = p.aisle / 2 + 3.9, x0 = -(R - 1) * 3.4 / 2, x1 = -x0;
      const half = inner + (N - 1) * 2.4 + 1.2;
      rect(x0 - 4, x1 + 3, -half - 4, half + 4, .14, pandalOn ? 0xf0e4cf : 0xf2eadb);
      for (let r = 0; r < R; r++) for (let k = 0; k < N; k++) for (const s of [-1, 1]) {
        const x = x0 + r * 3.4, d = s * (inner + k * 2.4);
        ceremonyChair(x, D(d)); S.chairs++;
        if (rand() * 100 < p.occupancy) seated(x, D(d));
      }
      if (pandalOn) {
        // pitched canopy of fairy lights with Moroccan lanterns along the ridge
        const E = half + 3.6, RY = 21, EY = 12.5, xs = x0 - 4, xe = x1 + 4, xm = (xs + xe) / 2;
        for (const x of [xs, xm, xe]) for (const s of [-1, 1]) {
          put('redCyl', x, 0, s * E, 0, .4, EY, .4); put('goldCyl', x, EY * .42, s * E, 0, .47, .3, .47); put('goldBox', x, EY, s * E, 0, .9, .35, .9);
          strut(V(x, EY, s * E), V(x, RY, 0), .14, M.gold);
        }
        for (const s of [-1, 1]) {
          put('goldBox', xm, EY, s * E, 0, xe - xs, .3, .3);
          for (const [a, b] of [[xs, xm], [xm, xe]]) ribbon(V(a, EY, s * E), V(b, EY, s * E), { sag: .9, wA: 1.9, side: DOWN, cols: [0, .5, 1], droop: 0, n: 8 });
          for (let x = xs; x <= xe + .01; x += 1.45) lights(x, RY, 0, x, EY, s * E, 1.1, 1.45);
        }
        put('goldBox', xm, RY, 0, 0, xe - xs, .3, .3);
        for (let i = 0; i < 4; i++) lantern(xs + (i + .5) * (xe - xs) / 4, RY - 3.6, 0, .85, 3.6);
        for (let d = -half; d <= half; d += 8) pool(0, D(d), 10, 0xffc27a);
      } else for (let d = -(half + 2.3); d <= half + 2.4; d += 7) {
        for (const x of [x0 - 3.5, x1 + 3.5]) if (Math.abs(d) >= inner - 1) { put('goldCyl', x, 0, D(d), 0, .3, 13, .3); flowers(x, 13.3, D(d), .9, 10); }
        catenary(x0 - 3.5, D(d), x1 + 3.5, D(d), 13, 2.2, 1.5); pool(0, D(d), 9, 0xffc27a);
      }
      label('Guest seating', `${R * N * 2} chairs · ${R} rows × ${N * 2}${pandalOn ? ' · fairy-light canopy' : ''}`, 0, 9, D(-inner - 6));
      nl(0xffd59a, 420, 0, 15, D(-inner - 5), 45); nl(0xffd59a, 420, 0, 15, D(inner + 5), 45);
    }
  },

  standing: {
    name: 'Standing area', icon: '🧍', anchor: [0, 0],
    params: { guests: { label: 'Guests', type: 'number', def: 100, min: 5, max: 600 }, w: { label: 'Width (ft)', type: 'number', def: 25, min: 6, max: 140 }, len: { label: 'Depth (ft)', type: 'number', def: 50, min: 6, max: 200 } },
    build(p) {
      const w = p.w, L = p.len;
      rect(-w / 2, w / 2, -L / 2, L / 2, .14, 0xe8dfc9);
      for (let x = -w / 2; x <= w / 2 + .01; x += w / 4) for (const d of [-L / 2, L / 2]) if (!(d < 0 && Math.abs(x) < 4)) put('goldCyl', x, 0, D(d), 0, .15, 3, .15);
      for (let d = -L / 2; d <= L / 2 + .01; d += L / 8) for (const x of [-w / 2, w / 2]) if (!(x < 0 && Math.abs(d) < 8)) put('goldCyl', x, 0, D(d), 0, .15, 3, .15);
      const n = Math.min(Math.round(p.guests * .9), Math.floor(w * L / 4.5)), placed = [];
      let guard = 0;
      while (placed.length < n && guard++ < n * 80) {
        const x = rr(-w / 2 + 1, w / 2 - 1), d = rr(-L / 2 + 1, L / 2 - 1);
        if (pandalOn && x * x + d * d < 2.5) continue;
        if (placed.some(q => (q[0] - x) ** 2 + (q[1] - d) ** 2 < 3.8)) continue;
        placed.push([x, d]); person(x, D(d));
      }
      if (pandalOn) {
        // radial red tent: drapes fan out from a centre pole, a string of lights on every seam
        const hw = w / 2 + 1.5, hl = L / 2 + 1.5, AP = 24, EY = 13, N = 28;
        const rim = a => { const c = Math.cos(a), s = Math.sin(a), t = Math.min(hw / Math.abs(c), hl / Math.abs(s)); return [c * t, s * t]; };
        put('redCyl', 0, 0, 0, 0, .45, AP, .45); put('goldCyl', 0, 0, 0, 0, .9, .7, .9); put('goldCyl', 0, AP, 0, 0, .8, .5, .8); put('sph', 0, AP + .9, 0, 0, .5, .5, .5, 0xd4af37);
        for (const x of [-hw, hw]) for (const z of [-hl, -hl / 2, hl / 2, hl]) { put('redCyl', x, 0, z, 0, .36, EY, .36); put('goldCyl', x, EY * .42, z, 0, .43, .3, .43); put('goldBox', x, EY, z, 0, .8, .35, .8); }
        for (const z of [-hl, hl]) { put('goldBox', 0, EY, z, 0, 2 * hw, .3, .3); ribbon(V(-hw, EY, z), V(0, EY, z), { sag: .9, wA: 1.8, side: DOWN, cols: [0, .5, 1], droop: 0, n: 8 }); ribbon(V(0, EY, z), V(hw, EY, z), { sag: .9, wA: 1.8, side: DOWN, cols: [0, .5, 1], droop: 0, n: 8 }); }
        for (const x of [-hw, hw]) { put('goldBox', x, EY, 0, 0, .3, .3, 2 * hl); if (x > 0) for (const [a, b] of [[-hl, -hl / 2], [-hl / 2, hl / 2], [hl / 2, hl]]) ribbon(V(x, EY, a), V(x, EY, b), { sag: .9, wA: 1.8, side: DOWN, cols: [0, .5, 1], droop: 0, n: 8 }); }
        for (let i = 0; i < N; i++) {
          const a0 = i / N * 6.2832, a1 = (i + 1) / N * 6.2832, [px, pz] = rim((a0 + a1) / 2), [qx, qz] = rim(a0), [rx, rz] = rim(a1);
          ribbon(V(0, AP - .4, 0), V(px, EY, pz), { sag: 2.3, wA: .12, wB: Math.hypot(rx - qx, rz - qz) * .52, n: 12, droop: .45 });
          lights(0, AP - .7, 0, qx, EY - .15, qz, 2.6, 1.5);
        }
        lantern(0, 13, 4, 1.1, 5); lantern(0, 13, -4, 1.1, 5);
      }
      nl(0xffcf8a, 300, 0, 12, 0, 45); pool(0, 0, Math.max(w, L) * .45, 0xffc27a);
      label('Standing / viewing', `≈${p.guests} guests · ${w} × ${L} ft · ${(w * L / p.guests).toFixed(0)} sq ft each`, 0, 9, D(L * .22));
      S.standing += p.guests;
    }
  },

  dj: {
    name: 'DJ & dance floor', icon: '🎧', anchor: [0, 0],
    params: {
      style: { label: 'Dance floor style', type: 'select', def: 'led', options: [['led', 'LED pixel floor (animated)'], ['gold', 'Black & gold mandala'], ['white', 'White marble & gold'], ['checker', 'Classic checkerboard']] },
      w: { label: 'Width (ft)', type: 'number', def: 20, min: 12, max: 40 },
      len: { label: 'Depth (ft)', type: 'number', def: 20, min: 12, max: 40 },
    },
    build(p) {
      const W = p.w, L = p.len, hx = W / 2, hd = L / 2;
      put('darkBox', 0, 0, 0, 0, W + .6, .45, L + .6);
      for (const [x, z, sx, sz] of [[0, -hd - .35, W + 1.3, .4], [0, hd + .35, W + 1.3, .4], [-hx - .35, 0, .4, L + .5], [hx + .35, 0, .4, L + .5]]) put('goldBox', x, 0, z, 0, sx, .6, sz);
      if (p.style === 'checker') {
        const nx = Math.round(W / 2), nz = Math.round(L / 2), tw = W / nx, tl = L / nz;
        for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) put('tile', -hx + tw * (i + .5), .45, -hd + tl * (j + .5), 0, tw - .06, .1, tl - .06, (i + j) % 2 ? 0xf2e7d2 : 0x1d1b22);
      } else {
        const g = new THREE.PlaneGeometry(W, L).rotateX(-Math.PI / 2);
        if (p.style === 'led') { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * W / 20, uv.getY(i) * L / 20); }
        const top = mesh(g, FLOOR_MATS[p.style], 0, .47, 0); top.castShadow = false;
      }
      if (p.style === 'led' || p.style === 'checker') for (const [x, z, sx, sz] of [[0, -hd, W, .2], [0, hd, W, .2], [-hx, 0, .2, L], [hx, 0, .2, L]]) mesh(new THREE.BoxGeometry(sx, .12, sz), M.cyanGlow, x, .62, z);
      // DJ booth on the left edge, LED screens behind it, speakers on the right
      const cx = -hx + 2.4;
      put('darkBox', cx, .55, 0, 0, 3, 3.5, 8.5);
      mesh(new THREE.BoxGeometry(.06, 2.2, 8), M.pinkGlow, cx + 1.55, 2.2, 0);
      put('darkCyl', cx, 4.05, -2, 0, .6, .12, .6); put('darkCyl', cx, 4.05, 2, 0, .6, .12, .6); put('darkBox', cx, 4.05, 0, 0, 1.2, .2, 1.4);
      person(cx - 1.7, 0, 0x111111, 5.9, .55);
      for (const z of [-hd + 3, hd - 3]) {
        put('darkBox', -hx + .1, .45, z, 0, .5, 3.5, .4); put('darkBox', -hx + .1, 3.9, z, 0, .5, 4.6, 6.6);
        const sc = mesh(new THREE.PlaneGeometry(6.2, 4.2), ledMat, -hx + .4, 6.2, z); sc.rotation.y = Math.PI / 2; sc.castShadow = false;
      }
      for (const z of [-hd + 1.5, hd - 1.5]) { put('darkBox', hx + 1.7, 0, z, 0, 2.6, 3, 2.6); put('darkBox', hx + 1.7, 3, z, 0, 1.7, 5.2, 1.9); for (let y = 3.8; y < 8; y += 1.3) mesh(new THREE.CylinderGeometry(.55, .55, .05, 18).rotateZ(Math.PI / 2), M.dark, hx + .82, y + .3, z); }
      // truss with a starlight canopy
      for (const x of [-hx - .5, hx + .5]) for (const z of [-hd - .5, hd + .5]) put('darkBox', x, 0, z, 0, .9, 15, .9);
      for (const z of [-hd - .5, hd + .5]) put('darkBox', 0, 15, z, 0, W + 1.9, .9, .9);
      for (const x of [-hx - .5, hx + .5]) put('darkBox', x, 15, 0, 0, .9, .9, L + 1.9);
      for (let i = 1; i < 5; i++) { const z = -hd - .5 + i * (L + 1) / 5; catenary(-hx - .5, z, hx + .5, z, 15, 1.4, 1.1); }
      for (let i = 0; i < 70; i++) put('fairy', rr(-hx, hx), rr(13.6, 14.6), rr(-hd, hd), 0, .1, .1, .1);
      const cols = [0xff3da8, 0x31d6ff, 0xffb347, 0xa66bff, 0x31d6ff, 0xff3da8];
      [[-hx + 4, -hd - .5], [0, -hd - .5], [hx - 4, -hd - .5], [-hx + 4, hd + .5], [0, hd + .5], [hx - 4, hd + .5]].forEach(([x, z], i) => {
        put('darkCyl', x, 13.7, z, 0, .5, 1.3, .5);
        const b = new THREE.Mesh(new THREE.ConeGeometry(2.4, 15, 24, 1, true).translate(0, -7.5, 0), new THREE.MeshBasicMaterial({ color: cols[i], transparent: true, opacity: .16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
        b.position.set(x, 13.7, z); b.visible = night; b.raycast = () => {}; Object.assign(b.userData, { beam: true, night: true, phase: i * 1.1, dir: z > 0 ? -1 : 1 }); cur.add(b);
      });
      pool(0, 0, Math.max(W, L) * .85, 0xb03a9a);
      nl(0xff3da8, 380, -hx * .4, 11, -hd * .5, 35); nl(0x31d6ff, 380, hx * .4, 11, hd * .5, 35);
      const n = Math.round(W * L / 28);
      for (let i = 0; i < n; i++) person(rr(-hx + 5, hx - 1.5), rr(-hd + 1.5, hd - 1.5), undefined, undefined, .55);
      const styleName = TYPES.dj.params.style.options.find(o => o[0] === p.style)[1];
      label('DJ & dance floor', `${W} × ${L} ft · ${styleName}`, 0, 21, 0);
      dim(-hx, -hd - 1.5, hx, -hd - 1.5, .6, `${W} ft`); dim(hx + 4.5, -hd, hx + 4.5, hd, .6, `${L} ft`);
    }
  },

  counter: {
    name: 'Buffet counter', icon: '🍛', anchor: [0, 0],
    params: { name: { label: 'Counter name', type: 'text', def: 'New counter' }, len: { label: 'Length (ft)', type: 'number', def: 13, min: 6, max: 40 } },
    build(p) { counterBuild(p.len, p.name); }
  },

  station: {
    name: 'Plate station', icon: '🍽️', anchor: [0, 0], params: { name: { label: 'Name', type: 'text', def: 'Plate pickup' } },
    build(p) { put('ivory', 0, .14, 0, 0, 5, 2.9, 2.4); for (let k = 0; k < 4; k++) put('cyl', -1.8 + k * 1.2, 3.04, 0, 0, .45, .9, .45, 0xffffff); label(p.name, '', 0, 6.5, 0); }
  },

  dining: {
    name: 'Dining block', icon: '🍽️', anchor: [0, 0],
    params: {
      w: { label: 'Width (ft)', type: 'number', def: 100, min: 10, max: 140 }, len: { label: 'Depth (ft)', type: 'number', def: 70, min: 10, max: 150 },
      sections: { label: 'Sections', type: 'number', def: 3, min: 1, max: 6 }, perSec: { label: 'Tables across / section', type: 'number', def: 3, min: 1, max: 10 },
      rows: { label: 'Table rows', type: 'number', def: 6, min: 1, max: 20 }, aisle: { label: 'Aisle width (ft)', type: 'number', def: 6, min: 3, max: 20 },
    },
    build(p) {
      const X0 = -p.w / 2, X1 = p.w / 2, D0 = -p.len / 2, D1 = p.len / 2, A = p.sections > 1 ? p.aisle : 0;
      const SEC = (p.w - (p.sections - 1) * A) / p.sections, starts = [...Array(p.sections)].map((_, i) => X0 + i * (SEC + A));
      rect(X0, X1, D0, D1, .15, 0xe9dcc0);
      for (let i = 1; i < p.sections; i++) rect(starts[i] - A, starts[i], D0, D1, .19, pandalOn ? 0xa8323e : 0xe7b9bf);
      rect(X0 - .3, X1 + .3, D0 - .3, D0, .2, 0xd4af37); rect(X0 - .3, X1 + .3, D1, D1 + .3, .2, 0xd4af37);
      rect(X0 - .3, X0, D0, D1, .2, 0xd4af37); rect(X1, X1 + .3, D0, D1, .2, 0xd4af37);
      const rowsD = [...Array(p.rows)].map((_, i) => D0 + p.len / (2 * p.rows) + i * p.len / p.rows);
      for (const s0 of starts) for (let c = 0; c < p.perSec; c++) for (const d of rowsD) table4(s0 + SEC / (2 * p.perSec) + c * SEC / p.perSec, D(d));
      const aisleX = starts.slice(1).map(s => s - A / 2);
      for (let i = 0; i < Math.min(6, aisleX.length * 3); i++) person(aisleX[i % aisleX.length] + rr(-.5, .5), D(rr(D0 + 4, D1 - 4)), 0x1d1d1d, 5.7);
      const poleX = [X0, ...aisleX, X1];
      if (pandalOn) {
        // red swag ceiling with strings of lights between the drapes, chandeliers down the middle
        const PH = 14.5, bay = p.len / p.rows, spans = poleX.length - 1;
        for (const px of poleX) put('goldBox', px, PH, 0, 0, .3, .3, p.len);
        for (let i = 0; i <= p.rows; i++) {
          const z = D(D0 + i * bay), edge = i === 0 || i === p.rows;
          put('goldBox', 0, PH, z, 0, p.w, .3, .3);
          for (const px of poleX) { put('redCyl', px, 0, z, 0, .38, PH, .38); put('goldCyl', px, PH * .42, z, 0, .45, .3, .45); put('goldBox', px, PH, z, 0, .85, .4, .85); }
          for (let k = 0; k < spans; k++) {
            ribbon(V(poleX[k], PH, z), V(poleX[k + 1], PH, z), { sag: 3, wA: 2.3, n: 12 });
            if (edge) ribbon(V(poleX[k], PH, z), V(poleX[k + 1], PH, z), { sag: .9, wA: 1.9, side: DOWN, cols: [0, .5, 1], droop: 0, n: 8 });
            if (i < p.rows) for (const f of [.27, .5, .73]) lights(poleX[k], PH, z - bay * f, poleX[k + 1], PH, z - bay * f, f === .5 ? 2.7 : 2.2, 1.6);
          }
        }
        const rowsC = p.rows >= 4 ? [Math.round(p.rows * .3), Math.round(p.rows * .7)] : [Math.round(p.rows / 2)];
        for (let k = 0; k < Math.min(spans, 4); k++) for (const i of rowsC) chandelier((poleX[k] + poleX[k + 1]) / 2, PH - 5.6, D(D0 + i * bay), .9);
      } else for (let i = 0; i <= p.rows; i++) {
        const z = D(D0 + i * p.len / p.rows);
        for (const px of poleX) { put('goldCyl', px, 0, z, 0, .2, 14, .2); put('goldBox', px, 14, z, 0, .5, .4, .5); }
        for (let k = 0; k < poleX.length - 1; k++) { catenary(poleX[k], z, poleX[k + 1], z, 14, 2.4); put('bulb', (poleX[k] + poleX[k + 1]) / 2, 10.4, z, 0, .55, .75, .55); }
      }
      for (const s0 of starts.slice(0, 3)) for (const f of [.26, .74]) nl(0xffc98a, 380, s0 + SEC / 2, 13, D(D0 + p.len * f), 50);
      const gx = SEC / p.perSec - 7.1, gd = p.len / p.rows - 7.1;
      label(pandalOn ? 'Food / dining pandal' : 'Food / dining area', `${p.w} × ${p.len} ft · ${S.tables} tables × 4 = ${S.seats} seats · chair gaps ${gx.toFixed(1)} / ${gd.toFixed(1)} ft`, 0, 18, 0);
      dim(X0, D1 + 2, X1, D1 + 2, .4, `${p.w} ft`);
      dim(X0 - 2.5, D0, X0 - 2.5, D1, .4, `${p.len} ft`);
      if (A) dim(starts[1] - A, 0, starts[1], 0, 1.2, `${A} ft aisle`);
    }
  },

  table: {
    name: 'Table + 4 chairs', icon: '🪑', anchor: [0, 0], params: {},
    build() { table4(0, 0); }
  },

  tent: {
    name: 'Tent', icon: '⛺', anchor: [0, 0],
    params: { name: { label: 'Name', type: 'text', def: 'Tent' }, w: { label: 'Width (ft)', type: 'number', def: 20, min: 6, max: 80 }, len: { label: 'Depth (ft)', type: 'number', def: 16, min: 6, max: 80 } },
    build(p) {
      put('ivory', 0, .1, 0, 0, p.w, 8, p.len);
      const roof = mesh(new THREE.ConeGeometry(Math.SQRT1_2, 5, 4).rotateY(Math.PI / 4), M.ivory, 0, 10.5, 0); roof.scale.set(p.w * 1.08, 1, p.len * 1.08);
      pool(0, D(-p.len / 2 - 2), 6);
      label(p.name, '', 0, 15, 0);
    }
  },

  generator: { name: 'Generator', icon: '⚡', anchor: [0, 0], params: {}, build() { put('darkBox', 0, .1, 0, 0, 8, 5, 5); put('box', 0, 5.1, 0, 0, 7, .2, 4, 0x555555); label('Generator / power', '', 0, 8, 0); } },

  zone: {
    name: 'Floor zone', icon: '▭', anchor: [0, 0],
    params: {
      text: { label: 'Label', type: 'text', def: 'New zone' }, sub: { label: 'Note', type: 'text', def: '' },
      w: { label: 'Width (ft)', type: 'number', def: 20, min: 2, max: 140 }, len: { label: 'Depth (ft)', type: 'number', def: 20, min: 2, max: 200 },
      color: { label: 'Colour', type: 'color', def: '#e8dcc0' }, layer: { label: 'Layer (0–5)', type: 'number', def: 2, min: 0, max: 5 },
    },
    build(p) { rect(-p.w / 2, p.w / 2, -p.len / 2, p.len / 2, .12 + p.layer * .012, p.color); if (p.text) label(p.text, p.sub || `${p.w} × ${p.len} ft`, 0, 4, 0); }
  },

  marker: { name: 'Text label', icon: '🏷️', anchor: [0, 0], params: { text: { label: 'Text', type: 'text', def: 'Label' }, sub: { label: 'Note', type: 'text', def: '' } }, build(p) { put('goldCyl', 0, 0, 0, 0, .2, 2.5, .2); put('sph', 0, 2.7, 0, 0, .4, .4, .4, 0xd4af37); label(p.text, p.sub, 0, 5, 0); } },

  guests: {
    name: 'Group of guests', icon: '👥', anchor: [0, 0],
    params: { count: { label: 'People', type: 'number', def: 10, min: 1, max: 200 }, w: { label: 'Spread width (ft)', type: 'number', def: 12, min: 2, max: 100 }, len: { label: 'Spread depth (ft)', type: 'number', def: 12, min: 2, max: 100 } },
    build(p) { for (let i = 0; i < p.count; i++) person(rr(-p.w / 2, p.w / 2), D(rr(-p.len / 2, p.len / 2))); }
  },

  urn: { name: 'Flower urn', icon: '💐', anchor: [0, 0], params: {}, build() { urn(0, 0, 3.2, 1.3); } },
  tree: { name: 'Tree', icon: '🌳', anchor: [0, 0], params: { size: { label: 'Size', type: 'number', def: 1, min: .3, max: 2.5, step: .1 } }, build(p) { tree(0, 0, p.size); } },
  lamp: { name: 'Lamp post', icon: '🏮', anchor: [0, 0], params: {}, build() { put('darkCyl', 0, 0, 0, 0, .22, 9, .22); put('goldBox', 0, 9, 0, 0, .9, .25, .9); put('bulb', 0, 9.6, 0, 0, .55, .75, .55); pool(0, 0, 6); } },
  screen: {
    name: 'LED screen', icon: '📺', anchor: [0, 0], params: {},
    build() { for (const x of [-2.8, 2.8]) put('darkBox', x, 0, 0, 0, .4, 3.5, .5); put('darkBox', 0, 3.5, 0, 0, 6.6, 4.6, .5); mesh(new THREE.PlaneGeometry(6.2, 4.2), ledMat, 0, 5.8, .3).castShadow = false; }
  },
  speaker: { name: 'Speaker stack', icon: '🔊', anchor: [0, 0], params: {}, build() { put('darkBox', 0, 0, 0, 0, 2.6, 3, 2.6); put('darkBox', 0, 3, 0, 0, 1.9, 5.2, 1.7); for (let y = 3.8; y < 8; y += 1.3) mesh(new THREE.CylinderGeometry(.55, .55, .05, 18).rotateX(Math.PI / 2), M.dark, 0, y + .3, .9); } },
};

const LIBRARY = [
  ['table'], ['dining', { w: 30, len: 24, sections: 1, perSec: 3, rows: 2 }], ['seating', { rows: 4, perSide: 4 }], ['standing', { guests: 40, w: 16, len: 16 }],
  ['counter'], ['station'], ['stage'], ['dj'], ['floralArch'], ['photoBooth'], ['screen'], ['speaker'],
  ['urn'], ['tree'], ['lamp'], ['guests'], ['tent'], ['generator'], ['zone'], ['marker'],
];

/* ============ default layout (fitted to the hand-drawn site plan) ============ */
function defaultLayout() {
  const L = [];
  const add = (type, x, d, rot = 0, p = {}) => L.push({ type, x, d, rot, p });
  add('site', 0, 0);
  add('gate', 0, 0);
  add('photoBooth', 50, 22);
  add('floralArch', 4.5, 31.5, 0, { name: 'Floral entrance arch' });
  add('stage', -56, 58);
  add('seating', -26.7, 58);
  add('standing', 4.5, 59, 0, { guests: 100, w: 25, len: 50 });
  add('dj', -58, 87.5);
  add('zone', 40, 65, 0, { text: 'Buffet & catering (U-shape)', sub: 'guests queue inside the U, not in the aisles', w: 40, len: 64, color: '#e3d2ad', layer: 2 });
  add('zone', 65, 65, 0, { text: 'Waiter / service & emergency route', sub: '10 ft · right side', w: 10, len: 70, color: '#b5aa93', layer: 0 });
  add('zone', 40, 98, 0, { text: '', w: 40, len: 4, color: '#b5aa93', layer: 0 });
  add('counter', 31, 93.5, 90, { name: 'Catering · Live Chaat', len: 14 });
  add('counter', 49, 93.5, 90, { name: 'Catering · Live Dosa & Pasta', len: 14 });
  add('counter', 56.5, 81.5, 0, { name: 'Buffet · Starters', len: 13 });
  add('counter', 56.5, 65, 0, { name: 'Buffet · Main Course', len: 13 });
  add('counter', 56.5, 48.5, 0, { name: 'Buffet · Tandoor & Breads', len: 13 });
  add('counter', 31, 36.5, -90, { name: 'Catering · Desserts & Mithai', len: 14 });
  add('counter', 49, 36.5, -90, { name: 'Catering · Beverages & Paan', len: 14 });
  add('station', 22.5, 65, 90, { name: 'Plate pickup' });
  add('station', 65, 32.5, 0, { name: 'Used plate return' });
  add('dining', 0, 135);
  add('tent', 52, 185, 0, { name: 'Catering kitchen / back-of-house', w: 22, len: 16 });
  add('tent', 20, 186, 0, { name: 'Store & staff area', w: 14, len: 10 });
  add('generator', -10, 188);
  for (const x of [-60, -45, -30]) add('tree', x, 186, 0, { size: .7 });
  return sanitize(L.map((it, i) => ({ id: 'b' + i, ...it })));
}

/* ============ item management ============ */
let layout = [];             // array of item data
const items = new Map();     // id -> { data, group, stats }
let selId = null, idCounter = 1;
const newId = () => { let id; do id = 'n' + (idCounter++).toString(36) + Math.floor(Math.random() * 1e4).toString(36); while (items.has(id)); return id; };

function fullParams(type, p = {}) {
  const out = {};
  for (const [k, s] of Object.entries(TYPES[type].params)) {
    let v = p[k] ?? s.def;
    if (s.type === 'number') { v = Number(v); if (!Number.isFinite(v)) v = s.def; v = clamp(v, s.min ?? -1e9, s.max ?? 1e9); if (!s.step) v = Math.round(v); }
    else if (s.type === 'color') v = /^#[0-9a-f]{6}$/i.test(v) ? v : s.def;
    else if (s.type === 'select') v = s.options.some(o => o[0] === v) ? v : s.def;
    else v = String(v).slice(0, 80);
    out[k] = v;
  }
  return out;
}
function sanitize(arr) {
  if (!Array.isArray(arr)) return null;
  const out = [], seen = new Set();
  for (const it of arr) {
    if (!it || !TYPES[it.type]) continue;
    let id = String(it.id || newId()).slice(0, 24); if (seen.has(id)) id = newId(); seen.add(id);
    const num = v => Number.isFinite(Number(v)) ? Number(v) : 0;
    out.push({ id, type: it.type, x: clamp(num(it.x), -400, 400), d: clamp(num(it.d), -300, 500), rot: num(it.rot) % 360, p: fullParams(it.type, it.p) });
  }
  if (!out.some(i => i.type === 'site')) out.unshift({ id: 'b0', type: 'site', x: 0, d: 0, rot: 0, p: {} });
  return out;
}

function disposeGroup(g) {
  g.traverse(o => {
    if (o.isCSS2DObject) o.element.remove();
    if (o.geometry && !SHARED.has(o.geometry)) o.geometry.dispose();
    if (o.isInstancedMesh) o.dispose();
  });
  scene.remove(g);
}
function buildItem(data) {
  const T = TYPES[data.type];
  const outer = new THREE.Group(), inner = new THREE.Group();
  inner.position.set(-T.anchor[0], 0, T.anchor[1]);
  outer.add(inner);
  beginBuild(inner, data.id);
  T.build(data.p);
  const stats = endBuild();
  outer.userData.itemId = data.id;
  scene.add(outer);
  const rec = { data, group: outer, stats };
  items.set(data.id, rec); place(rec);
  return rec;
}
function place(rec) {
  rec.group.position.set(rec.data.x, 0, D(rec.data.d));
  rec.group.rotation.y = THREE.MathUtils.degToRad(rec.data.rot);
  rec.group.updateMatrixWorld(true);
  if (rec.data.id === selId) selBox.update();
}
function rebuild(rec) {
  disposeGroup(rec.group);
  const n = buildItem(rec.data);
  if (rec.data.id === selId) selBox.setFromObject(n.group);
  refreshLists();
}
function loadLayout(arr) {
  for (const rec of items.values()) disposeGroup(rec.group);
  items.clear();
  layout = arr;
  for (const it of layout) buildItem(it);
  if (selId && !items.has(selId)) selId = null;
  select(selId, false);
  refreshLists(); refreshStats();
}

/* lists used every frame */
let labelObjs = [], beams = [];
function refreshLists() {
  labelObjs = []; beams = [];
  scene.traverse(o => { if (o.isCSS2DObject) labelObjs.push(o); if (o.userData.beam) beams.push(o); });
  applyLabelVisibility();
  renderItemList();
}

/* ============ stats ============ */
let STAT = { tables: 0, seats: 0, chairs: 0, standing: 0, counters: 0, people: 0 };
function refreshStats() {
  const t = STAT = { tables: 0, seats: 0, chairs: 0, standing: 0, counters: 0, people: 0 };
  for (const r of items.values()) for (const k in t) t[k] += r.stats[k];
  const rows = [
    ['Dining tables (4 seats each)', `${t.tables} → ${t.seats} seats`],
    ['Ceremony chairs', t.chairs],
    ['Standing / viewing', `≈${t.standing} guests`],
    ['Ceremony capacity', `≈${t.chairs + t.standing} guests`],
    ['Buffet & catering counters', t.counters],
    ['Items on site', items.size - 1],
    ['Human figures for scale', t.people],
  ];
  const tb = $('#stats'); tb.textContent = '';
  for (const [a, b] of rows) { const tr = tb.insertRow(); tr.insertCell().textContent = a; tr.insertCell().textContent = b; }
}

/* ============ day / night ============ */
function setNight(on) {
  night = on;
  $('#mode').textContent = on ? '☀️ Day' : '🌙 Night';
  skyU.top.value.set(on ? 0x060a26 : 0x5e9bd6); skyU.bottom.value.set(on ? 0x4a2a55 : 0xf4e7d2);
  scene.fog.color.set(on ? 0x1a1230 : 0xe9e2d4); scene.fog.near = on ? 350 : 450;
  stars.visible = on; moon.visible = on;
  hemi.intensity = on ? .22 : .55; hemi.color.set(on ? 0x7f8fc8 : 0xe8f2ff); hemi.groundColor.set(on ? 0x3a2a1c : 0x5a7040);
  sun.intensity = on ? .45 : 2.4; sun.color.set(on ? 0x9fb4ff : 0xfff1dc);
  sun.position.set(on ? -140 : 130, on ? 190 : 210, on ? D(180) : D(10));
  scene.environmentIntensity = on ? .05 : .3;
  glowMats.forEach(m => m.emissiveIntensity = on ? m.userData.night : m.userData.day);
  FLOOR_MATS.led.color.setScalar(on ? 1.45 : .6);
  scene.traverse(o => { if (o.userData.night) o.visible = on; });
  bloom.strength = on ? .6 : .12; bloom.threshold = on ? .8 : .9; bloom.radius = on ? .65 : .55;
  renderer.toneMappingExposure = on ? 1.1 : .85;
}

/* ============ people ============ */
function setPeople(on) {
  peopleOn = on;
  scene.traverse(o => { if (o.userData.people) o.visible = on; });
  $('#people').classList.toggle('on', on);
  $('#people').textContent = on ? '👥 People' : '👥 No people';
  try { localStorage.setItem('dks-people', on ? '1' : '0'); } catch {}
}

/* ============ pandal ============ */
function setPandal(on, rebuildAll = true) {
  pandalOn = on;
  $('#pandal').classList.toggle('on', on);
  $('#pandal').textContent = on ? '🎪 Pandal' : '🎪 No pandal';
  try { localStorage.setItem('dks-pandal', on ? '1' : '0'); } catch {}
  if (rebuildAll) loadLayout(layout);
}

/* ============ labels ============ */
let labelsOn = !SMALL;
function applyLabelVisibility() {
  labelRenderer.domElement.style.display = labelsOn ? '' : 'none';
  $('#lbl').classList.toggle('on', labelsOn);
  scene.traverse(o => { if (o.userData.dim) o.visible = labelsOn; });
}

/* ============ camera views ============ */
const VIEWS = {
  aerial: { p: SMALL ? [120, 300, 90] : [175, 245, 35], t: [0, 0, D(96)], night: false },
  stage: { type: 'stage', p: [41, 7.2, 0], t: [-4, 9.5, 0] },
  dining: { type: 'dining', p: [-34, 8.5, 48], t: [2, 6.5, -8] },
  dj: { type: 'dj', p: [28, 24, -24.5], t: [0, 1, .5] },
  buffet: { p: [24, 9, D(50)], t: [56, 3, D(74)] },
  night: { p: SMALL ? [-120, 300, 90] : [-150, 190, 40], t: [0, 0, D(100)], night: true },
};
let tween = null;
function flyTo(p, t, dur = 1500) { tween = { t0: performance.now(), dur, p0: camera.position.clone(), q0: controls.target.clone(), p1: p, t1: t }; }
function go(name) {
  if (tour) stopTour();
  if (walk || walkPick) exitWalk(false);
  const v = VIEWS[name];
  if (v.night !== undefined) setNight(v.night);
  let p = new THREE.Vector3(...v.p), t = new THREE.Vector3(...v.t);
  if (v.type) {
    const rec = [...items.values()].find(r => r.data.type === v.type);
    if (rec) { rec.group.updateMatrixWorld(true); p = rec.group.localToWorld(p); t = rec.group.localToWorld(t); }
  }
  flyTo(p, t);
  document.querySelectorAll('#views button').forEach(b => b.classList.toggle('on', b.dataset.v === name));
}
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

/* ============ persistence ============ */
const snapshot = () => JSON.stringify(layout.map(({ id, type, x, d, rot, p }) => ({ id, type, x, d, rot, p })));
let undoStack = [];
function saveLocal() {
  try { localStorage.setItem(STORE_KEY, snapshot()); $('#saveState').textContent = 'Saved in this browser'; }
  catch { $('#saveState').textContent = 'Not saved (storage blocked)'; }
}
function loadLocal() { try { const s = localStorage.getItem(STORE_KEY); return s ? sanitize(JSON.parse(s)) : null; } catch { return null; } }
function commit(before) { undoStack.push(before); if (undoStack.length > 60) undoStack.shift(); saveLocal(); refreshStats(); renderSel(); renderItemList(); }
function mutate(fn) { const before = snapshot(); fn(); commit(before); }
function undo() {
  if (!undoStack.length) return toast('Nothing to undo');
  const prev = sanitize(JSON.parse(undoStack.pop()));
  loadLayout(prev); saveLocal(); renderSel(); toast('Undone');
}

const b64u = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = str => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function encodeLayout() {
  const bytes = new TextEncoder().encode(snapshot());
  if ('CompressionStream' in window) {
    const z = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    return 'z.' + b64u(z);
  }
  return 'j.' + b64u(bytes);
}
async function decodeLayout(code) {
  const [kind, data] = [code.slice(0, 2), code.slice(2)];
  let bytes = unb64u(data);
  if (kind === 'z.') bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  return sanitize(JSON.parse(new TextDecoder().decode(bytes)));
}

/* ============ selection & editing ============ */
const selBox = new THREE.BoxHelper(undefined, 0xffc83d);
selBox.material.depthTest = false; selBox.material.transparent = true; selBox.renderOrder = 1000; selBox.visible = false;
scene.add(selBox);
let editing = false;

function select(id, fly = false) {
  selId = id && items.has(id) && !items.get(id).data.locked && TYPES[items.get(id).data.type].locked !== true ? id : null;
  if (selId) { selBox.setFromObject(items.get(selId).group); selBox.visible = editing; }
  else selBox.visible = false;
  if (fly && selId) {
    const g = items.get(selId).group, box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3());
    c.y = 0; const offset = camera.position.clone().sub(controls.target);
    const r = Math.max(30, box.getSize(new THREE.Vector3()).length() * 1.3);
    offset.setLength(r); flyTo(c.clone().add(offset), c, 900);
  }
  renderSel(); renderItemList();
}
const itemName = d => d.p.name || d.p.text || TYPES[d.type].name;

function renderItemList() {
  const sel = $('#itemList'); if (!sel) return;
  sel.textContent = '';
  const o0 = new Option('Select an item…', ''); sel.add(o0);
  for (const d of layout) if (!TYPES[d.type].locked) sel.add(new Option(`${TYPES[d.type].icon} ${itemName(d)}`, d.id));
  sel.value = selId || '';
}

function renderSel() {
  const el = $('#sel'); el.textContent = '';
  const rec = selId && items.get(selId);
  if (!rec) { const p = document.createElement('p'); p.className = 'muted'; p.style.margin = '0'; p.textContent = 'Tap an item in the 3D view, or pick one from the list, to move or change it.'; el.appendChild(p); return; }
  const d = rec.data, T = TYPES[d.type];
  const size = new THREE.Box3().setFromObject(rec.group).getSize(new THREE.Vector3());
  const title = document.createElement('div'); title.className = 'sel-title'; title.textContent = `${T.icon} ${itemName(d)}`;
  const sm = document.createElement('small'); sm.id = 'selSize'; sm.textContent = `${T.name} · footprint ≈ ${size.x.toFixed(0)} × ${size.z.toFixed(0)} ft`; title.appendChild(sm);
  el.appendChild(title);
  const f = document.createElement('div'); f.className = 'fields'; el.appendChild(f);
  const field = (lab, input, wide = false) => { const l = document.createElement('label'); if (wide) l.className = 'wide'; l.append(lab, input); f.appendChild(l); return input; };
  const num = (v, step = 1) => { const i = document.createElement('input'); i.type = 'number'; i.step = step; i.value = v; i.inputMode = 'decimal'; return i; };
  const ix = field('Across, X (ft)', num(d.x, .5)); ix.id = 'fx';
  const id_ = field('Depth from front (ft)', num(d.d, .5)); id_.id = 'fd';
  ix.onchange = () => mutate(() => { d.x = clamp(Number(ix.value) || 0, -400, 400); place(rec); });
  id_.onchange = () => mutate(() => { d.d = clamp(Number(id_.value) || 0, -300, 500); place(rec); });
  const rotWrap = document.createElement('div'); rotWrap.className = 'rot';
  const ir = num(d.rot, 15); const bl = document.createElement('button'); bl.textContent = '⟲'; const br = document.createElement('button'); br.textContent = '⟳';
  bl.title = 'Rotate -15°'; br.title = 'Rotate +15°';
  rotWrap.append(bl, ir, br); field('Rotation (°)', rotWrap, true);
  const setRot = v => mutate(() => { d.rot = ((Math.round(v) % 360) + 540) % 360 - 180; place(rec); ir.value = d.rot; });
  ir.onchange = () => setRot(Number(ir.value) || 0); bl.onclick = () => setRot(d.rot + 15); br.onclick = () => setRot(d.rot - 15);
  for (const [k, s] of Object.entries(T.params)) {
    let inp;
    if (s.type === 'number') inp = num(d.p[k], s.step || 1);
    else if (s.type === 'select') { inp = document.createElement('select'); for (const [v, tx] of s.options) inp.add(new Option(tx, v)); }
    else { inp = document.createElement('input'); inp.type = s.type === 'color' ? 'color' : 'text'; inp.maxLength = 80; }
    inp.value = d.p[k];
    field(s.label, inp, s.type === 'text' || s.type === 'select');
    inp.onchange = () => mutate(() => { d.p = fullParams(d.type, { ...d.p, [k]: inp.value }); rebuild(rec); });
  }
  const row = document.createElement('div'); row.className = 'row';
  const dup = document.createElement('button'); dup.textContent = '⧉ Duplicate'; dup.onclick = duplicateSel;
  const del = document.createElement('button'); del.textContent = '🗑 Delete'; del.className = 'danger'; del.onclick = deleteSel;
  row.append(dup, del); el.appendChild(row);
}
function updateSelFields() {
  const rec = selId && items.get(selId); if (!rec) return;
  const fx = $('#fx'), fd = $('#fd'); if (fx) fx.value = rec.data.x; if (fd) fd.value = rec.data.d;
}
function addItem(type, p = {}, at) {
  const c = at || viewCenter();
  const data = { id: newId(), type, x: Math.round(c.x * 2) / 2, d: Math.round(-c.z * 2) / 2, rot: 0, p: fullParams(type, p) };
  mutate(() => { layout.push(data); buildItem(data); refreshLists(); });
  select(data.id); toast(`Added ${TYPES[type].name} — drag it into place`);
}
function duplicateSel() {
  const rec = selId && items.get(selId); if (!rec) return;
  const d = rec.data, copy = { id: newId(), type: d.type, x: d.x + 6, d: d.d + 6, rot: d.rot, p: { ...d.p } };
  mutate(() => { layout.push(copy); buildItem(copy); refreshLists(); });
  select(copy.id); toast('Duplicated');
}
function deleteSel() {
  const rec = selId && items.get(selId); if (!rec) return;
  const name = itemName(rec.data);
  mutate(() => { disposeGroup(rec.group); items.delete(rec.data.id); layout = layout.filter(i => i.id !== rec.data.id); refreshLists(); });
  select(null); toast(`Deleted ${name} — Undo brings it back`);
}

/* pointer: pick & drag */
const raycaster = new THREE.Raycaster(); raycaster.params.Line.threshold = .3;
const ndc = new THREE.Vector2(), groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function aim(e) { const r = renderer.domElement.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); raycaster.setFromCamera(ndc, camera); }
function pickItem(e) {
  aim(e);
  const groups = []; for (const r of items.values()) if (!TYPES[r.data.type].locked) groups.push(r.group);
  for (const h of raycaster.intersectObjects(groups, true)) {
    let o = h.object, hidden = false;
    while (o && o.userData.itemId === undefined) { if (!o.visible) hidden = true; o = o.parent; }
    if (o && !hidden) return items.get(o.userData.itemId);
  }
  return null;
}
function groundAt(e) { aim(e); return raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3()); }
function viewCenter() { raycaster.setFromCamera(new THREE.Vector2(0, 0), camera); return raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3()) || controls.target.clone(); }
const snap = v => Math.round(v * 2) / 2;

let drag = null, tap = null;
const activePointers = new Set();
appEl.addEventListener('pointerdown', e => {
  activePointers.add(e.pointerId);
  if (!editing) return;
  if (activePointers.size > 1) { drag = null; return; }
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const rec = pickItem(e);
  tap = { x: e.clientX, y: e.clientY, hit: !!rec };
  if (!rec) return;
  if (rec.data.id !== selId) select(rec.data.id);
  const g = groundAt(e); if (!g) return;
  drag = { id: rec.data.id, start: g, x0: rec.data.x, d0: rec.data.d, moved: false, pid: e.pointerId, before: snapshot() };
  e.stopPropagation(); e.preventDefault();
}, true);
addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.pid) return;
  const g = groundAt(e); if (!g) return;
  const rec = items.get(drag.id); if (!rec) return;
  const nx = snap(drag.x0 + g.x - drag.start.x), nd = snap(drag.d0 - (g.z - drag.start.z));
  if (nx !== rec.data.x || nd !== rec.data.d) { rec.data.x = nx; rec.data.d = nd; place(rec); drag.moved = true; updateSelFields(); }
});
const endPointer = e => {
  activePointers.delete(e.pointerId);
  if (drag && e.pointerId === drag.pid) { if (drag.moved) commit(drag.before); drag = null; tap = null; return; }
  if (editing && tap && !tap.hit && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 6) select(null);
  tap = null;
};
addEventListener('pointerup', endPointer); addEventListener('pointercancel', endPointer);

addEventListener('keydown', e => {
  if (!editing || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
  const rec = selId && items.get(selId); if (!rec) return;
  if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); return duplicateSel(); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return deleteSel(); }
  if (e.key === 'Escape') return select(null);
  if (e.key.toLowerCase() === 'r') return mutate(() => { rec.data.rot = ((rec.data.rot + (e.shiftKey ? 15 : -15)) + 540) % 360 - 180; place(rec); });
  const nudge = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (nudge) { e.preventDefault(); mutate(() => { rec.data.x += nudge[0]; rec.data.d += nudge[1]; place(rec); }); }
});

/* ============ stand-here view: see the venue from eye level at any spot ============ */
const EYE = 5.6, WALK_FOV = 72;
let walk = null;        // { yaw, pitch, back: { p, t, fov } } while standing
let walkPick = false;   // waiting for a tap to choose where to stand
const _m4 = new THREE.Matrix4(), _p3 = new THREE.Vector3(), _q4 = new THREE.Quaternion(), _s3 = new THREE.Vector3();
const walkQuat = () => new THREE.Quaternion().setFromEuler(new THREE.Euler(walk.pitch, walk.yaw, 0, 'YXZ'));

// Where would a person stand if they tapped here? Floors and platforms (stage, runway, dance floor) count; roofs, walls and furniture don't.
function standPoint(e) {
  aim(e);
  const groups = []; for (const r of items.values()) groups.push(r.group);
  for (const h of raycaster.intersectObjects(groups, true)) {
    const o = h.object;
    if (!h.face || !o.visible || o.userData.people || h.point.y > 6 || h.face.normal.y < .9) continue;
    if (o.isInstancedMesh) {
      const k = o.userData.k;
      if (k !== 'floor' && k !== 'tile') {
        if (k !== 'ivory' && k !== 'box' && k !== 'darkBox') continue;
        o.getMatrixAt(h.instanceId, _m4); _m4.decompose(_p3, _q4, _s3);
        if (_s3.x < 6 || _s3.z < 6) continue;
      }
    } else if (o.geometry.type !== 'PlaneGeometry') continue;
    return h.point.clone();
  }
  return raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3());
}
function walkTo(pt, dur = 1000) {
  const from = camera.position, dx = pt.x - from.x, dz = pt.z - from.z, dist = Math.hypot(dx, dz);
  if (walk && dist > 140) { pt.x = from.x + dx / dist * 140; pt.z = from.z + dz / dist * 140; pt.y = 0; }
  pt.x = clamp(pt.x, -115, 115); pt.z = clamp(pt.z, -265, 70);
  tween = { kind: 'walk', t0: performance.now(), dur, p0: camera.position.clone(), p1: new THREE.Vector3(pt.x, pt.y + EYE, pt.z), q0: camera.quaternion.clone(), fov0: camera.fov };
}
function enterWalk(pt) {
  if (editing) setEditing(false);
  if (!walk) {
    const dx = pt.x - camera.position.x, dz = pt.z - camera.position.z;
    walk = { yaw: Math.atan2(-dx, -dz), pitch: 0, fov: WALK_FOV, back: { p: camera.position.clone(), t: controls.target.clone(), fov: camera.fov } };
    controls.enabled = false;
    document.body.classList.add('walking'); $('#walkBar').hidden = false; $('#stand').classList.add('on');
    document.querySelectorAll('#views button').forEach(b => b.classList.remove('on'));
    if (SMALL) { $('#hud').classList.add('collapsed'); $('#hudToggle').textContent = '▸'; }
  }
  walkPick = false; document.body.classList.remove('picking');
  walkTo(pt, 1300);
}
function exitWalk(flyBack = true) {
  walkPick = false; document.body.classList.remove('picking', 'walking');
  $('#walkBar').hidden = true; $('#stand').classList.remove('on');
  if (!walk) return;
  const back = walk.back; walk = null; tween = null;
  camera.fov = back.fov; camera.updateProjectionMatrix();
  controls.enabled = true;
  if (flyBack) {
    // look at the spot we were standing on from the old map viewpoint
    const here = new THREE.Vector3(camera.position.x, 0, camera.position.z), offset = back.p.clone().sub(back.t);
    controls.target.copy(here); flyTo(here.clone().add(offset), here, 1200);
  }
}
$('#stand').onclick = () => {
  if (walk || walkPick) return exitWalk();
  if (editing) setEditing(false);
  walkPick = true; document.body.classList.add('picking'); $('#stand').classList.add('on');
  toast('Tap the spot where you want to stand');
};
$('#walkExit').onclick = () => exitWalk();
$('#walkFwd').onclick = () => walkStep(1, 0);
function walkStep(fwd, side, len = 6) {
  if (!walk) return;
  const fx = -Math.sin(walk.yaw), fz = -Math.cos(walk.yaw);
  const p = tween?.kind === 'walk' ? tween.p1 : camera.position;
  walkTo(new THREE.Vector3(p.x + (fx * fwd - fz * side) * len, p.y - EYE, p.z + (fz * fwd + fx * side) * len), 450);
}

// taps and look-around drags
const touchPts = new Map();
let press = null, pinch = null, lastTap = null;
appEl.addEventListener('pointerdown', e => {
  if (tween && !tween.kind) tween = null;                     // grabbing the map cancels a fly-to
  touchPts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (editing) { press = null; return; }
  if (touchPts.size === 1) press = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
  else { press = null; if (walk && touchPts.size === 2) { const [a, b] = [...touchPts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), fov: walk.fov }; } }
});
addEventListener('pointermove', e => {
  const pt = touchPts.get(e.pointerId); if (!pt) return;
  pt.x = e.clientX; pt.y = e.clientY;
  if (walk && pinch && touchPts.size === 2) {
    const [a, b] = [...touchPts.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
    walk.fov = clamp(pinch.fov * pinch.d / Math.max(d, 1), 28, 90); return;
  }
  if (!press || press.id !== e.pointerId) return;
  if (Math.hypot(e.clientX - press.x0, e.clientY - press.y0) > 8) press.moved = true;
  if (walk && press.moved) {
    const k = THREE.MathUtils.degToRad(walk.fov) / H();          // drag the scene, like Street View
    walk.yaw += (e.clientX - press.x) * k; walk.pitch = clamp(walk.pitch + (e.clientY - press.y) * k, -1.25, 1.25);
  }
  press.x = e.clientX; press.y = e.clientY;
});
const endPress = e => {
  touchPts.delete(e.pointerId); if (touchPts.size < 2) pinch = null;
  if (!press || press.id !== e.pointerId) return;
  const tapped = e.type === 'pointerup' && !press.moved && performance.now() - press.t < 500;
  press = null;
  if (!tapped || editing || tour || exporting || e.target !== renderer.domElement) return;
  if (walk || walkPick) { const pt = standPoint(e); if (pt) walk ? walkTo(pt) : enterWalk(pt); return; }
  const now = performance.now();                                 // double-tap the map = stand there
  if (lastTap && now - lastTap.t < 380 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30) { lastTap = null; const pt = standPoint(e); if (pt) enterWalk(pt); }
  else lastTap = { t: now, x: e.clientX, y: e.clientY };
};
addEventListener('pointerup', endPress); addEventListener('pointercancel', endPress);
appEl.addEventListener('wheel', e => { if (!walk) return; e.preventDefault(); walk.fov = clamp(walk.fov + e.deltaY * .04, 28, 90); }, { passive: false });
addEventListener('keydown', e => {
  if (!walk || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') return exitWalk();
  if (k === 'arrowup' || k === 'w') walkStep(1, 0, 4); else if (k === 'arrowdown' || k === 's') walkStep(-1, 0, 4);
  else if (k === 'a') walkStep(0, -1, 4); else if (k === 'd') walkStep(0, 1, 4);
  else if (k === 'arrowleft') walk.yaw += .2; else if (k === 'arrowright') walk.yaw -= .2; else return;
  e.preventDefault();
});

/* ============ celebration effects used by the film: petal shower, cold pyro, fireworks ============ */
const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const FX = (() => {
  const stageG = new THREE.Group(); scene.add(stageG);
  const NP = 520, petals = new THREE.InstancedMesh(new THREE.PlaneGeometry(.42, .3), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), NP);
  const pc = new THREE.Color(), PCOL = [0xc2182b, 0xe23a4e, 0xf7a8b5, 0xfff3ee, 0xb3121f];
  for (let i = 0; i < NP; i++) petals.setColorAt(i, pc.set(PCOL[i % 5]).multiplyScalar(.85));
  petals.frustumCulled = false; petals.visible = false; petals.raycast = () => {}; stageG.add(petals);
  const NF = 8, PER = 110, pyroGeo = new THREE.BufferGeometry();
  pyroGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NF * PER * 3), 3));
  const pyro = new THREE.Points(pyroGeo, new THREE.PointsMaterial({ map: poolTex, size: .55, color: new THREE.Color(0xfff0c8).multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  pyro.frustumCulled = false; pyro.visible = false; pyro.raycast = () => {}; stageG.add(pyro);
  const NB = 11, NPB = 230, fwGeo = new THREE.BufferGeometry();
  fwGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NB * NPB * 3), 3));
  fwGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(NB * NPB * 3), 3));
  const fw = new THREE.Points(fwGeo, new THREE.PointsMaterial({ map: poolTex, size: 9, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
  fw.frustumCulled = false; fw.visible = false; fw.raycast = () => {}; scene.add(fw);
  const FCOL = [[1, .8, .35], [1, .25, .3], [1, .55, .75], [1, 1, .9], [.5, 1, .6], [.6, .7, 1]], o = new THREE.Object3D();
  return {
    // f.petals: 0..1 density · f.pyro(k): seconds since fountain k lit (<0 = off) · f.fireworks: seconds since the finale began (<0 = off)
    update(t, f) {
      const st = [...items.values()].find(r => r.data.type === 'stage');
      if (st) { stageG.position.copy(st.group.position); stageG.rotation.copy(st.group.rotation); }
      petals.visible = !!st && f.petals > 0;
      if (petals.visible) {
        const n = Math.floor(NP * f.petals); petals.count = n;
        for (let i = 0; i < n; i++) {
          const sp = 2.6 + hash(i) * 2.2, y = 23 - ((t * sp + hash(i + .5) * 23) % 23);
          o.position.set(-12 + hash(i * 3.1) * 30 + Math.sin(t * .9 + i) * .8, y, -15 + hash(i * 7.7) * 30 + Math.cos(t * .7 + i * 1.3) * .8);
          o.rotation.set(t * (1 + hash(i * 1.7) * 2) + i, t * .8 + i * 2, i);
          o.updateMatrix(); petals.setMatrixAt(i, o.matrix);
        }
        petals.instanceMatrix.needsUpdate = true;
      }
      pyro.visible = !!st && !!f.pyro;
      if (pyro.visible) {
        const a = pyroGeo.attributes.position;
        for (let k = 0; k < NF; k++) {
          const lit = f.pyro(k), bx = 12 + Math.floor(k / 2) * 8, bz = (k % 2 ? 1 : -1) * 5.9;
          for (let j = 0; j < PER; j++) {
            const id = k * PER + j, L = .75 + hash(id) * .5, born = hash(id * 2.3) * L;
            if (lit < born) { a.setXYZ(id, 0, -50, 0); continue; }
            const age = (lit - born) % L, vx = (hash(id * 5.1) - .5) * 5, vz = (hash(id * 9.3) - .5) * 5, vy = 15 + hash(id * 3.7) * 9;
            a.setXYZ(id, bx + vx * age, 1.2 + vy * age - 11 * age * age, bz + vz * age);
          }
        }
        a.needsUpdate = true;
      }
      fw.visible = f.fireworks >= 0;
      if (fw.visible) {
        const a = fwGeo.attributes.position, c = fwGeo.attributes.color;
        for (let b = 0; b < NB; b++) {
          const age = f.fireworks - (1.2 + b * .7), col = FCOL[b % 6];
          const cx = -110 + hash(b * 4.1) * 220, cy = 72 + hash(b * 6.3) * 58, cz = -(215 + hash(b * 8.9) * 75);
          for (let j = 0; j < NPB; j++) {
            const id = b * NPB + j;
            if (age < 0 || age > 2.6) { a.setXYZ(id, 0, -500, 0); c.setXYZ(id, 0, 0, 0); continue; }
            const th = hash(id * 1.3) * 6.283, ph = Math.acos(2 * hash(id * 2.9) - 1), sp = (j % 3 ? 40 : 22) + hash(id * 4.7) * 22, k = (1 - Math.exp(-2 * age)) / 2;
            a.setXYZ(id, cx + Math.sin(ph) * Math.cos(th) * sp * k, cy + Math.cos(ph) * sp * k - 7 * age * age, cz + Math.sin(ph) * Math.sin(th) * sp * k);
            const fade = Math.max(0, 1 - age / 2.6) ** 1.5 * 3.4 * (.7 + .3 * Math.sin(age * 30 + j));
            c.setXYZ(id, col[0] * fade, col[1] * fade, col[2] * fade);
          }
        }
        a.needsUpdate = true; c.needsUpdate = true;
      }
    },
    off() { petals.visible = pyro.visible = fw.visible = false; }
  };
})();

/* ============ the film: a cinematic tour of every zone ============
   Shot list follows how wedding films cover a venue: establishing aerials, a gimbal walk
   through the entrance, wide / medium / tight on the stage, then décor details and a pull-back.
   Coordinates are [x, height, depth-from-front]. `on` ties a shot to an item, so it follows if that zone is moved. */
const ANCHOR = { gate: [0, 0], stage: [-56, 58], standing: [4.5, 59], dj: [-58, 87.5], dining: [0, 135] };
const SHOTS = [
  { dur: 6, night: false, fov: 38, pos: [[150, 180, -75], [112, 160, -55]], look: [[0, 0, 96], [0, 0, 100]], card: 'title' },
  { dur: 7, night: true, fov: 40, pos: [[-125, 105, -95], [-78, 62, -52]], look: [[0, 6, 92], [-6, 8, 88]], cap: ['The venue by night', '140 × 200 ft · five zones'] },
  { dur: 8, night: true, fov: 62, on: 'gate', pos: [[-1.5, 7, -38], [-2.3, 6.9, -6], [-2.4, 6.9, 27]], look: [[0, 11, 0], [0, 8, 30], [3, 7.5, 62]], cap: ['Entrance', 'Red tunnel under a ceiling of lights'] },
  { dur: 6, night: true, fov: 50, on: 'standing', pos: [[34, 6.5, 17], [27, 24, 10]], look: [[-12, 11, 58], [-16, 9, 58]], cap: ['Varmala ceremony', () => `${STAT.chairs} seats · ≈${STAT.standing} standing`] },
  { dur: 8, night: true, fov: 58, on: 'stage', pos: [[-8, 6.8, 58], [-41, 7.2, 58]], look: [[-58, 9.5, 58], [-58, 10, 58]], fx: { pyroSeq: true }, cap: ['Bridal runway', 'Canopy of fairy lights · cold-pyro fountains'] },
  { dur: 7, night: true, fov: 42, on: 'stage', pos: [[-40, 8.2, 47], [-36, 8, 58], [-40, 8.6, 69]], look: [[-57, 8.6, 58], [-57, 8.6, 58]], fx: { petals: true, pyro: true }, cap: ['Varmala stage', '24 × 16 ft · red velvet behind gold jali arches'] },
  { dur: 6, night: true, fov: 62, on: 'stage', pos: [[-57, 10.3, 58], [-60, 12.2, 58]], look: [[-10, 5, 58], [-12, 6.5, 58]], fx: { petals: true, pyro: true }, cap: ['From the stage', 'What the couple will see'] },
  { dur: 7, night: true, fov: 50, on: 'dj', pos: [[-41, 6.6, 77], [-36, 8.5, 88], [-42, 10, 98.5]], look: [[-58, 3, 87.5], [-58, 3.5, 87.5]], cap: ['DJ & dance floor', 'LED floor · moving heads · two screens'] },
  { dur: 7, night: true, fov: 55, pos: [[28, 6.5, 43], [37, 6.7, 86]], look: [[56, 4.2, 50], [47, 5, 93]], cap: ['Buffet & live counters', () => `${STAT.counters} stations in a U · service lane behind`] },
  { dur: 9, night: true, fov: 60, on: 'dining', pos: [[-16.1, 6.4, 95], [-16.1, 6.7, 152]], look: [[-13, 8, 140], [-9, 8, 195]], cap: ['Dining pandal', () => `${STAT.tables} tables · ${STAT.seats} seats under red drapes`] },
  { dur: 4.5, night: true, fov: 44, on: 'dining', pos: [[-30.4, 5.6, 102.5], [-30.4, 5.2, 112.5]], look: [[-33.2, 7.6, 123.3], [-33.6, 7.9, 123.3]], cap: ['Chandeliers & centrepieces', 'Tables for four with candles and a red runner'] },
  { dur: 9.5, night: true, fov: 48, pos: [[18, 24, 18], [42, 62, -55], [60, 95, -120]], look: [[0, 16, 100], [0, 38, 130], [0, 45, 140]], fx: { fireworks: true }, card: 'end' },
];
const TOUR_LEN = SHOTS.reduce((s, x) => s + x.dur, 0);
let film = null, tour = null, exporting = false;

function filmBegin() {
  let t0 = 0;
  const shots = SHOTS.map((s, i) => {
    const rec = s.on && [...items.values()].find(r => r.data.type === s.on), a = s.on ? ANCHOR[s.on] : null;
    if (rec) rec.group.updateMatrixWorld(true);
    const conv = ([x, y, d]) => { const v = new THREE.Vector3(x, y, -d); return rec ? rec.group.localToWorld(v.set(x - a[0], y, -(d - a[1]))) : v; };
    const out = { ...s, i, t0, cp: new THREE.CatmullRomCurve3(s.pos.map(conv)), cl: new THREE.CatmullRomCurve3(s.look.map(conv)) };
    t0 += s.dur; return out;
  });
  film = { shots, keep: { night, p: camera.position.clone(), t: controls.target.clone(), fov: camera.fov, q: camera.quaternion.clone() } };
  controls.enabled = false; cinePass.enabled = true; tween = null;
}
function filmEnd() {
  if (!film) return;
  const k = film.keep; film = null;
  FX.off(); cinePass.enabled = false;
  setNight(k.night);
  camera.position.copy(k.p); camera.quaternion.copy(k.q); controls.target.copy(k.t); camera.fov = k.fov; camera.aspect = W() / H(); camera.updateProjectionMatrix();
  controls.enabled = !walk;
}
const shotAt = t => { const s = film.shots; for (let i = s.length - 1; i >= 0; i--) if (t >= s[i].t0) return s[i]; return s[0]; };
function tourApply(t) {
  const s = shotAt(t), ts = t - s.t0, u = Math.min(1, ts / s.dur), e = u * u * (3 - 2 * u) * .35 + u * .65;
  if (night !== s.night) setNight(s.night);
  camera.position.copy(s.cp.getPoint(e));
  const fov = camera.aspect >= 1 ? s.fov : Math.min(82, s.fov * 1.45);
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  camera.lookAt(s.cl.getPoint(e));
  animate(t);
  const fx = s.fx || {};
  FX.update(t, {
    petals: fx.petals ? Math.min(1, .25 + ts / 3) : 0,
    pyro: fx.pyroSeq ? k => ts - (1.6 + Math.floor(k / 2) * 1.25) : fx.pyro ? () => ts + 10 : null,
    fireworks: fx.fireworks ? ts : -1,
  });
  renderer.toneMappingExposure = s.night ? .78 : .85; bloom.strength = s.night ? .42 : .12; bloom.threshold = s.night ? .86 : .9;
  cinePass.uniforms.time.value = t;
}
// Letterbox, captions, title cards and fades — drawn over the live view and burnt into exported frames.
function drawCine(g, w, h, t, clear) {
  if (clear) g.clearRect(0, 0, w, h);
  const s = shotAt(t), ts = t - s.t0, land = w >= h, u = Math.min(w, h) / 1080 * (land ? 1 : 1.5), last = s.i === film.shots.length - 1;
  const bar = land ? Math.max(0, (h - w / 2.39) / 2) : 0;
  const dip = 1 - Math.max(0, Math.min(1, ts / (s.i === 0 ? 1.2 : .3), (s.dur - ts) / (last ? 1.8 : .3)));
  const ca = Math.max(0, Math.min(1, (ts - .5) / .6, (s.dur - .5 - ts) / .5));
  g.save(); g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = 14 * u; g.textBaseline = 'alphabetic';
  if (s.cap && ca > 0) {
    const x = w * .06, y = h - bar - 78 * u, sub = typeof s.cap[1] === 'function' ? s.cap[1]() : s.cap[1];
    g.globalAlpha = ca; g.textAlign = 'left';
    g.fillStyle = '#e8c36a'; g.fillRect(x, y - 62 * u, 54 * u, 3 * u);
    g.font = `600 ${52 * u}px Georgia, "Times New Roman", serif`; g.fillStyle = '#fff'; g.fillText(s.cap[0], x, y - 10 * u);
    g.font = `${29 * u}px -apple-system, "Segoe UI", Roboto, sans-serif`; g.fillStyle = 'rgba(255,255,255,.9)'; g.fillText(sub, x, y + 32 * u);
  }
  if (s.card) {
    const a = s.card === 'title' ? Math.max(0, Math.min(1, (ts - .8) / .8, (s.dur - .6 - ts) / .6)) : Math.max(0, Math.min(1, (ts - 4.2) / 1.2));
    g.globalAlpha = a; g.textAlign = 'center';
    const cy = h * (s.card === 'title' ? .47 : .44);
    { const gr = g.createRadialGradient(w / 2, cy, 0, w / 2, cy, 560 * u); gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.shadowBlur = 0; g.fillStyle = gr; g.fillRect(0, 0, w, h); g.restore(); }
    if (s.card === 'end') { g.font = `600 ${62 * u}px "Kohinoor Devanagari", "Noto Sans Devanagari", serif`; g.fillStyle = '#fff'; g.fillText('शुभ विवाह', w / 2, cy - 92 * u); }
    g.font = `italic 600 ${112 * u}px Georgia, "Times New Roman", serif`; g.fillStyle = '#f0cf7e'; g.fillText('Poonam & Rishi', w / 2, cy + 20 * u);
    g.fillStyle = '#e8c36a'; g.fillRect(w / 2 - 60 * u, cy + 52 * u, 120 * u, 3 * u);
    g.font = `${26 * u}px -apple-system, "Segoe UI", Roboto, sans-serif`; g.fillStyle = 'rgba(255,255,255,.92)';
    try { g.letterSpacing = `${6 * u}px`; } catch {}
    g.fillText(s.card === 'title' ? 'A WALK THROUGH THE VENUE' : 'WE CAN’T WAIT TO CELEBRATE WITH YOU', w / 2, cy + 104 * u);
    try { g.letterSpacing = '0px'; } catch {}
  }
  g.restore();
  if (dip > 0) { g.fillStyle = `rgba(0,0,0,${dip})`; g.fillRect(0, 0, w, h); }
  if (bar) { g.fillStyle = '#000'; g.fillRect(0, 0, w, bar); g.fillRect(0, h - bar, w, bar); }
}
const cineCanvas = $('#cine'), cineCtx = cineCanvas.getContext('2d');
function startTour() {
  if (exporting) return;
  if (walk || walkPick) exitWalk(false);
  if (editing) setEditing(false);
  if (tour) stopTour();
  filmBegin();
  const pr = Math.min(devicePixelRatio, 2); cineCanvas.width = W() * pr; cineCanvas.height = H() * pr;
  tour = { t0: performance.now() };
  document.body.classList.add('cine'); $('#cineBar').hidden = false;
}
function stopTour() {
  if (!tour) return;
  tour = null; filmEnd();
  cineCtx.clearRect(0, 0, cineCanvas.width, cineCanvas.height);
  document.body.classList.remove('cine'); $('#cineBar').hidden = true;
}
const tick = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
// Renders the film frame by frame (not in real time) and encodes it to an H.264 MP4 in the browser.
async function exportVideo({ w = SMALL || COARSE ? 1280 : 1920, h = SMALL || COARSE ? 720 : 1080, fps = 30, bitrate = 9e6, download = true, onProgress } = {}) {
  if (exporting) return null;
  if (!('VideoEncoder' in window)) { toast('This browser cannot save video — use Chrome, Edge or a recent Safari'); return null; }
  if (tour) stopTour();
  if (walk || walkPick) exitWalk(false);
  if (editing) setEditing(false);
  const box = $('#exportBox'), pct = $('#exportPct'), fill = $('#exportFill');
  let cancelled = false, blob = null; $('#exportCancel').onclick = () => { cancelled = true; };
  box.hidden = false; pct.textContent = 'Preparing…'; fill.style.width = '0%';
  const pr = renderer.getPixelRatio();
  exporting = true;
  try {
    const { Muxer, ArrayBufferTarget } = await import('https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/build/mp4-muxer.mjs');
    const cfg = { codec: 'avc1.640028', width: w, height: h, bitrate, framerate: fps };
    if (!(await VideoEncoder.isConfigSupported(cfg)).supported) { cfg.codec = 'avc1.42E028'; if (!(await VideoEncoder.isConfigSupported(cfg)).supported) throw new Error('H.264 encoding is not available here'); }
    const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: 'avc', width: w, height: h }, fastStart: 'in-memory' });
    let err = null;
    const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { err = e; } });
    enc.configure(cfg);
    filmBegin();
    renderer.setPixelRatio(1); renderer.setSize(w, h, false); composer.setPixelRatio(1); composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const out = document.createElement('canvas'); out.width = w; out.height = h;
    const g = out.getContext('2d'), total = Math.ceil(TOUR_LEN * fps);
    for (let i = 0; i < total && !cancelled; i++) {
      if (err) throw err;
      const t = i / fps;
      tourApply(t); composer.render();
      g.drawImage(renderer.domElement, 0, 0, w, h); drawCine(g, w, h, t, false);
      const frame = new VideoFrame(out, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      enc.encode(frame, { keyFrame: i % (fps * 2) === 0 }); frame.close();
      if (i % 2 === 0 || enc.encodeQueueSize > 5) {
        do await tick(); while (enc.encodeQueueSize > 5 && !err);
        const p = (i + 1) / total; pct.textContent = `${Math.round(p * 100)}% · frame ${i + 1} of ${total}`; fill.style.width = `${p * 100}%`; onProgress?.(p);
      }
    }
    if (!cancelled) { await enc.flush(); if (err) throw err; muxer.finalize(); blob = new Blob([muxer.target.buffer], { type: 'video/mp4' }); }
    enc.close();
  } catch (e) { console.error(e); toast('Could not save the video: ' + (e.message || e)); }
  finally {
    renderer.setPixelRatio(pr); renderer.setSize(W(), H()); composer.setPixelRatio(pr); composer.setSize(W(), H());
    filmEnd(); exporting = false; box.hidden = true;
  }
  if (blob && download) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'poonam-rishi-wedding-film.mp4'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast(`Film saved · ${(blob.size / 1048576).toFixed(0)} MB`);
  }
  return blob;
}
// One composed frame of the film as a JPEG data URL (used for posters and checks).
function filmStill(t, w = 1280, h = 720) {
  const pr = renderer.getPixelRatio(); exporting = true; filmBegin();
  renderer.setPixelRatio(1); renderer.setSize(w, h, false); composer.setPixelRatio(1); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  const out = document.createElement('canvas'); out.width = w; out.height = h; const g = out.getContext('2d');
  tourApply(t); composer.render(); g.drawImage(renderer.domElement, 0, 0, w, h); drawCine(g, w, h, t, false);
  renderer.setPixelRatio(pr); renderer.setSize(W(), H()); composer.setPixelRatio(pr); composer.setSize(W(), H());
  filmEnd(); exporting = false;
  return out.toDataURL('image/jpeg', .88);
}
$('#film').onclick = startTour;
$('#cineStop').onclick = stopTour;
$('#cineSave').onclick = () => exportVideo();
addEventListener('keydown', e => { if (e.key === 'Escape' && tour) stopTour(); });

/* ============ UI wiring ============ */
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600); }

function setEditing(on) {
  if (on && (walk || walkPick)) exitWalk();
  editing = on;
  $('#editor').hidden = !on; $('#edit').classList.toggle('on', on);
  document.body.classList.toggle('editing', on);
  selBox.visible = on && !!selId;
  if (on && SMALL) $('#hud').classList.add('collapsed');
  if (on) { renderSel(); renderItemList(); }
}
document.querySelectorAll('#views button').forEach(b => b.onclick = () => go(b.dataset.v));
$('#mode').onclick = () => setNight(!night);
$('#people').onclick = () => setPeople(!peopleOn);
$('#pandal').onclick = () => setPandal(!pandalOn);
$('#lbl').onclick = () => { labelsOn = !labelsOn; applyLabelVisibility(); };
$('#edit').onclick = () => setEditing(!editing);
$('#edClose').onclick = () => setEditing(false);
$('#hudToggle').onclick = () => { const c = $('#hud').classList.toggle('collapsed'); $('#hudToggle').textContent = c ? '▸' : '▾'; };
$('#snap').onclick = () => {
  const vis = selBox.visible; selBox.visible = false;
  composer.render();
  const a = document.createElement('a'); a.href = renderer.domElement.toDataURL('image/png');
  a.download = `poonam-rishi-${document.querySelector('#views .on')?.dataset.v || 'view'}${night ? '-night' : ''}.png`; a.click();
  selBox.visible = vis;
};
$('#undo').onclick = undo;
$('#itemList').onchange = e => select(e.target.value || null, true);
$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify({ app: 'poonam-rishi-venue', version: 1, items: JSON.parse(snapshot()) }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'poonam-rishi-layout.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const j = JSON.parse(await file.text()), arr = sanitize(Array.isArray(j) ? j : j.items);
    if (!arr) throw new Error('no items');
    const before = snapshot(); loadLayout(arr); commit(before); toast(`Imported ${arr.length - 1} items`);
  } catch { toast('That file is not a venue layout'); }
};
$('#shareBtn').onclick = async () => {
  const url = `${location.origin}${location.pathname}#L=${await encodeLayout()}`;
  try { await navigator.clipboard.writeText(url); toast('Share link copied — anyone opening it sees this layout'); }
  catch { prompt('Copy this link:', url); }
};
$('#resetBtn').onclick = () => {
  if (!confirm('Reset to the original sketch layout? Your changes can still be undone.')) return;
  const before = snapshot(); selId = null; loadLayout(defaultLayout()); commit(before); toast('Layout reset');
};
{
  const lib = $('#lib');
  for (const [type, p] of LIBRARY) {
    const b = document.createElement('button'); const i = document.createElement('span'); i.textContent = TYPES[type].icon;
    b.append(i, p && type === 'dining' ? 'Small dining block' : TYPES[type].name);
    b.onclick = () => addItem(type, p); lib.appendChild(b);
  }
}

addEventListener('resize', () => {
  camera.aspect = W() / H(); camera.updateProjectionMatrix();
  renderer.setSize(W(), H()); composer.setSize(W(), H()); labelRenderer.setSize(W(), H());
});

/* ============ start ============ */
let initial = null, fromLink = false;
if (location.hash.startsWith('#L=')) {
  try { initial = await decodeLayout(location.hash.slice(3)); fromLink = true; } catch { initial = null; }
  history.replaceState(null, '', location.pathname + location.search);
}
initial = initial || loadLocal() || defaultLayout();
setNight(false);
setPandal(pandalOn, false);
loadLayout(initial);
setPeople(peopleOn);
if (fromLink) { saveLocal(); setTimeout(() => toast('Opened a shared layout'), 800); }
camera.position.set(...VIEWS.aerial.p); controls.target.set(...VIEWS.aerial.t);
document.querySelector('#views [data-v="aerial"]').classList.add('on');
applyLabelVisibility();

const clock = new THREE.Clock(), camDist = new THREE.Vector3();
let ledT = 0;
function animate(t) {
  if (night && Math.abs(t - ledT) > .09) { ledT = t; drawLedFloor(t); }
  if (night) for (const b of beams) { const p = b.userData.phase; b.rotation.set(b.userData.dir * (.35 + .25 * Math.sin(t * 1.3 + p)), 0, .45 * Math.sin(t * .9 + p * 1.7)); }
}
function loop() {
  requestAnimationFrame(loop);
  if (exporting) return;
  if (tour) {
    const tt = (performance.now() - tour.t0) / 1000;
    if (tt < TOUR_LEN) { tourApply(tt); composer.render(); drawCine(cineCtx, cineCanvas.width, cineCanvas.height, tt, true); return; }
    stopTour(); toast('That was the film — “Play film”, then “Save as video” to keep it');
  }
  const t = clock.getElapsedTime();
  if (tween) {
    const k = Math.min(1, (performance.now() - tween.t0) / tween.dur), e = ease(k);
    camera.position.lerpVectors(tween.p0, tween.p1, e);
    if (tween.kind === 'walk') { if (walk) camera.quaternion.slerpQuaternions(tween.q0, walkQuat(), Math.min(1, e * 1.6)); }
    else controls.target.lerpVectors(tween.q0, tween.t1, e);
    if (k >= 1) tween = null;
  }
  if (walk) {
    if (!tween) camera.quaternion.copy(walkQuat());
    if (Math.abs(camera.fov - walk.fov) > .05) { camera.fov += (walk.fov - camera.fov) * .2; camera.updateProjectionMatrix(); }
  }
  animate(t);
  if (controls.enabled) {
    controls.update();
    const tx = clamp(controls.target.x, -170, 170), tz = clamp(controls.target.z, -320, 120);   // keep the site in reach
    if (tx !== controls.target.x || tz !== controls.target.z) { camera.position.x += tx - controls.target.x; camera.position.z += tz - controls.target.z; controls.target.x = tx; controls.target.z = tz; }
  }
  if (labelsOn) {
    const reach = walk ? 75 : Math.max(90, camera.position.distanceTo(controls.target) * 1.45);
    for (const o of labelObjs) o.element.style.opacity = o.getWorldPosition(camDist).distanceTo(camera.position) < reach ? '1' : '0';
  }
  composer.render();
  if (labelsOn) labelRenderer.render(scene, camera);
}
loop();
const ld = $('#loading'); ld.style.opacity = 0; setTimeout(() => ld.remove(), 700);
window.__venue = { go, setNight, filmStill, startTour, stopTour, exportVideo, TOUR_LEN, enterWalk, exitWalk, get walk() { return walk; }, camera, controls, setPandal, setPeople, select, addItem, items, encodeLayout, get layout() { return layout; }, setEditing };
