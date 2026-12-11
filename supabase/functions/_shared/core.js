// 자동 생성 파일: 직접 고치지 마세요. game.html 을 고친 뒤 node tools/export-shared.js 로 다시 만듭니다.
/* eslint-disable */
// 게임 CONFIG 중 규칙에 쓰이는 값
const CONFIG = {
  "VERSION": "0.9.0",
  "SOURCE_AMOUNT": 8,
  "ICE_MELT": [
    2,
    4
  ],
  "VALVE_MAX_PASSES": 10,
  "STARS3_MAX_FLOWS": 1,
  "STARS2_MAX_FLOWS": 3,
  "HINT_STAR_CAP": 2,
  "ONLINE": {
    "SUPABASE_URL": "https://rfjhhtdnyuwszujqjuvj.supabase.co",
    "SUPABASE_KEY": "sb_publishable_xYz8PdVHtko0r2cNXG5JUA_fK6gjeTR",
    "LEAGUE_COINS": [
      10,
      6,
      3
    ],
    "LEAGUE_MIN_PLAYERS": 3,
    "MAX_FRIENDS": 50,
    "REQUEST_DAYS": 7,
    "RENAME_DAYS": 30,
    "REPORT_HIDE": 3,
    "SUBMIT_PER_MIN": 20,
    "MIN_TIME_MS": 3000,
    "SUBMIT_GRACE_SEC": 120,
    "RANK_CACHE_SEC": 30,
    "SYNC_RETRY_SEC": [
      5,
      30,
      120,
      600
    ],
    "NICK_MIN": 2,
    "NICK_MAX": 12,
    "GOOGLE": true,
    "EMAIL": false,
    "SHARE_URL": "https://jaehun-213.github.io/flowcraft/",
    "REDIRECT_URL": ""
  }
};
// ==ENGINE START==
// 물 흐름 엔진 (중력식 단면, 칸 단위 합산): 화면과 상관없는 순수 계산. 게임, 편집기, 풀이 검사기, 생성기가 같이 쓴다.
// 좌표 (r 행, c 열), r=0 이 맨 위. 물은 위에서 아래로 떨어진다. 반사는 없다.
// 판을 그래프로 만든다: 노드 = (칸, 들어온 쪽). 들어온 쪽 'T' 위에서, 'L' 왼쪽 옆에서, 'R' 오른쪽 옆에서,
// 'X' 는 저수조·얼음처럼 칸 전체의 합계로 정해지는 칸의 '합계 노드'.
// 앞 노드부터 차례로(위상 정렬) 들어온 물을 모두 더한 뒤 내보낸다. 순서를 만들 수 없으면 '맴도는 물'.
const Engine = (() => {
  const CFG = typeof CONFIG !== 'undefined' ? CONFIG : {};
  const SOURCE_AMOUNT = CFG.SOURCE_AMOUNT || 8;       // 샘 하나가 내는 물의 양
  const ICE_MELT = CFG.ICE_MELT || [2, 4];            // 얇은 얼음, 두꺼운 얼음이 녹는 물의 양(이상)
  const VALVE_PASSES = CFG.VALVE_MAX_PASSES || 10;    // 밸브를 열고 다시 계산하는 최대 횟수
  const EPS = 0.001;
  const TYPES = ['trough', 'split', 'merge', 'pump', 'tank1', 'tank2', 'tank3', 'tank4'];
  const DIRS = { trough: ['left', 'right'], split: [null], merge: [null], pump: ['left', 'right'], tank1: [null], tank2: [null], tank3: [null], tank4: [null] };
  const COLORS = ['cyan', 'purple'];                  // 색이 없는 샘·화분은 청록
  const SIDE_Y = 0.6; // 옆으로 드나드는 물의 높이(칸 안 비율). 그림과 맞춤
  const key = (r, c) => r + ',' + c;
  const isTank = t => !!t && t.slice(0, 4) === 'tank';
  const tankCap = t => +t.slice(4);
  const colorIdx = c => c === 'purple' ? 1 : 0;
  // 칸 종류
  const K_EMPTY = 0, K_ROCK = 1, K_ICE = 2, K_VALVE = 3, K_SWITCH = 4;
  const SOFT = { ice: 1, valve: 1 }; // 물이 더 오면 사라질 수 있는 막힘 (풀이 검사기가 중간에 잘라 내지 않음)

  // 판마다 한 번만 만드는 정보
  const prepCache = new WeakMap();
  function prep(level) {
    let P = prepCache.get(level);
    if (P) return P;
    const W = level.w, H = level.h, N = W * H;
    const kind = new Uint8Array(N), extra = new Int8Array(N);
    const inB = (r, c) => r >= 0 && c >= 0 && r < H && c < W;
    (level.rocks || []).forEach(([r, c]) => { if (inB(r, c)) kind[r * W + c] = K_ROCK; });
    (level.ice || []).forEach(([r, c, t]) => { if (inB(r, c)) { kind[r * W + c] = K_ICE; extra[r * W + c] = t === 2 ? 2 : 1; } });
    (level.valves || []).forEach(([r, c, s]) => { if (inB(r, c)) { kind[r * W + c] = K_VALVE; extra[r * W + c] = s || 0; } });
    (level.switches || []).forEach(([r, c, s]) => { if (inB(r, c)) { kind[r * W + c] = K_SWITCH; extra[r * W + c] = s || 0; } });
    const fixed = [];
    (level.fixed || []).forEach(f => { const [r, c] = f.cell; if (inB(r, c)) fixed.push([r * W + c, { type: f.piece, dir: f.dir || DIRS[f.piece][0], fixed: true }]); });
    const potIdx = new Int8Array(W).fill(-1);
    level.pots.forEach((p, i) => { if (p.col >= 0 && p.col < W) potIdx[p.col] = i; });
    P = { W, H, N, kind, extra, fixed, potIdx };
    prepCache.set(level, P);
    return P;
  }

  // 물 한 번 계산 (밸브 열림 상태 open 고정)
  function pass(level, P, pc, pend, open) {
    const { W, H, N, kind, extra, potIdx } = P, M = N * 4;
    const port = (r, c, e) => e === 0 ? [c + .5, r] : e === 1 ? [c, r + SIDE_Y] : [c + 1, r + SIDE_Y];
    // 다음 칸으로 가는 길 하나: to(노드 번호, 판 밖·끝이면 -1), pts(그림 경로), f(양 비율), end(끝난 이유)
    function go(r, c, e, pts, f) {
      if (r >= 0 && c >= 0 && r < H && c < W) return { to: (r * W + c) * 4 + e, pts, f };
      if (r >= H && e === 0) {
        const pi = potIdx[c];
        if (c >= 0 && c < W && pi >= 0) return { to: -1, end: 'pot', pot: pi, pts: pts.concat([[c + .5, H + .2]]), f };
        return { to: -1, end: 'out', pts: pts.concat([[c + .5, H + .05]]), f };
      }
      return { to: -1, end: 'out', pts, f };
    }
    const down = (r, c, pts) => go(r + 1, c, 0, pts, 1);
    function edgesOf(id) {
      const cell = id >> 2, e = id & 3, r = (cell / W) | 0, c = cell - r * W, k = kind[cell];
      const pt = e === 3 ? null : port(r, c, e);
      if (k === K_ROCK) return [{ to: -1, end: 'rock', pts: [pt], f: 1 }];
      if (pend[cell]) return [{ to: -1, end: 'pending', pause: cell, pts: [pt], f: 1 }];
      if (k === K_VALVE && !open[extra[cell]]) return [{ to: -1, end: 'valve', pts: [pt], f: 1 }];
      const p = pc[cell];
      if (k === K_ICE || (p && isTank(p.type))) { // 칸 전체 합계로 정해지는 칸
        if (e !== 3) return [{ to: cell * 4 + 3, pts: [pt, [c + .5, r + .35]], f: 1 }];
        return [down(r, c, k === K_ICE ? [[c + .5, r + .35], [c + .5, r + 1]] : [[c + .5, r + .72], [c + .5, r + 1]])];
      }
      if (!p) {
        if (e === 0) {
          if (k === K_EMPTY) { // 빈칸: 옆 칸의 합류 깔때기 날개에 받힐 수 있다 (왼쪽 우선)
            for (const mc of [c - 1, c + 1]) {
              if (mc < 0 || mc >= W) continue;
              const nc = r * W + mc;
              if (pend[nc]) return [{ to: -1, end: 'pending', pause: nc, pts: [pt], f: 1 }];
              const q = pc[nc];
              if (q && q.type === 'merge') return [go(r + 1, mc, 0, [pt, [c + .5, r + .25], [mc + .5, r + .55], [mc + .5, r + 1]], 1)];
            }
          }
          return [down(r, c, [pt, [c + .5, r + 1]])];
        }
        return [down(r, c, [pt, [c + .5, r + .75], [c + .5, r + 1]])];
      }
      if (p.type === 'merge') return [down(r, c, e === 0 ? [pt, [c + .5, r + 1]] : [pt, [c + .5, r + SIDE_Y], [c + .5, r + 1]])];
      if (p.type === 'trough') {
        const sx = p.dir === 'left' ? -1 : 1, low = sx < 0 ? 1 : 2;
        if (e === low) return [{ to: -1, end: 'trough', pts: [pt], f: 1 }];
        const pts = [pt, e === 0 ? [c + .5, r + .55] : [c + .5 - sx * .4, r + .443], [c + .5 + sx * .4, r + .657], [c + (sx > 0 ? 1 : 0), r + SIDE_Y]];
        return [go(r, c + sx, sx > 0 ? 1 : 2, pts, 1)];
      }
      if (p.type === 'split') {
        if (e !== 0) return [{ to: -1, end: 'split', pts: [pt], f: 1 }];
        return [-1, 1].map(sx => go(r, c + sx, sx > 0 ? 1 : 2, [pt, [c + .5, r + .45], [c + .5, r + SIDE_Y], [c + (sx > 0 ? 1 : 0), r + SIDE_Y]], .5));
      }
      // pump: 반으로 줄여 대각선 위 칸에 옆으로 넣음
      const sx = p.dir === 'left' ? -1 : 1;
      return [go(r - 1, c + sx, sx > 0 ? 1 : 2, [pt, e !== 0 ? [c + .5, r + SIDE_Y] : [c + .5, r + .6], [c + .5, r - 1 + SIDE_Y], [c + (sx > 0 ? 1 : 0), r - 1 + SIDE_Y]], .5)];
    }
    // 1) 물이 갈 수 있는 노드와 길을 모두 찾는다 (얼음은 녹는다고 보고, 닫힌 밸브는 막힌 것으로)
    const outs = new Array(M), seen = new Uint8Array(M), indeg = new Int32Array(M), stack = [];
    const aC = new Float64Array(M), aP = new Float64Array(M), arr = new Float64Array(M).fill(Infinity);
    const inSegs = new Array(M);
    const streams = [], leaks = [], paused = [], mixed = [];
    const potAmt = level.pots.map(() => 0), potMask = level.pots.map(() => 0);
    const cellMask = new Uint8Array(N), cellAmt = {}, tanks = {}, ice = {}, iceT = {}, switchHits = [];
    level.sources.forEach(s => { const id = s.col * 4; if (!seen[id]) { seen[id] = 1; stack.push(id); } });
    while (stack.length) {
      const id = stack.pop(), E = edgesOf(id);
      outs[id] = E;
      for (const ed of E) if (ed.to >= 0) { indeg[ed.to]++; if (!seen[ed.to]) { seen[ed.to] = 1; stack.push(ed.to); } }
    }
    const pathLen = pts => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; };
    const addIn = (to, seg, c, p) => {
      aC[to] += c; aP[to] += p;
      const t = seg.t0 + seg.len; if (t < arr[to]) arr[to] = t;
      (inSegs[to] || (inSegs[to] = [])).push(seg);
    };
    const markCell = (cell, mask, x, y) => {
      const m = cellMask[cell] | mask;
      if (m === 3 && cellMask[cell] !== 3 && mask !== 3 && !mixed.some(q => q.cell === cell)) mixed.push({ x, y, cell }); // 이미 섞여 온 물은 처음 섞인 곳에서만 알림
      cellMask[cell] = m;
    };
    // 샘
    level.sources.forEach(s => {
      const ci = colorIdx(s.color), id = s.col * 4;
      const seg = { pts: [[s.col + .5, -0.25], [s.col + .5, 0]], t0: 0, len: .25, amt: SOURCE_AMOUNT, mask: 1 << ci, end: 'branch' };
      streams.push(seg);
      addIn(id, seg, ci ? 0 : SOURCE_AMOUNT, ci ? SOURCE_AMOUNT : 0);
    });
    // 2) 위상 정렬 순서로 계산
    const queue = [];
    for (let id = 0; id < M; id++) if (seen[id] && indeg[id] === 0) queue.push(id);
    let qi = 0;
    while (qi < queue.length) {
      const id = queue[qi++], E = outs[id], cell = id >> 2, r = (cell / W) | 0, c = cell - r * W;
      let ac = aC[id], ap = aP[id], amt = ac + ap;
      const wet = amt > EPS;
      if (wet) {
        const mask = (ac > EPS ? 1 : 0) | (ap > EPS ? 2 : 0);
        if ((id & 3) !== 3) {
          cellAmt[key(r, c)] = (cellAmt[key(r, c)] || 0) + amt;
          if (mask === 3 && !(inSegs[id] || []).some(sg => sg.mask === 3) && !mixed.some(m => m.cell === cell || m.cell === cell - W)) mixed.push({ x: c + .5, y: r + .5, cell }); // 두 색이 이 노드에서 처음 만남
          markCell(cell, mask, c + .5, r + .5);
          if (kind[cell] === K_SWITCH) switchHits.push({ shape: extra[cell], t: arr[id], cell });
        }
        let scale = 1;
        if ((id & 3) === 3) {
          if (kind[cell] === K_ICE) {
            const melted = amt >= ICE_MELT[extra[cell] - 1] - EPS;
            ice[key(r, c)] = melted; if (melted) iceT[key(r, c)] = arr[id];
            if (!melted) { // 녹지 않음: 들어온 물은 모두 샌 물
              scale = 0;
              (inSegs[id] || []).forEach(sg => { sg.end = 'ice'; const q = sg.pts[sg.pts.length - 1]; leaks.push({ x: q[0], y: q[1], kind: 'ice' }); });
            }
          } else { // 저수조: 용량만큼 가두고 남는 양만 아래로
            const cap = tankCap(pc[cell].type), keep = Math.min(amt, cap);
            tanks[key(r, c)] = { stored: keep, cap, t: arr[id] };
            scale = amt > cap + EPS ? (amt - cap) / amt : 0;
          }
        }
        ac *= scale; ap *= scale;
        const ins = inSegs[id] || [];
        for (const ed of E) {
          const oc = ac * ed.f, op = ap * ed.f, oa = oc + op;
          let seg;
          if (oa <= EPS) seg = null;
          else if (ins.length === 1 && E.length === 1 && ins[0].end === 'branch' && Math.abs(ins[0].amt - oa) < EPS && (id & 3) !== 3) {
            seg = ins[0]; // 그대로 이어지는 물줄기는 한 줄로 이어 그림
            seg.len += pathLen([seg.pts[seg.pts.length - 1]].concat(ed.pts.slice(1)));
            for (let i = 1; i < ed.pts.length; i++) seg.pts.push(ed.pts[i]);
          } else {
            seg = { pts: ed.pts.slice(), t0: arr[id], len: pathLen(ed.pts), amt: oa, mask: (oc > EPS ? 1 : 0) | (op > EPS ? 2 : 0), end: 'branch' };
            streams.push(seg);
          }
          if (ed.to >= 0) { if (seg) addIn(ed.to, seg, oc, op); }
          else if (seg) {
            seg.end = ed.end;
            const q = seg.pts[seg.pts.length - 1];
            if (ed.end === 'pot') { seg.pot = ed.pot; potAmt[ed.pot] += oa; potMask[ed.pot] |= seg.mask; }
            else if (ed.end === 'pending') paused.push(ed.pause);
            else leaks.push({ x: q[0], y: q[1], kind: ed.end });
          }
          if (ed.to >= 0 && --indeg[ed.to] === 0) queue.push(ed.to);
        }
      } else for (const ed of E) if (ed.to >= 0 && --indeg[ed.to] === 0) queue.push(ed.to);
    }
    // 3) 순서를 만들 수 없는 노드에 물이 들어와 있으면 맴도는 물
    let loop = false;
    for (let id = 0; id < M; id++) if (seen[id] && indeg[id] > 0 && aC[id] + aP[id] > EPS) {
      loop = true;
      (inSegs[id] || []).forEach(sg => { if (sg.end === 'branch') sg.end = 'loop'; });
    }
    return { potAmt, potMask, leaks, paused, mixed, loop, streams, cellAmt, tanks, ice, iceT, switchHits };
  }

  // level: {w, h, sources:[{col, color?}], pots:[{col, target, color?}], rocks, slots, ice:[[r,c,1|2]], valves/switches:[[r,c,모양]], fixed:[{cell,piece,dir}]}
  // placed: { "r,c": {type, dir} }  (type 이 null 이면 '비워 두기로 정함')
  // pending: 풀이 검사기 전용. 아직 정하지 않은 놓는 자리 Set. 물이 닿으면 멈추고 알려 준다.
  function simulate(level, placed, pending) {
    const P = prep(level), { W, N } = P;
    const pc = new Array(N), pend = new Uint8Array(N);
    P.fixed.forEach(([cell, p]) => pc[cell] = p);
    for (const k in placed) { const p = placed[k]; if (p && p.type) { const i = k.indexOf(','); pc[+k.slice(0, i) * W + +k.slice(i + 1)] = p; } }
    if (pending) pending.forEach(k => { if (!placed[k]) { const i = k.indexOf(','); pend[+k.slice(0, i) * W + +k.slice(i + 1)] = 1; } });
    // 밸브와 스위치: 모두 닫고 계산 → 물이 지난 스위치의 밸브를 열고 다시 계산 → 바뀌는 게 없을 때까지 (밸브는 한 번 열리면 닫히지 않음)
    const open = [false, false, false];
    const opened = [];
    let res, passes = 0;
    for (;;) {
      res = pass(level, P, pc, pend, open);
      passes++;
      let changed = false;
      for (const h of res.switchHits) if (!open[h.shape]) { open[h.shape] = true; changed = true; opened.push(h.shape); }
      if (!changed || passes >= VALVE_PASSES) break;
    }
    const valveEvents = [];
    res.switchHits.forEach(h => { if (!valveEvents.some(v => v.shape === h.shape)) valveEvents.push({ shape: h.shape, t: h.t }); });
    const potColorOk = level.pots.map((p, i) => res.potMask[i] === 0 || res.potMask[i] === 1 << colorIdx(p.color));
    const potOk = level.pots.map((p, i) => Math.abs(res.potAmt[i] - p.target) < EPS && potColorOk[i]);
    const success = !res.loop && !res.leaks.length && !res.paused.length && !res.mixed.length && potOk.every(Boolean);
    // 물이 더 와도 되돌릴 수 없는 실패 (풀이 검사기가 미리 잘라 낼 때 씀)
    const hardFail = res.loop || res.mixed.length > 0 || potColorOk.some(ok => !ok) || res.leaks.some(l => !SOFT[l.kind]);
    let duration = 0;
    res.streams.forEach(s => { duration = Math.max(duration, s.t0 + s.len); });
    return Object.assign(res, { potOk, potColorOk, success, hardFail, duration, passes, openValves: opened, valveEvents });
  }
  function pathLen(pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; }

  // 풀이 검사기: 물이 닿는 놓는 자리만 그때그때 [비움, 조각 x 방향]으로 나눠 시도. limit 개 찾으면 멈춤.
  // 보관함 개수를 넘는 조합은 시도하지 않는다. 고정 조각은 바꾸지 않는다(놓는 자리가 아님).
  function solve(level, limit = 2, maxNodes = Infinity) {
    const slots = level.slots.map(a => key(a[0], a[1]));
    const inv = {}; TYPES.forEach(t => inv[t] = (level.inventory || {})[t] || 0);
    const placed = {}, pending = new Set(slots), solutions = [];
    let count = 0, nodes = 0, aborted = false;
    function rec() {
      if (count >= limit || aborted) return;
      if (++nodes > maxNodes) { aborted = true; return; }
      const r = simulate(level, placed, pending);
      if (r.hardFail) return;
      for (let i = 0; i < level.pots.length; i++) if (r.potAmt[i] > level.pots[i].target + EPS) return;
      if (!r.paused.length) {
        if (!r.success) return;
        const sol = {}; for (const k in placed) if (placed[k].type) sol[k] = { type: placed[k].type, dir: placed[k].dir };
        solutions.push(sol); count++;
        const left = TYPES.reduce((a, t) => a + inv[t], 0);
        if (left > 0 && pending.size > 0) count = Math.max(count, limit); // 물이 안 닿는 자리에 남은 조각을 놓아도 정답
        return;
      }
      const ck = key((r.paused[0] / level.w) | 0, r.paused[0] % level.w);
      pending.delete(ck);
      placed[ck] = { type: null }; rec(); delete placed[ck];
      for (const t of TYPES) {
        if (inv[t] <= 0 || count >= limit) continue;
        inv[t]--;
        for (const d of DIRS[t]) { placed[ck] = { type: t, dir: d }; rec(); delete placed[ck]; if (count >= limit) break; }
        inv[t]++;
      }
      pending.add(ck);
    }
    rec();
    const emptySlot = !!solutions[0] && slots.some(k => !solutions[0][k]);
    return { count, solutions, emptySlot, nodes, aborted };
  }
  // 새 요소 종류 수 (저수조, 얼음, 두 색 물, 밸브·스위치, 고정 조각)
  function newKinds(level) {
    let n = 0;
    if (TYPES.some(t => isTank(t) && (level.inventory || {})[t] > 0) || (level.fixed || []).some(f => isTank(f.piece))) n++;
    if ((level.ice || []).length) n++;
    if (level.sources.some(s => s.color === 'purple') || level.pots.some(p => p.color === 'purple')) n++;
    if ((level.valves || []).length) n++;
    if ((level.fixed || []).length) n++;
    return n;
  }
  // 난이도 점수 = 탐색한 경우의 수(log2) x 2 + 함정 자리 수 x 3 + 정답 조각 수 x 2 + 화분 수 + 새 요소 종류 수 x 2
  function difficulty(level, res) {
    res = res || solve(level, 2);
    const sol = res.solutions[0] || {};
    const pieces = Object.keys(sol).length, traps = level.slots.length - pieces;
    const parts = { search: Math.log2(Math.max(1, res.nodes)) * 2, traps: traps * 3, pieces: pieces * 2, pots: level.pots.length, kinds: newKinds(level) * 2 };
    const score = Math.round((parts.search + parts.traps + parts.pieces + parts.pots + parts.kinds) * 10) / 10;
    return { score, parts, nodes: res.nodes, traps, pieces };
  }
  // 스테이지의 solution 배열 <-> placed 객체
  function solToPlaced(sol) { const o = {}; (sol || []).forEach(s => o[key(s.cell[0], s.cell[1])] = { type: s.piece, dir: s.dir || null }); return o; }
  function placedToSol(pl) { return Object.entries(pl).filter(([, p]) => p.type && !p.fixed).map(([k, p]) => { const o = { cell: k.split(',').map(Number), piece: p.type }; if (p.dir) o.dir = p.dir; return o; }); }
  // 판 데이터를 고친 뒤(편집기·생성기)에는 forget 으로 미리 만든 정보를 지운다
  const forget = level => prepCache.delete(level);
  return { forget, TYPES, DIRS, COLORS, SOURCE_AMOUNT, ICE_MELT, EPS, SIDE_Y, key, isTank, tankCap, colorIdx, simulate, solve, difficulty, newKinds, solToPlaced, placedToSol };
})();
// ==ENGINE END==
// ==RULES START==
// 판정 규칙 (화면과 상관없는 순수 계산): 별 계산, 오늘의 퍼즐 문제 읽기, 배치 검사, 한국 시간 날짜.
// 브라우저(게임)와 서버(Supabase Edge Function)가 이 코드를 똑같이 쓴다 (node tools/export-shared.js 가 서버용으로 복사).
const Rules = (() => {
  const CFG = typeof CONFIG !== 'undefined' ? CONFIG : {};
  const STARS3 = CFG.STARS3_MAX_FLOWS ?? 1, STARS2 = CFG.STARS2_MAX_FLOWS ?? 3, HINT_CAP = CFG.HINT_STAR_CAP ?? 2;
  const KST_OFFSET_MIN = 9 * 60; // 순위의 '오늘'은 한국 시간 0시~24시
  // 별: 물 흘리기 1번 = 3, 3번 이내 = 2, 그 이상 = 1. 힌트를 산 판은 최대 2
  function stars(flows, hint) {
    let s = flows <= STARS3 ? 3 : flows <= STARS2 ? 2 : 1;
    if (hint) s = Math.min(s, HINT_CAP);
    return s;
  }
  // 오늘의 퍼즐 짧은 글자 → 판 데이터 (tools/generate.js 의 encode 와 짝)
  function decodeDaily(str, id) {
    const PC = { t: 'trough', s: 'split', m: 'merge', p: 'pump' }, DC = { l: 'left', r: 'right' };
    const f = str.split('|'), cells = s => s ? s.split(';').map(x => x.split('.').map(Number)) : [];
    const pcs = s => s ? s.split(';').map(x => { const a = x.split('.'), o = { cell: [+a[0], +a[1]], piece: PC[a[2][0]] }; if (a[2][1]) o.dir = DC[a[2][1]]; return o; }) : [];
    const [w, hh] = f[0].split(',').map(Number), inv = {};
    f[5].split(';').filter(Boolean).forEach(x => { const [k, n] = x.split(':'); inv[PC[k]] = +n; });
    const lv = { id, w, h: hh, sources: f[1].split(';').map(c => ({ col: +c })), pots: f[2].split(';').map(x => { const [c, t] = x.split(':').map(Number); return { col: c, target: t }; }),
      rocks: cells(f[3]), slots: cells(f[4]), inventory: inv, solution: pcs(f[7]), diff: f[8] === 'h' ? 'hard' : 'medium', tip: null };
    const fx = pcs(f[6]); if (fx.length) lv.fixed = fx;
    lv.hintCell = lv.solution[0] ? lv.solution[0].cell : null;
    return lv;
  }
  const dailyId = (date, idx) => 'D' + date.replace(/-/g, '') + '-' + (idx + 1);
  function dailyLevel(data, date, idx) {
    const a = data && Object.prototype.hasOwnProperty.call(data, date) ? data[date] : null;
    if (!a || !Number.isInteger(idx) || idx < 0 || idx >= a.length) return null;
    return decodeDaily(a[idx], dailyId(date, idx));
  }
  // 배치가 판 규칙에 맞는지 (놓는 자리에만, 고정 조각 칸 제외, 보관함 개수 이내, 조각·방향 이름이 맞는지)
  // sol: [{ cell: [r, c], piece, dir }] (Engine.placedToSol 형식). 맞으면 { ok: true, placed }, 아니면 { ok: false, reason }
  function checkPlacement(level, sol) {
    if (!Array.isArray(sol) || sol.length > 64) return { ok: false, reason: 'bad_format' };
    const slots = new Set((level.slots || []).map(([r, c]) => r + ',' + c));
    (level.fixed || []).forEach(f => slots.delete(f.cell[0] + ',' + f.cell[1]));
    const used = {}, placed = {};
    for (const s of sol) {
      if (!s || !Array.isArray(s.cell) || s.cell.length !== 2 || !s.cell.every(Number.isInteger)) return { ok: false, reason: 'bad_format' };
      const k = s.cell[0] + ',' + s.cell[1];
      if (!slots.has(k)) return { ok: false, reason: 'not_slot' };
      if (placed[k]) return { ok: false, reason: 'twice' };
      if (typeof s.piece !== 'string' || !Engine.TYPES.includes(s.piece)) return { ok: false, reason: 'bad_piece' };
      const dirs = Engine.DIRS[s.piece], dir = s.dir == null ? null : s.dir;
      if (!dirs.includes(dir)) return { ok: false, reason: 'bad_dir' };
      used[s.piece] = (used[s.piece] || 0) + 1;
      if (used[s.piece] > ((level.inventory || {})[s.piece] || 0)) return { ok: false, reason: 'too_many' };
      placed[k] = { type: s.piece, dir };
    }
    return { ok: true, placed };
  }
  // 배치 판정: 규칙 검사 + 엔진 계산. { ok, reason, success }
  function judge(level, sol) {
    const c = checkPlacement(level, sol);
    if (!c.ok) return { ok: false, reason: c.reason, success: false };
    const r = Engine.simulate(level, c.placed);
    return { ok: true, reason: r.success ? null : 'not_success', success: !!r.success };
  }
  // 한국 시간 날짜 'YYYY-MM-DD' (ms = Date.now() 같은 시각)
  function kstDate(ms) {
    const d = new Date(ms + KST_OFFSET_MIN * 60000), p = n => String(n).padStart(2, '0');
    return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
  }
  function addDays(date, n) {
    const [y, m, d] = date.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d + n)), p = v => String(v).padStart(2, '0');
    return t.getUTCFullYear() + '-' + p(t.getUTCMonth() + 1) + '-' + p(t.getUTCDate());
  }
  // 그 날짜가 속한 주의 월요일 (주간 순위배틀: 월요일 0시 ~ 일요일 24시)
  function weekStart(date) {
    const [y, m, d] = date.split('-').map(Number), wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = 일요일
    return addDays(date, -((wd + 6) % 7));
  }
  return { stars, decodeDaily, dailyId, dailyLevel, checkPlacement, judge, kstDate, addDays, weekStart, KST_OFFSET_MIN };
})();
// ==RULES END==
export { CONFIG, Engine, Rules };
