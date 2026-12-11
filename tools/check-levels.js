// 풀이 검사기 + 엔진 자동 테스트 (개발용). 실행: node tools/check-levels.js
//   node tools/check-levels.js          엔진 테스트 + 모든 판 검사 + 난이도 점수 표
//   node tools/check-levels.js --quick  엔진 테스트 + 꾸미기 검사(대비·색·가격)만
// game.html 안의 물 흐름 엔진과 스테이지 데이터를 그대로 꺼내 검사한다(코드가 한 곳에만 있도록).
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'game.html'), 'utf8');
const cfgSrc = html.slice(html.indexOf('const CONFIG = {'), html.indexOf('\n};', html.indexOf('const CONFIG = {')) + 3);
const engineSrc = html.slice(html.indexOf('// ==ENGINE START=='), html.indexOf('// ==ENGINE END=='));
const grab = name => { const a = html.indexOf('const ' + name + ' = ['); return html.slice(a, html.indexOf('\n];', a) + 3); };
const Engine = new Function(cfgSrc + engineSrc + '\nreturn Engine;')();
const TUTORIALS = new Function(grab('TUTORIALS') + '\nreturn TUTORIALS;')();
const LEVELS = new Function(grab('LEVELS') + '\nreturn LEVELS;')();

// 1) 엔진 자동 테스트 (손으로 계산한 판)
let pass = 0, fail = 0;
const L = o => Object.assign({ w: 4, h: 5, rocks: [], slots: [] }, o), P = (type, dir = null) => ({ type, dir });
function t(name, lv, pl, ck) { const r = Engine.simulate(L(lv), pl || {}); let ok = false; try { ok = ck(r); } catch (e) {} if (ok) pass++; else { fail++; console.log('  실패:', name, JSON.stringify({ pot: r.potAmt, leaks: r.leaks, mixed: r.mixed.length, loop: r.loop })); } }
const near = (a, b) => Math.abs(a - b) < 1e-6;
// 기존 조각 (1~4구역 규칙)
t('홈통 오른쪽', { sources: [{ col: 1 }], pots: [{ col: 2, target: 8 }] }, { '2,1': P('trough', 'right') }, r => r.success);
t('홈통 2칸 이어짐', { sources: [{ col: 0 }], pots: [{ col: 2, target: 8 }] }, { '1,0': P('trough', 'right'), '1,1': P('trough', 'right') }, r => r.success);
t('홈통 낮은 쪽으로 들어옴', { sources: [{ col: 0 }], pots: [{ col: 2, target: 8 }] }, { '1,0': P('trough', 'right'), '1,1': P('trough', 'left') }, r => !r.success && r.leaks[0].kind === 'trough');
t('분배 4/4', { sources: [{ col: 1 }], pots: [{ col: 0, target: 4 }, { col: 2, target: 4 }] }, { '2,1': P('split') }, r => r.success);
t('분배 옆 입구', { sources: [{ col: 0 }], pots: [{ col: 3, target: 8 }] }, { '1,0': P('trough', 'right'), '1,1': P('split') }, r => !r.success && r.leaks.some(l => l.kind === 'split'));
t('분배 판 밖', { sources: [{ col: 0 }], pots: [{ col: 1, target: 4 }] }, { '2,0': P('split') }, r => !r.success && r.potAmt[0] === 4);
t('합류 날개로 모음', { sources: [{ col: 1 }], pots: [{ col: 1, target: 8 }] }, { '1,1': P('split'), '3,1': P('merge') }, r => r.success);
t('합류 날개에 조각', { sources: [{ col: 0 }], pots: [{ col: 1, target: 8 }] }, { '2,1': P('merge'), '2,0': P('trough', 'left') }, r => !r.success);
t('합류 옆에서 들어온 물', { sources: [{ col: 0 }], pots: [{ col: 1, target: 8 }] }, { '1,0': P('trough', 'right'), '1,1': P('merge') }, r => r.success);
t('펌프 반으로 올림', { sources: [{ col: 0 }], pots: [{ col: 2, target: 4 }] }, { '3,0': P('pump', 'right'), '2,1': P('trough', 'right') }, r => r.success && r.potAmt[0] === 4);
t('펌프 위로 판 밖', { sources: [{ col: 1 }], pots: [{ col: 2, target: 4 }] }, { '0,1': P('pump', 'right') }, r => !r.success && r.leaks.length === 1);
t('펌프 맴도는 물', { sources: [{ col: 0 }], pots: [{ col: 3, target: 8 }] }, { '3,0': P('pump', 'right'), '3,1': P('pump', 'left') }, r => !r.success && r.loop);
t('바위', { sources: [{ col: 1 }], pots: [{ col: 1, target: 8 }], rocks: [[3, 1]] }, {}, r => !r.success && r.leaks[0].kind === 'rock');
t('합산: 같은 칸에 두 줄기', { sources: [{ col: 1 }], pots: [{ col: 1, target: 8 }] }, { '0,1': P('split'), '1,0': P('trough', 'right'), '1,2': P('trough', 'left') }, r => r.success && r.cellAmt['2,1'] === 8);
// 저수조 (4)
const S2 = { sources: [{ col: 1 }], pots: [{ col: 0, target: 1 }, { col: 1, target: 1 }, { col: 2, target: 1 }, { col: 3, target: 1 }] };
t('저수조: 용량보다 적게 (2 → 저수조3)', S2, { '0,1': P('split'), '1,2': P('split'), '3,3': P('tank3') }, r => near(r.potAmt[3], 0) && near(r.tanks['3,3'].stored, 2) && !r.leaks.some(l => l.x > 3));
t('저수조: 용량과 같게 (4 → 저수조4)', S2, { '0,1': P('split'), '3,0': P('tank4') }, r => near(r.potAmt[0], 0) && near(r.tanks['3,0'].stored, 4) && near(r.potAmt[2], 4));
t('저수조: 용량보다 많게 (4 → 저수조1, 3 내려감)', S2, { '0,1': P('split'), '3,0': P('tank1') }, r => near(r.potAmt[0], 3) && near(r.tanks['3,0'].stored, 1));
t('저수조: 두 줄기 합쳐 넘침 (4+4 → 저수조4, 4 내려감)', S2, { '0,1': P('split'), '1,0': P('trough', 'right'), '1,2': P('trough', 'left'), '1,1': P('tank4') }, r => near(r.potAmt[1], 4) && near(r.tanks['1,1'].stored, 4) && !r.leaks.length);
// 얼음 (4)
const I1 = (ice, pl) => [{ w: 4, h: 5, sources: [{ col: 1 }], pots: [{ col: 0, target: 1 }, { col: 1, target: 4 }, { col: 2, target: 1 }], ice }, pl];
t('얼음: 기준 미만 (1 → 얇은 얼음, 막힘)', ...I1([[3, 0, 1]], { '0,1': P('split'), '1,0': P('split'), '2,1': P('split') }), r => r.ice['3,0'] === false && r.leaks.some(l => l.kind === 'ice') && near(r.potAmt[0], 0));
t('얼음: 정확히 기준 (2 → 얇은 얼음, 녹음)', ...I1([[3, 1, 1]], { '0,1': P('split'), '1,0': P('split') }), r => r.ice['3,1'] === true && near(r.potAmt[1], 2));
t('얼음: 두 줄기 합쳐 기준 넘김 (2+2 → 두꺼운 얼음)', ...I1([[2, 1, 2]], { '0,1': P('split'), '1,0': P('tank2'), '1,2': P('tank2'), '2,0': P('trough', 'right'), '2,2': P('trough', 'left') }), r => r.ice['2,1'] === true && near(r.potAmt[1], 4) && !r.leaks.length);
t('얼음: 두꺼운 얼음은 2로 안 녹음', ...I1([[2, 1, 2]], { '0,1': P('split'), '1,0': P('tank2'), '2,0': P('trough', 'right') }), r => r.ice['2,1'] === false && r.leaks.some(l => l.kind === 'ice') && near(r.potAmt[1], 0));
// 두 색 물 (4)
t('두 색: 제 화분', { sources: [{ col: 1, color: 'purple' }, { col: 3 }], pots: [{ col: 2, target: 8, color: 'purple' }, { col: 3, target: 8 }] }, { '1,1': P('trough', 'right') }, r => r.success);
t('두 색: 남의 화분', { sources: [{ col: 1, color: 'purple' }], pots: [{ col: 2, target: 8 }] }, { '1,1': P('trough', 'right') }, r => !r.success && r.potColorOk[0] === false && near(r.potAmt[0], 8));
t('두 색: 칸에서 섞임', { sources: [{ col: 0 }, { col: 2, color: 'purple' }], pots: [{ col: 1, target: 8 }] }, { '1,0': P('trough', 'right'), '1,2': P('trough', 'left') }, r => !r.success && r.mixed.length === 1 && r.hardFail);
t('두 색: 깔때기에서 섞임', { sources: [{ col: 0 }, { col: 2, color: 'purple' }], pots: [{ col: 1, target: 16 }] }, { '2,1': P('merge') }, r => !r.success && r.mixed.length >= 1);
// 밸브와 스위치 (4)
t('밸브: 스위치를 안 지남', { sources: [{ col: 1 }], pots: [{ col: 1, target: 8 }], valves: [[2, 1, 0]], switches: [[2, 3, 0]] }, {}, r => !r.success && r.leaks.some(l => l.kind === 'valve'));
t('밸브: 스위치를 지나 열림', { sources: [{ col: 1 }], pots: [{ col: 0, target: 4 }, { col: 2, target: 4 }], valves: [[3, 2, 0]], switches: [[2, 0, 0]] }, { '0,1': P('split') }, r => r.success && r.passes === 2);
t('밸브: 2단계 연쇄', { sources: [{ col: 1 }], pots: [{ col: 0, target: 4 }, { col: 2, target: 4 }], valves: [[1, 2, 0], [3, 0, 1]], switches: [[1, 0, 0], [2, 2, 1]] }, { '0,1': P('split') }, r => r.success && r.passes === 3);
t('밸브: 스위치가 밸브 아래라 못 엶', { sources: [{ col: 1 }], pots: [{ col: 1, target: 8 }], valves: [[1, 1, 0]], switches: [[3, 1, 0]] }, {}, r => !r.success && r.leaks.some(l => l.kind === 'valve'));
// 고정 조각
{
  const lv = L({ sources: [{ col: 0 }], pots: [{ col: 2, target: 8 }], fixed: [{ cell: [1, 0], piece: 'trough', dir: 'right' }], slots: [[1, 1], [3, 3]], inventory: { trough: 1 } });
  const s = Engine.solve(lv, 2);
  if (s.count === 1 && !s.solutions[0]['1,0'] && s.solutions[0]['1,1']) pass++; else { fail++; console.log('  실패: 고정 조각은 검사기가 바꾸지 않음'); }
  if (Engine.simulate(lv, {}).cellAmt['1,1'] === 8) pass++; else { fail++; console.log('  실패: 고정 조각으로 흐름'); }
}
console.log(`엔진 테스트: 통과 ${pass} / 실패 ${fail}`);

