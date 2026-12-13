// 5~10구역 60판 만들기 (개발용). 실행: node tools/build-zones.js
// 생성기로 구역마다 후보를 만들고, 난이도 점수가 1판 → 10판으로 오르도록 골라 game.html 의 LEVELS 뒤에 넣는다.
// 1판 연습 판(5-1, 6-1, 8-1, 9-1)은 사람이 만든 작은 판. 이미 넣은 판이 있으면 바꿔 넣는다.
const fs = require('fs'), path = require('path');
const { Engine, generate, ZONES } = require('./generate.js');
const ROOT = path.join(__dirname, '..'), FILE = path.join(ROOT, 'game.html');

const PRACTICE = {
  5: { w: 4, h: 5, sources: [{ col: 1 }], pots: [{ col: 1, target: 6 }], rocks: [], slots: [[2, 1], [1, 3]], inventory: { tank2: 1 }, solution: [{ cell: [2, 1], piece: 'tank2' }],
    tip: { ko: '저수조: 눈금 칸만큼 물을 가두고 남는 물만 아래로 보내요', en: 'Tank: holds water up to its marks and lets only the rest fall' } },
  6: { w: 4, h: 5, sources: [{ col: 1 }], pots: [{ col: 0, target: 4 }, { col: 2, target: 4 }], rocks: [], ice: [[3, 0, 2], [3, 2, 1]], slots: [[1, 1], [2, 3]], inventory: { split: 1 }, solution: [{ cell: [1, 1], piece: 'split' }],
    tip: { ko: '얼음: 물이 모자라면 막혀요. 금 1줄은 2, 금 2줄은 4 이상이면 녹아요', en: 'Ice blocks weak flows. 1 crack melts at 2, 2 cracks at 4' } },
  8: { w: 4, h: 5, sources: [{ col: 0 }, { col: 2, color: 'purple' }], pots: [{ col: 0, target: 8 }, { col: 1, target: 8, color: 'purple' }], rocks: [], slots: [[1, 2], [2, 0]], inventory: { trough: 1 }, solution: [{ cell: [1, 2], piece: 'trough', dir: 'left' }],
    tip: { ko: '화분은 테두리와 같은 색 물만 받아요. 두 색이 만나면 섞여서 실패', en: 'Capsules take only their own color. If two colors meet, they mix and the stage fails' } },
  9: { w: 4, h: 5, sources: [{ col: 1 }], pots: [{ col: 0, target: 4 }, { col: 2, target: 4 }], rocks: [], valves: [[2, 2, 0]], switches: [[2, 0, 0]], slots: [[1, 1], [0, 3]], inventory: { split: 1 }, solution: [{ cell: [1, 1], piece: 'split' }],
    tip: { ko: '물이 스위치를 지나면 같은 모양의 밸브가 열려요', en: 'Water through a switch opens the valve with the same shape' } },
};
const TIPS = {
  7: { ko: '점 4개가 찍힌 조각은 고정이라 옮기거나 돌릴 수 없어요', en: 'Pieces with 4 dots are fixed: they cannot be moved or turned' },
};
// 구역마다 2판 → 10판 목표 점수
const TARGET = { 5: [22, 36], 6: [24, 38], 7: [28, 42], 8: [28, 45], 9: [30, 46], 10: [33, 50] };
// 구역의 새 요소를 실제로 쓰는 판만 고른다
const hasTank = lv => Object.keys(lv.inventory).some(Engine.isTank) || (lv.fixed || []).some(f => Engine.isTank(f.piece));
const USES = {
  5: lv => hasTank(lv) && lv.solution.some(s => Engine.isTank(s.piece)),
  6: lv => (lv.ice || []).length > 0,
  7: lv => (lv.fixed || []).length > 0 && (lv.ice || []).length > 0 && hasTank(lv),
  8: lv => lv.sources.some(s => s.color === 'purple'),
  9: lv => (lv.valves || []).length > 0,
  10: lv => Engine.newKinds(lv) >= 3,
};
function zoneLevels(z) {
  const groups = [[], []];
  for (let g = 0; g < 2; g++) for (let i = 0; groups[g].length < 70 && i < 3000; i++) {
    const lv = generate(ZONES[z][g], `zone${z}-g${g}-${i}`, 300);
    if (lv && USES[z](lv)) groups[g].push(lv);
  }
  const used = new Set(), out = [];
  const [lo, hi] = TARGET[z];
  for (let n = 2; n <= 10; n++) {
    const want = lo + (hi - lo) * (n - 2) / 8, pool = n <= 3 ? groups[0] : groups[1];
    const prev = out.length ? out[out.length - 1]._score : 0;
    let best = null;
    pool.forEach((lv, i) => { if (used.has(lv)) return; const d = Math.abs(lv._score - want) + (lv._score < prev ? 50 : 0); if (!best || d < best.d) best = { lv, d }; });
    used.add(best.lv); out.push(best.lv);
  }
  let first;
  if (PRACTICE[z]) first = Object.assign({}, PRACTICE[z], { practice: true });
  else { // 7, 10구역 1판: 쉬운 판 중 점수가 가장 낮은 것
    first = groups[0].filter(lv => !used.has(lv)).sort((a, b) => a._score - b._score)[0];
    if (TIPS[z]) first.tip = TIPS[z];
  }
  return [first].concat(out).map((lv, i) => {
    const o = { id: `${z}-${i + 1}`, w: lv.w, h: lv.h, sources: lv.sources, pots: lv.pots, rocks: lv.rocks || [], slots: lv.slots, inventory: lv.inventory };
    ['ice', 'valves', 'switches', 'fixed'].forEach(k => { if (lv[k] && lv[k].length) o[k] = lv[k]; });
    o.solution = lv.solution; o.hintCell = lv.solution[0].cell; o.tip = lv.tip || null;
    if (lv.practice) o.practice = true;
    return o;
  });
}
let html = fs.readFileSync(FILE, 'utf8');
const a = html.indexOf('const LEVELS = ['), b = html.indexOf('\n];', a);
let body = html.slice(a, b).split('\n').filter(l => !/"id":"(5|6|7|8|9|10)-/.test(l));
const lines = [];
for (let z = 5; z <= 10; z++) {
  const ls = zoneLevels(z);
  ls.forEach(lv => {
    const r = Engine.solve(lv, 2), d = Engine.difficulty(lv, r);
    if (r.count !== 1 || !r.emptySlot) throw new Error(lv.id + ' 정답 1개가 아님');
    lines.push('  ' + JSON.stringify(lv) + ',');
    console.log(lv.id, `${lv.w}x${lv.h}`, '자리', lv.slots.length, '점수', d.score);
  });
}
if (!body[body.length - 1].trim().endsWith(',')) body[body.length - 1] += ',';
html = html.slice(0, a) + body.concat(lines).join('\n') + html.slice(b);
fs.writeFileSync(FILE, html);
console.log('game.html 에 5~10구역 60판을 넣었습니다');
