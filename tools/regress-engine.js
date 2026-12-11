// 엔진 회귀 테스트: 이전 엔진(backups/game-v0.4.0.html, 줄기별 추적)과 지금 엔진(칸 단위 합산)을 1~4구역 44판 + 무작위 배치 13,200개로 비교. 실행: node tools/regress-engine.js
const fs = require('fs');
const oldHtml = fs.readFileSync(require('path').join(__dirname, '..', 'backups', 'game-v0.4.0.html'), 'utf8');
const ext = (h, file) => h.slice(h.indexOf('// ==ENGINE START=='), h.indexOf('// ==ENGINE END=='));
const OldE = new Function(ext(oldHtml) + '\nreturn Engine;')();
const NewE = new Function((h => h.slice(h.indexOf('const CONFIG = {'), h.indexOf('\n};', h.indexOf('const CONFIG = {')) + 3) + h.slice(h.indexOf('// ==ENGINE START=='), h.indexOf('// ==ENGINE END==')))(fs.readFileSync(require('path').join(__dirname, '..', 'game.html'), 'utf8')) + '\nreturn Engine;')();
const grab = (h, name) => { const a = h.indexOf('const ' + name + ' = ['); return new Function(h.slice(a, h.indexOf('\n];', a) + 3) + '\nreturn ' + name + ';')(); };
const ALL = grab(oldHtml, 'TUTORIALS').concat(grab(oldHtml, 'LEVELS'));
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
let diff = 0, tests = 0;
const same = (a, b) => (a.loop && b.loop) || a.success === b.success && a.loop === b.loop && a.potAmt.every((x, i) => Math.abs(x - b.potAmt[i]) < 1e-6) && (a.leaks.length > 0) === (b.leaks.length > 0);
for (const lv of ALL) {
  const sols = [OldE.solToPlaced(lv.solution)];
  const opts = [null]; OldE.TYPES.forEach(t => OldE.DIRS[t].forEach(d => opts.push({ type: t, dir: d })));
  for (let i = 0; i < 300; i++) { const pl = {}; lv.slots.forEach(([r, c]) => { const o = opts[Math.floor(rnd() * opts.length)]; if (o && rnd() < .6) pl[r + ',' + c] = Object.assign({}, o); }); sols.push(pl); }
  for (const pl of sols) {
    tests++;
    const a = OldE.simulate(lv, pl), b = NewE.simulate(lv, pl);
    if (!same(a, b)) { diff++; if (diff < 6) console.log('다름', lv.id, JSON.stringify(pl), a.potAmt, b.potAmt, a.loop, b.loop, a.leaks.length, b.leaks.length); }
  }
  const s = NewE.solve(lv, 2);
  if (s.count !== 1 || !s.emptySlot) { diff++; console.log('검사기 판정 다름', lv.id, s.count); }
}
console.log(`비교 ${tests}회, 다른 결과 ${diff}`);
