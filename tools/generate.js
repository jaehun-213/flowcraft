// 판 생성기 (개발용, node 로 실행). game.html 안의 엔진과 풀이 검사기를 그대로 쓴다.
//   node tools/generate.js daily 2027-01-15            그날의 오늘의 퍼즐 3문제를 만들어 보여 줌
//   node tools/generate.js year 2026-12-09 365          그날부터 365일 치를 만들어 daily/연도.json 에 저장
//   node tools/generate.js zone 5 40 seed               5구역용 후보 40개를 만들어 candidates/zone5.json 에 저장
// 시드(같은 값을 넣으면 항상 같은 결과가 나오는 난수 시작값) = 날짜 문자열. 같은 날짜는 항상 같은 퍼즐.
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'game.html'), 'utf8');
const cfgSrc = html.slice(html.indexOf('const CONFIG = {'), html.indexOf('\n};', html.indexOf('const CONFIG = {')) + 3);
const engineSrc = html.slice(html.indexOf('// ==ENGINE START=='), html.indexOf('// ==ENGINE END=='));
const { Engine, CONFIG } = new Function(cfgSrc + engineSrc + '\nreturn { Engine, CONFIG };')();
const EPS = Engine.EPS, K = Engine.key;
const sim = (lv, pl) => { Engine.forget(lv); return Engine.simulate(lv, pl); }; // 판을 고치면서 계산하므로 매번 새로

