// 2단계 기준(자동 테스트): 기록 합치기와 코인 거래. game.html 안의 Ledger·Merge 코드를 그대로 꺼내 Node 에서 시험
// 실행: node tests/sync-tests.js
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'game.html'), 'utf8');
const cfg = html.slice(html.indexOf('const CONFIG = {'), html.indexOf('\n};', html.indexOf('const CONFIG = {')) + 3);
const src = cfg + html.slice(html.indexOf('// ==SYNC START=='), html.indexOf('// ==SYNC END=='));
const { Ledger, Merge, CONFIG } = new Function(src + '\nreturn { Ledger, Merge, CONFIG };')();
let pass = 0, fail = 0;
const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? '  통과 ' : '  실패 ') + n + (c ? '' : '  → ' + JSON.stringify(x))); };
const SC = CONFIG.STAR_COINS;
const fresh = () => ({ tutorialDone: false, coins: 0, stageCoins: {}, stages: {}, runs: {}, ach: {}, counters: { oneShot: 0 }, daily: {}, dailyCoins: {}, dailyDays: {}, bestStreak: 0, ownedItems: [], ledger: {}, settings: { lang: 'ko' }, last: { chapter: 0 }, equipped: { theme: 'th_lab' } });
// 게임과 같은 방식으로 판 깨기 (stageReward 와 같은 거래 id)
function clear(d, id, stars, flows = 1) {
  const r = d.stages[id] || { cleared: false, stars: 0, minFlows: 0 };
  if (!r.cleared || flows < r.minFlows) r.minFlows = flows;
  r.cleared = true; r.stars = Math.max(r.stars, stars); r.noHint = true; d.stages[id] = r;
  d.stageCoins[id] = Math.max(d.stageCoins[id] || 0, SC[stars]);
  for (let k = 1; k <= stars; k++) Ledger.add(d, `st:${id}:${k}`, SC[k] - SC[k - 1]);
}
console.log('[코인 거래]');
{
  const d = fresh(); clear(d, '1-1', 1); clear(d, '1-1', 3);
  ok(d.coins === SC[3], '별 1 → 별 3 다시 깨면 차액만 (합계 = 별3 코인)', d.coins);
  ok(!Ledger.add(d, 'st:1-1:2', 99) && d.coins === SC[3], '같은 거래 id 는 두 번 안 들어감');
  Ledger.add(d, 'hint:a', -5); Ledger.add(d, 'hint:b', -5);
  ok(d.coins === SC[3] - 10, '힌트 두 번 = 서로 다른 id', d.coins);
}
{
  const old = { tutorialDone: true, coins: 30, stageCoins: { '1-1': 4, '1-2': 2 }, dailyCoins: { '2026-12-09#0': 3, '2026-12-09#bonus': 3 }, ach: { ch1: 1 }, ownedItems: ['th_deep'] };
  Ledger.ensure(old, 'devA', { th_deep: 60 });
  const ids = Object.keys(old.ledger);
  ok(old.coins === 30, '예전 기록: 거래를 만들어도 잔액 그대로 (30)', old.coins);
  ok(ids.includes('tut') && ids.includes('st:1-1:3') && ids.includes('dq:2026-12-09#0') && ids.includes('db:2026-12-09') && ids.includes('ach:ch1') && ids.includes('buy:th_deep'), '예전 기록의 보상·구매가 거래 id 로', ids);
  ok(ids.filter(k => k.startsWith('adj:')).length === 1, '남는 차이는 조정 거래 하나', ids);
}
console.log('[기기 A 3판 + 기기 B 다른 2판 → 합치기]');
{
  const A = fresh(), B = fresh();
  A.tutorialDone = true; Ledger.add(A, 'tut', 10);
  B.tutorialDone = true; Ledger.add(B, 'tut', 10); // 같은 계정 사람이 두 기기에서 튜토리얼을 각각 끝냄 → 한 번만
  clear(A, '1-1', 3); clear(A, '1-2', 2); clear(A, '1-3', 3, 1);
  clear(B, '1-4', 3); clear(B, '1-5', 1, 5);
  Ledger.add(A, 'ach:firstSplit', 5); Ledger.add(B, 'ach:firstSplit', 5); // 같은 업적 양쪽
  const M = Merge.records(A, B), M2 = Merge.records(B, A);
  const ids = Object.keys(M.ledger);
  const cleared = Object.values(M.stages).filter(r => r.cleared).length;
  ok(cleared === 5, '5판 모두 클리어', cleared);
  const expect = 10 + SC[3] + SC[2] + SC[3] + SC[3] + SC[1] + 5;
  ok(M.coins === expect, `코인 중복 없음 (${expect})`, M.coins);
  ok(ids.length === new Set(ids).size && M.coins === Ledger.sum(M), '잔액 = 거래 합계');
  ok(M2.coins === M.coins && Object.keys(M2.stages).length === 5, '어느 쪽에서 합쳐도 같은 결과');
  const M3 = Merge.records(M, B);
  ok(M3.coins === M.coins, '한 번 더 합쳐도 그대로 (같은 보상 두 번 안 들어감)', M3.coins);
  ok(M.settings.lang === 'ko' && M.equipped.theme === 'th_lab', '이 기기 설정·적용 꾸미기는 그대로');
}
console.log('[좋은 쪽 고르기]');
{
  const A = fresh(), B = fresh();
  clear(A, '2-1', 2, 3); clear(B, '2-1', 3, 1); A.stages['2-1'].minFlows = 2;
  A.ach.ch1 = 200; B.ach.ch1 = 100; B.ach.ch3 = 300;
  A.ownedItems = ['th_deep']; B.ownedItems = ['cap_hex', 'th_deep']; Ledger.add(A, 'buy:th_deep', -60); Ledger.add(B, 'buy:th_deep', -60); Ledger.add(B, 'buy:cap_hex', -30);
  A.daily['2026-12-10'] = [{ stars: 2 }, null, null]; B.daily['2026-12-10'] = [{ stars: 1 }, { stars: 3 }, null];
  A.dailyDays = { '2026-12-10': 1 }; B.dailyDays = { '2026-12-09': 1 }; A.bestStreak = 1; B.bestStreak = 2;
  const M = Merge.records(A, B);
  ok(M.stages['2-1'].stars === 3 && M.stages['2-1'].minFlows === 1, '최고 별 3, 최소 물 흘리기 1', M.stages['2-1']);
  ok(M.ach.ch1 === 100 && M.ach.ch3 === 300, '업적: 둘 다, 먼저 받은 시각', M.ach);
  ok(M.ownedItems.length === 2 && Object.keys(M.ledger).filter(k => k === 'buy:th_deep').length === 1, '산 꾸미기 합침, 같은 꾸미기 값은 한 번만');
  ok(M.daily['2026-12-10'][0].stars === 2 && M.daily['2026-12-10'][1].stars === 3 && M.daily['2026-12-10'][2] === null, '오늘의 퍼즐 문제별 최고 별');
  ok(M.dailyDays['2026-12-09'] && M.dailyDays['2026-12-10'] && M.bestStreak === 2, '푼 날짜 합침, 최고 연속');
}
console.log('[같은 보상을 두 기기에서 따로 받고 각각 쓴 경우]');
{
  const A = fresh(), B = fresh();
  clear(A, '1-1', 3); clear(B, '1-1', 3); Ledger.add(A, 'hint:x', -4); Ledger.add(B, 'hint:y', -4);
  const M = Merge.records(A, B);
  ok(M.coins === 0 && Object.keys(M.ledger).some(k => k.startsWith('fix:')), '합친 잔액이 0 미만이면 0으로 맞춤', M.coins);
}
console.log('[클라우드로 올리는 것]');
{
  const A = fresh(); A.cloud = { uid: 'x', outbox: [1] };
  const c = Merge.forCloud(A);
  ok(!('settings' in c) && !('cloud' in c) && !('last' in c) && !('equipped' in c) && 'ledger' in c, '설정·화면 위치·온라인 정보는 올리지 않음', Object.keys(c));
  const s = Merge.summary(Object.assign(fresh(), { stages: Object.fromEntries([...Array(10)].map((_, i) => ['1-' + (i + 1), { cleared: true, stars: 3 }])) }));
  ok(s.cleared === 10 && s.stars === 30 && s.zones === 1, '요약: 클리어·별·깬 구역', s);
}
console.log(`\n기록 합치기 테스트: 통과 ${pass} / 실패 ${fail}`);
process.exit(fail ? 1 : 0);