// 2) 꾸미기 검사: 물 색과 바탕 대비 4.5:1 이상, 장식에 실패색(#FF6B5A)과 비슷한 빨간 계열 없음, 그라데이션 없음, 가격·해금 표
{
  const DECO = new Function(html.slice(html.indexOf('// ==DECO START=='), html.indexOf('// ==DECO END==')) + '\nreturn DECO;')();
  const COLsrc = html.slice(html.indexOf('const COL = {'), html.indexOf('};', html.indexOf('const COL = {')) + 2);
  const COL = new Function(COLsrc + '\nreturn COL;')();
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const lum = h => { const [r, g, b] = rgb(h).map(c => c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4)); return .2126 * r + .7152 * g + .0722 * b; };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
  const hsl = h => { const [r, g, b] = rgb(h), mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; if (!d) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1)); let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; if (hh < 0) hh += 360; return [hh, s, l]; };
  // 판 테마 개편 명세의 색 규칙: 장식 색은 물(청록·보라)·성공·실패색과 색상 25도 이상 떨어지거나 채도 40% 이하. 빨강·분홍·주홍 계열(색상 320~22도, 채도 30% 초과)은 금지
  let dp = 0, df = 0; const ck = (ok, msg) => { if (ok) dp++; else { df++; console.log('  실패:', msg); } };
  const KEY = [COL.water, COL.purple, COL.ok, COL.bad].map(c => hsl(c)[0]);
  const hueDiff = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
  const colorOk = c => { const [h, s] = hsl(c); return s <= .4 || KEY.every(k => hueDiff(h, k) >= 25); };
  const redFamily = c => { const [h, s] = hsl(c); return s > .3 && (h >= 320 || h <= 22); };
  const CFG = new Function(cfgSrc + '\nreturn CONFIG;')();
  const blend = (top, a, under) => '#' + rgb(top).map((c, i) => Math.round((c * a + rgb(under)[i] * (1 - a)) * 255).toString(16).padStart(2, '0')).join('');
  const themes = DECO.items.filter(i => i.kind === 'theme');
  const rows = [];
  themes.forEach(t => {
    const pal = Object.values(t.pal || {}), all = [t.bg, t.grid, t.deco].concat(pal);
    all.forEach(c => { ck(colorOk(c), `${t.id} 색 ${c}: 물·성공·실패색과 너무 가까움`); ck(!redFamily(c), `${t.id} 빨간 계열 색 ${c}`); });
    // 판 안쪽: 배경 그림의 어떤 색이 비쳐도(덮개 BOARD_SHADE) 물·보라와 대비 4.5 이상
    const under = pal.length ? pal : [t.bg];
    const inner = under.map(c => blend(t.bg, pal.length ? CFG.BOARD_SHADE : 1, c));
    const cw = Math.min(...inner.map(c => contrast(COL.water, c))), cp = Math.min(...inner.map(c => contrast(COL.purple, c)));
    // 글자 뒤 반투명 판: 글자색(물 색 92%) 대비 4.5 이상
    const panel = under.map(c => blend(t.bg, pal.length ? CFG.PANEL_ALPHA : 1, c));
    const ct = Math.min(...panel.map(c => contrast(blend(COL.water, .92, c), c)));
    rows.push(`  ${t.id.padEnd(14)} 판 안쪽 최저 대비 물 ${cw.toFixed(1)}:1 보라 ${cp.toFixed(1)}:1 · 글자 ${ct.toFixed(1)}:1`);
    ck(cw >= 4.5, `${t.id} 물 대비 ${cw.toFixed(2)}`); ck(cp >= 4.5, `${t.id} 보라 물 대비 ${cp.toFixed(2)}`); ck(ct >= 4.5, `${t.id} 글자 대비 ${ct.toFixed(2)}`);
  });
  const SPEC = { fx_glow: 0, fx_particles: 40, fx_ribbon: 60, fx_circuit: 90, win_glow: 0, win_ripple: 30, win_bloom: 50, win_constellation: 80, th_lab: 0, th_deep: 60, th_orbit: 80, th_desert: 100, th_iceplanet: 120, th_greenhouse: 150, th_ruins: 120, th_neon: 140, th_nebula: 160, th_ink: 180, th_dragon: 200, cap_cyl: 0, cap_hex: 30, cap_flask: 50, cap_sphere: 70 };
  ck(DECO.items.length === Object.keys(SPEC).length && DECO.items.every(i => SPEC[i.id] === i.price), '가격표가 명세와 다름');
  DECO.kinds.forEach(k => ck(DECO.items.filter(i => i.kind === k && i.price === 0).length === 1, `${k} 무료 기본 항목이 1개가 아님`));
  ck(themes.length === 11, '테마 수 11 아님');
  // 테마 장식 그림(Art.rock, themeDeco, dragonHead) 안에 직접 쓴 색이 없어야 함 (색은 DECO 표에서만)
  const artSrc = html.slice(html.indexOf('  // ---- 꾸미기: 판 테마 ----'), html.indexOf('  // ---- 꾸미기: 캡슐 모양')) + html.slice(html.indexOf('// ==THEMES START=='), html.indexOf('// ==THEMES END=='));
  ck(!/#[0-9A-Fa-f]{3,6}\b/.test(artSrc), '테마 그림 코드에 직접 쓴 색이 있음 (색은 DECO 표의 pal 에서만)');
  // 판 안쪽(칸 위)에는 그라데이션을 쓰지 않음: 그라데이션은 Themes 의 화면 배경·테두리에서만
  const boardSrc = html.slice(html.indexOf('  board(svg, level, opt = {}) {'), html.indexOf('  pot(parent, p, H, i'));
  ck(!/Gradient/.test(boardSrc), '판 안쪽 그리기에 그라데이션이 있음');
  console.log(rows.join('\n'));
  console.log(`꾸미기 검사: 통과 ${dp} / 실패 ${df}`);
  fail += df;
}
if (process.argv.includes('--quick')) process.exit(fail ? 1 : 0);