// ---------- 난수 ----------
function rngFrom(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) { h = Math.imul(h ^ str.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19; }
  let a = (h ^ h >>> 16) >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const randInt = (rng, a, b) => a + Math.floor(rng() * (b - a + 1));
const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
function wpick(rng, weights) { // {이름: 가중치}
  const ks = Object.keys(weights).filter(k => weights[k] > 0); let s = 0; ks.forEach(k => s += weights[k]);
  let x = rng() * s; for (const k of ks) { x -= weights[k]; if (x <= 0) return k; } return ks[ks.length - 1];
}
function shuffle(rng, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---------- 판 하나 만들기 ----------
// spec: { w, h, pieces:[min,max], traps:[min,max], slots:[min,max], types:{조각:가중치}, sources:[1개 확률], rocks:[min,max],
//         tanks: 저수조 가중치, ice:[min,max], colors:bool, valves:[min,max], fixed:[min,max], pots:[min,max], score:[min,max], maxNodes }
function build(spec, rng) {
  const W = spec.w, H = spec.h;
  const lv = { id: 'gen', w: W, h: H, sources: [], pots: [], rocks: [], slots: [], inventory: {} };
  const kinds = {}; // "r,c" -> 'rock' | 'ice' | 'valve' | 'switch'
  // 샘
  const two = spec.colors || rng() > (spec.oneSource == null ? .6 : spec.oneSource);
  const c1 = randInt(rng, 0, W - 1);
  lv.sources.push({ col: c1 });
  if (two) {
    const opts = []; for (let c = 0; c < W; c++) if (Math.abs(c - c1) >= 2) opts.push(c);
    lv.sources.push({ col: pick(rng, opts) });
    lv.sources.sort((a, b) => a.col - b.col);
    if (spec.colors) lv.sources[rng() < .5 ? 0 : 1].color = 'purple';
  }
  const placed = {};
  const free = k => !placed[k] && !kinds[k];
  const okState = r => !r.loop && !r.mixed.length && r.leaks.every(l => l.kind === 'out' && l.y > H);
  // 정답 조각을 물이 지나는 칸에 하나씩 놓는다
  const nPieces = randInt(rng, spec.pieces[0], spec.pieces[1]);
  const types = Object.assign({}, spec.types);
  if (spec.tanks) ['tank1', 'tank2', 'tank3', 'tank4'].forEach(t => types[t] = spec.tanks / 4);
  for (let i = 0; i < nPieces; i++) {
    let ok = false;
    for (let tries = 0; tries < 25 && !ok; tries++) {
      const r = sim(lv, placed);
      const wet = Object.keys(r.cellAmt).filter(free);
      if (!wet.length) return null;
      const k = pick(rng, wet), type = wpick(rng, i === 0 && spec.first ? spec.first : types);
      placed[k] = { type, dir: pick(rng, Engine.DIRS[type]) };
      const r2 = sim(lv, placed);
      if (okState(r2) && r2.cellAmt[k] > EPS) ok = true; else delete placed[k];
    }
    if (!ok) return null;
  }
  let r = sim(lv, placed);
  // 얼음: 물이 충분히 지나는 빈칸에 (녹아야 하는 얼음)
  if (spec.ice) {
    lv.ice = [];
    const n = randInt(rng, spec.ice[0], spec.ice[1]);
    const cand = shuffle(rng, Object.keys(r.cellAmt).filter(k => free(k) && r.cellAmt[k] >= 2 - EPS));
    for (const k of cand) {
      if (lv.ice.length >= n) break;
      const [rr, cc] = k.split(',').map(Number), amt = r.cellAmt[k];
      const thick = amt >= 4 - EPS && (rng() < .6 || amt >= 8 - EPS) ? 2 : 1;
      lv.ice.push([rr, cc, thick]); kinds[k] = 'ice';
      const r2 = sim(lv, placed);
      if (!okState(r2)) { lv.ice.pop(); delete kinds[k]; } else r = r2;
    }
    if (lv.ice.length < spec.ice[0]) return null;
  }
  // 밸브와 스위치: 밸브는 물이 지나야 하는 칸, 스위치는 밸브가 닫혀 있어도 물이 닿는 칸
  if (spec.valves) {
    lv.valves = []; lv.switches = [];
    const n = randInt(rng, spec.valves[0], spec.valves[1]);
    for (let s = 0; s < n; s++) {
      let ok = false;
      const cand = shuffle(rng, Object.keys(r.cellAmt).filter(free));
      for (const vk of cand.slice(0, 12)) {
        const [vr, vc] = vk.split(',').map(Number);
        lv.valves.push([vr, vc, s]); kinds[vk] = 'valve';
        const sc = shuffle(rng, Object.keys(r.cellAmt).filter(k => free(k) && k !== vk));
        for (const sk of sc.slice(0, 10)) {
          const [sr, scc] = sk.split(',').map(Number);
          lv.switches.push([sr, scc, s]); kinds[sk] = 'switch';
          const r2 = sim(lv, placed);
          if (okState(r2) && r2.passes >= 2) { ok = true; r = r2; break; }
          lv.switches.pop(); delete kinds[sk];
        }
        if (ok) break;
        lv.valves.pop(); delete kinds[vk];
      }
      if (!ok) break;
    }
    if (lv.valves.length < spec.valves[0]) return null;
    if (!lv.valves.length) { delete lv.valves; delete lv.switches; }
  }
  // 고정 조각: 정답 조각 일부를 판에 박아 둔다
  if (spec.fixed) {
    const n = randInt(rng, spec.fixed[0], spec.fixed[1]);
    const ks = shuffle(rng, Object.keys(placed)).slice(0, Math.min(n, Object.keys(placed).length - 2));
    if (ks.length) lv.fixed = ks.map(k => { const p = placed[k]; delete placed[k]; kinds[k] = 'fixed'; const o = { cell: k.split(',').map(Number), piece: p.type }; if (p.dir) o.dir = p.dir; return o; });
    if (ks.length < spec.fixed[0]) return null;
    r = sim(lv, placed);
  }
  // 화분: 맨 아래로 떨어지는 물을 열마다 받아 목표로 정함 (정수 1~8만)
  lv.pots = []; for (let c = 0; c < W; c++) lv.pots.push({ col: c, target: 0 });
  r = sim(lv, placed);
  if (r.loop || r.mixed.length || r.leaks.length) return null;
  const pots = [];
  lv.pots.forEach((p, i) => {
    const a = r.potAmt[i];
    if (a > EPS) { const o = { col: p.col, target: Math.round(a) }; if (r.potMask[i] === 2) o.color = 'purple'; o._ok = Math.abs(a - Math.round(a)) < EPS && a <= 8 + EPS; pots.push(o); }
  });
  if (!pots.length || pots.some(p => !p._ok) || pots.length < (spec.pots || [1, 4])[0] || pots.length > (spec.pots || [1, 4])[1]) return null;
  pots.forEach(p => delete p._ok);
  lv.pots = pots;
  if (spec.colors && !(pots.some(p => p.color) && pots.some(p => !p.color))) return null; // 두 색 판은 두 색 화분이 모두 있어야 함
  // 바위: 물이 안 지나는 칸에
  const dry = () => { const rr = sim(lv, placed); const o = []; for (let a = 0; a < H; a++) for (let b = 0; b < W; b++) { const k = K(a, b); if (!rr.cellAmt[k] && free(k) && !lv.slots.some(s => s[0] === a && s[1] === b)) o.push(k); } return o; };
  const nRocks = randInt(rng, (spec.rocks || [0, 0])[0], (spec.rocks || [0, 0])[1]);
  shuffle(rng, dry()).slice(0, nRocks).forEach(k => { lv.rocks.push(k.split(',').map(Number)); kinds[k] = 'rock'; });
  // 놓는 자리 = 정답 자리 + 함정 자리
  const solKeys = Object.keys(placed);
  lv.slots = solKeys.map(k => k.split(',').map(Number));
  const nTraps = Math.max(randInt(rng, spec.traps[0], spec.traps[1]), spec.slots[0] - solKeys.length);
  if (solKeys.length + nTraps > spec.slots[1] || solKeys.length + nTraps < spec.slots[0]) return null;
  const wetNow = sim(lv, placed).cellAmt;
  const near = k => { const [a, b] = k.split(',').map(Number); return [[a, b - 1], [a, b + 1], [a - 1, b], [a + 1, b]].some(([x, y]) => wetNow[K(x, y)]); };
  const trapCand = []; for (let a = 0; a < H; a++) for (let b = 0; b < W; b++) { const k = K(a, b); if (free(k)) trapCand.push(k); }
  const addTrap = () => {
    const ws = {}; trapCand.forEach(k => { if (!lv.slots.some(s => K(s[0], s[1]) === k) && free(k)) ws[k] = wetNow[k] ? 4 : near(k) ? 2 : .5; });
    if (!Object.keys(ws).length) return false;
    lv.slots.push(wpick(rng, ws).split(',').map(Number)); return true;
  };
  for (let i = 0; i < nTraps; i++) if (!addTrap()) return null;
  Engine.TYPES.forEach(t => { const n = solKeys.filter(k => placed[k].type === t).length; if (n) lv.inventory[t] = n; });
  // 쓸모없는 조각이 있으면(빼거나 방향을 바꿔도 정답) 정답이 여러 개이므로 미리 버린다
  for (const k of solKeys) {
    const p = placed[k]; delete placed[k];
    const a = sim(lv, placed); placed[k] = p;
    if (a.success) return null;
    if (Engine.DIRS[p.type].length > 1) { const d = p.dir; p.dir = d === 'left' ? 'right' : 'left'; const b = sim(lv, placed); p.dir = d; if (b.success) return null; }
  }
  // 정답이 1개가 될 때까지 다른 정답의 길을 바위로 막거나 함정 자리를 바꿔 본다
  let res;
  for (let fix = 0; fix < 14; fix++) {
    Engine.forget(lv); res = Engine.solve(lv, 2, spec.maxNodes || 60000);
    if (res.aborted || res.count === 0) return null;
    if (res.count === 1) break;
    const alt = res.solutions.find(s => !sameSol(s, placed));
    let done = false;
    if (alt) {
      const ra = sim(lv, alt).cellAmt;
      const cand = Object.keys(ra).filter(k => !wetNow[k] && free(k) && !lv.slots.some(s => K(s[0], s[1]) === k));
      if (cand.length && (rng() < .8 || !Object.keys(alt).some(k => !placed[k]))) { const k = pick(rng, cand); lv.rocks.push(k.split(',').map(Number)); kinds[k] = 'rock'; done = true; }
      else {
        const trapsUsed = Object.keys(alt).filter(k => !placed[k]);
        if (trapsUsed.length) { const k = pick(rng, trapsUsed); lv.slots = lv.slots.filter(s => K(s[0], s[1]) !== k); kinds[k] = 'blocked'; if (!addTrap()) return null; done = true; }
      }
    } else if (res.solutions.length) { // 남은 조각을 물이 안 닿는 자리에 놓아도 되는 경우: 그 자리를 바꿈
      return null;
    }
    if (!done) return null;
    res = null;
  }
  if (!res || res.count !== 1 || !res.emptySlot) return null;
  if (lv.slots.length < spec.slots[0] || lv.slots.length > spec.slots[1]) return null;
  const traps = lv.slots.length - solKeys.length;
  if (traps < spec.traps[0] || traps > spec.traps[1]) return null;
  lv.solution = Engine.placedToSol(placed).sort((a, b) => a.cell[0] - b.cell[0] || a.cell[1] - b.cell[1]);
  lv.hintCell = lv.solution[0].cell;
  lv.tip = null;
  lv.rocks.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const d = Engine.difficulty(lv, res);
  if (spec.score && (d.score < spec.score[0] || d.score > spec.score[1])) return null;
  lv._score = d.score;
  return lv;
}
function sameSol(a, b) {
  const ka = Object.keys(a).filter(k => a[k].type), kb = Object.keys(b).filter(k => b[k].type);
  return ka.length === kb.length && ka.every(k => b[k] && b[k].type === a[k].type && (b[k].dir || null) === (a[k].dir || null));
}
function generate(spec, seedStr, maxTries = 4000) {
  const rng = rngFrom(seedStr);
  for (let i = 0; i < maxTries; i++) { const lv = build(spec, rng); if (lv) { lv._tries = i + 1; return lv; } }
  return null;
}

// ---------- 오늘의 퍼즐 ----------
// 기존 조각 4종, 바위, 고정 조각만 쓴다 (모두가 같은 문제를 받게)
const BASE_TYPES = { trough: 3, split: 2, merge: 1.2, pump: 1 };
function dailySpecs(dateStr) {
  const dow = new Date(dateStr + 'T12:00:00Z').getUTCDay(); // 0 일 1 월 ... 6 토
  const secondHard = [2, 4, 6].includes(dow); // 화목토 어려움, 월수금일 중간
  const M = CONFIG.DAILY_MEDIUM, HMIN = CONFIG.DAILY_HARD_MIN;
  const medium = { w: 6, h: 7, pieces: [3, 4], traps: [2, 3], slots: [5, 6], types: BASE_TYPES, rocks: [1, 4], fixed: [0, 1], score: M, maxNodes: 40000 };
  const med2 = { w: 6, h: 7, pieces: [4, 5], traps: [2, 3], slots: [6, 8], types: BASE_TYPES, rocks: [1, 4], fixed: [0, 1], score: M, maxNodes: 40000 };
  const hard2 = { w: 7, h: 8, pieces: [4, 6], traps: [2, 3], slots: [6, 8], types: BASE_TYPES, rocks: [1, 5], fixed: [0, 1], score: [HMIN, 99], maxNodes: 80000 };
  const hard = { w: 7, h: 8, pieces: [5, 7], traps: [2, 3], slots: [7, 9], types: BASE_TYPES, rocks: [1, 5], fixed: [0, 1], score: [HMIN, 99], maxNodes: 120000 };
  return [['medium', medium], [secondHard ? 'hard' : 'medium', secondHard ? hard2 : med2], ['hard', hard]];
}
function dailyPuzzles(dateStr) {
  return dailySpecs(dateStr).map(([diff, spec], i) => {
    const lv = generate(spec, dateStr + '#' + (i + 1));
    if (!lv) throw new Error('생성 실패 ' + dateStr + ' ' + (i + 1));
    lv.id = 'D' + dateStr.replace(/-/g, '') + '-' + (i + 1); lv.diff = diff;
    return lv;
  });
}
// 판을 짧은 글자로 줄여 저장 (게임의 Daily.decode 와 짝)
// 형식: w,h|샘열들|화분 열:목표;…|바위 r.c;…|자리 r.c;…|보관함 t:n;…|고정 r.c.조각.방향;…|정답 r.c.조각.방향;…|난이도|점수
const PC = { trough: 't', split: 's', merge: 'm', pump: 'p' }, DC = { left: 'l', right: 'r' };
function encode(lv) {
  const cells = a => a.map(x => x[0] + '.' + x[1]).join(';');
  const pc = (cell, piece, dir) => cell[0] + '.' + cell[1] + '.' + PC[piece] + (dir ? DC[dir] : '');
  return [lv.w + ',' + lv.h, lv.sources.map(s => s.col).join(';'), lv.pots.map(p => p.col + ':' + p.target).join(';'), cells(lv.rocks), cells(lv.slots),
    Object.keys(lv.inventory).map(t => PC[t] + ':' + lv.inventory[t]).join(';'), (lv.fixed || []).map(f => pc(f.cell, f.piece, f.dir)).join(';'),
    lv.solution.map(s => pc(s.cell, s.piece, s.dir)).join(';'), lv.diff === 'hard' ? 'h' : 'm', lv._score].join('|');
}
const pad = n => String(n).padStart(2, '0');
const dateAdd = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };

// ---------- 5~10구역 후보 ----------
const T = BASE_TYPES;
const ZONES = {
  5: [{ w: 6, h: 7, pieces: [2, 3], traps: [2, 3], slots: [4, 5], types: T, tanks: 3, rocks: [0, 2], first: { tank1: 1, tank2: 1, tank3: 1, tank4: 1 }, oneSource: 1 },
      { w: 6, h: 7, pieces: [3, 4], traps: [2, 3], slots: [5, 7], types: T, tanks: 2.5, rocks: [1, 4] }],
  6: [{ w: 6, h: 7, pieces: [2, 3], traps: [2, 3], slots: [4, 5], types: T, ice: [1, 2], rocks: [0, 2], oneSource: 1 },
      { w: 6, h: 7, pieces: [3, 4], traps: [2, 3], slots: [5, 7], types: T, ice: [1, 3], tanks: 1.5, rocks: [1, 4] }],
  7: [{ w: 7, h: 8, pieces: [3, 4], traps: [2, 3], slots: [5, 6], types: T, ice: [1, 2], tanks: 1.5, fixed: [1, 1], rocks: [1, 3] },
      { w: 7, h: 8, pieces: [4, 6], traps: [2, 4], slots: [6, 8], types: T, ice: [1, 3], tanks: 2, fixed: [1, 2], rocks: [1, 5] }],
  8: [{ w: 7, h: 8, pieces: [2, 4], traps: [2, 3], slots: [5, 6], types: T, colors: true, rocks: [0, 3] },
      { w: 7, h: 8, pieces: [4, 6], traps: [2, 4], slots: [6, 8], types: T, colors: true, tanks: 1.5, ice: [0, 2], fixed: [0, 1], rocks: [1, 5] }],
  9: [{ w: 7, h: 8, pieces: [2, 4], traps: [3, 4], slots: [5, 7], types: T, valves: [1, 1], rocks: [0, 3] },
      { w: 7, h: 8, pieces: [3, 5], traps: [3, 4], slots: [6, 9], types: T, valves: [1, 2], tanks: 1.2, ice: [0, 2], fixed: [0, 1], rocks: [1, 5] }],
  10: [{ w: 7, h: 8, pieces: [3, 5], traps: [3, 4], slots: [6, 9], types: T, valves: [0, 1], tanks: 1.5, ice: [1, 2], colors: true, fixed: [0, 1], rocks: [1, 4] },
       { w: 7, h: 8, pieces: [3, 5], traps: [3, 4], slots: [6, 9], types: T, valves: [1, 2], tanks: 1.5, ice: [0, 2], fixed: [0, 1], rocks: [1, 5] }],
};

// daily/*.json 을 모두 모아 game.html 의 DAILY_DATA 에 넣는다 (게임이 파일 하나로 인터넷 없이 돌아가게)
function embed() {
  const dir = path.join(ROOT, 'daily'), all = {};
  fs.readdirSync(dir).filter(f => /^\d{4}\.json$/.test(f)).sort().forEach(f => Object.assign(all, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))));
  const file = path.join(ROOT, 'game.html');
  let h = fs.readFileSync(file, 'utf8');
  const a = h.indexOf('// ==DAILY START==\n') + '// ==DAILY START==\n'.length, b = h.indexOf('// ==DAILY END==');
  const body = 'const DAILY_DATA = {\n' + Object.keys(all).sort().map(d => JSON.stringify(d) + ':' + JSON.stringify(all[d])).join(',\n') + '\n};\n';
  h = h.slice(0, a) + body + h.slice(b);
  fs.writeFileSync(file, h);
  const ds = Object.keys(all).sort();
  console.log(`game.html 에 ${ds.length}일 치(${ds[0]} ~ ${ds[ds.length - 1]})를 넣었습니다`);
}
module.exports = { Engine, CONFIG, build, generate, dailyPuzzles, encode, dateAdd, rngFrom, ZONES };