// 오늘의 퍼즐 검사: node tools/check-levels.js --daily  (게임 안의 문제 묶음을 게임의 decode 로 풀어 모두 검사)
if (process.argv.includes('--daily')) {
  const dsrc = html.slice(html.indexOf('// ==DAILY START=='), html.indexOf('// ==DAILY END=='));
  const DATA = new Function(dsrc + '\nreturn DAILY_DATA;')();
  const a = html.indexOf('const Daily = {'), Daily = new Function('CONFIG', 'DAILY_DATA', html.slice(a, html.indexOf('\n};', a) + 3) + '\nreturn Daily;')({}, DATA);
  const M = new Function(cfgSrc + '\nreturn CONFIG;')();
  let n = 0, badD = 0; const t0 = Date.now(), sc = { medium: [], hard: [] };
  for (const d of Object.keys(DATA)) Daily.levels(d).forEach((lv, i) => {
    n++;
    const r = Engine.solve(lv, 2), s = Engine.difficulty(lv, r).score;
    const ok = r.count === 1 && r.emptySlot && Engine.simulate(lv, Engine.solToPlaced(lv.solution)).success;
    const inRange = lv.diff === 'hard' ? s >= M.DAILY_HARD_MIN : s >= M.DAILY_MEDIUM[0] && s <= M.DAILY_MEDIUM[1];
    const used = new Set(Object.keys(lv.inventory).concat((lv.fixed || []).map(f => f.piece)));
    const onlyBase = [...used].every(t => ['trough', 'split', 'merge', 'pump'].includes(t)) && !lv.ice && !lv.valves && !lv.sources.some(s => s.color);
    if (!ok || !inRange || !onlyBase) { badD++; console.log('  불합격', lv.id, r.count, s); }
    sc[lv.diff].push(s);
  });
  const st = a => `${Math.min(...a)}~${Math.max(...a)} (평균 ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)})`;
  console.log(`오늘의 퍼즐 ${Object.keys(DATA).length}일 ${n}문제 검사: 불합격 ${badD}, ${((Date.now() - t0) / 1000).toFixed(0)}초`);
  console.log(`점수 중간 ${st(sc.medium)}, 어려움 ${st(sc.hard)}`);
  process.exit(badD ? 1 : 0);
}

// 2) 스테이지 검사 + 난이도 점수
let bad = 0;
const rows = [];
for (const lv of TUTORIALS.concat(LEVELS)) {
  const t0 = Date.now(), r = Engine.solve(lv, 2), ms = Date.now() - t0;
  let v;
  if (r.count === 0) v = '정답 0개 (불합격)';
  else if (r.count >= 2) v = '정답 2개 이상 (불합격)';
  else if (!r.emptySlot) v = '정답 1개, 빈 자리 없음 (불합격)';
  else v = '정답 1개, 빈 자리 있음 (합격)';
  if (!v.includes('(합격)')) bad++;
  if (!Engine.simulate(lv, Engine.solToPlaced(lv.solution)).success) { bad++; v += ' / 저장된 정답이 틀림'; }
  const d = Engine.difficulty(lv, r);
  rows.push({ id: lv.id, d });
  console.log(`${lv.id.padEnd(5)} ${lv.w}x${lv.h} 놓는 자리 ${String(lv.slots.length).padStart(2)}  ${v}  점수 ${String(d.score).padStart(5)} (탐색 ${d.nodes}, 함정 ${d.traps}, 조각 ${d.pieces})  ${ms}ms`);
}
console.log(bad ? `불합격 ${bad}개` : `튜토리얼 ${TUTORIALS.length}판 + 스테이지 ${LEVELS.length}판 모두 합격`);
// 구역별 난이도 점수 표
console.log('\n구역별 난이도 점수 (최소 / 평균 / 최대)');
const zones = {};
rows.forEach(({ id, d }) => { const z = id[0] === 'T' ? 'T' : id.split('-')[0]; (zones[z] = zones[z] || []).push(d.score); });
for (const z in zones) { const a = zones[z]; console.log(`${z === 'T' ? '튜토리얼' : z + '구역'}: ${Math.min(...a)} / ${(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1)} / ${Math.max(...a)}   [${a.join(', ')}]`); }
process.exit(fail || bad ? 1 : 0);