if (require.main === module) {
  const [mode, a1, a2, a3] = process.argv.slice(2);
  if (mode === 'daily') {
    const t0 = Date.now();
    dailyPuzzles(a1).forEach(lv => console.log(lv.id, lv.diff, `${lv.w}x${lv.h}`, '자리', lv.slots.length, '점수', lv._score, '시도', lv._tries, '\n ', encode(lv)));
    console.log((Date.now() - t0) + 'ms');
  } else if (mode === 'range') { // 내부용: 날짜 구간 하나를 만들어 JSON 으로 출력 (year 가 여러 개를 동시에 돌림)
    const out = {};
    for (let i = 0; i < +a2; i++) { const d = dateAdd(a1, i); out[d] = dailyPuzzles(d).map(encode); }
    process.stdout.write(JSON.stringify(out));
  } else if (mode === 'year') {
    const { execFile } = require('child_process');
    const start = a1, days = +a2 || 365, workers = Math.max(1, require('os').cpus().length), per = Math.ceil(days / workers);
    const t0 = Date.now(); let done = 0; const all = {};
    for (let w = 0; w < workers; w++) {
      const s = dateAdd(start, w * per), n = Math.min(per, days - w * per);
      if (n <= 0) { done++; continue; }
      execFile(process.execPath, [__filename, 'range', s, String(n)], { maxBuffer: 1 << 28 }, (err, stdout) => {
        if (err) { console.error(err); process.exit(1); }
        Object.assign(all, JSON.parse(stdout));
        if (++done === workers) {
          const byYear = {};
          Object.keys(all).sort().forEach(d => { const y = d.slice(0, 4); (byYear[y] = byYear[y] || {})[d] = all[d]; });
          fs.mkdirSync(path.join(ROOT, 'daily'), { recursive: true });
          for (const y in byYear) fs.writeFileSync(path.join(ROOT, 'daily', y + '.json'), JSON.stringify(byYear[y], null, 0).replace(/\],"/g, '],\n"'));
          console.log(`${Object.keys(all).length}일 x 3문제 생성, ${((Date.now() - t0) / 1000).toFixed(0)}초`, Object.keys(byYear).map(y => `daily/${y}.json`).join(', '));
          embed();
        }
      });
    }
  } else if (mode === 'embed') {
    embed();
  } else if (mode === 'zone') {
    const z = +a1, n = +a2 || 30, seed = a3 || 'zone';
    const out = [];
    const t0 = Date.now();
    for (let i = 0; out.length < n && i < n * 40; i++) {
      const spec = ZONES[z][out.length < n * .3 ? 0 : 1];
      const lv = generate(spec, `${seed}-${z}-${i}`, 400);
      if (lv) { out.push(lv); process.stderr.write('.'); }
    }
    fs.mkdirSync(path.join(ROOT, 'candidates'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'candidates', 'zone' + z + '.json'), JSON.stringify(out));
    console.log(`\n${z}구역 후보 ${out.length}개, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  } else console.log('사용법: daily 날짜 | year 시작날짜 일수 | zone 구역 개수 시드');
}
