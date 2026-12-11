// 0단계 기준: 같은 판·같은 배치를 브라우저(게임 game.html, 크롬)와 서버(Deno, Edge Function 코드)에서 계산한 결과가 똑같은지 (20개)
// 실행: node tests/engine-parity.js   (필요: playwright, google-chrome, deno)
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const ROOT = path.join(__dirname, '..');
const DENO = process.env.DENO || 'deno';
const html = fs.readFileSync(path.join(ROOT, 'game.html'), 'utf8');
const LEVELS = new Function(html.slice(html.indexOf('const LEVELS = ['), html.indexOf('\n];', html.indexOf('const LEVELS = [')) + 3) + '\nreturn LEVELS;')();
const DAILY = new Function(html.slice(html.indexOf('// ==DAILY START=='), html.indexOf('// ==DAILY END==')) + '\nreturn DAILY_DATA;')();
const has = (l, f) => f(l);
const pick = f => LEVELS.find(f);
// 시험 배치 만들기: 정답, 조각 하나 뺌, 방향 바꿈, 자리 아닌 곳, 개수 초과
const flip = s => s.map((p, i) => i === 0 && p.dir ? Object.assign({}, p, { dir: p.dir === 'left' ? 'right' : 'left' }) : p);
const dates = Object.keys(DAILY).sort();
const cases = [];
const add = (name, c) => cases.push(Object.assign({ name, flows: 1, hint: false }, c));
// 오늘의 퍼즐 (서버는 자기 문제 파일에서 꺼냄)
[[dates[0], 0], [dates[2], 1], [dates[2], 2], [dates[40], 2], [dates[100], 1], [dates[364], 0]].forEach(([d, i]) => {
  const lv = new Function('s', 'id', html.slice(html.indexOf('// ==ENGINE START=='), html.indexOf('// ==RULES END==')) + 'return Rules.decodeDaily(s, id);')(DAILY[d][i], 'x');
  add(`오늘의 퍼즐 ${d} #${i + 1} 정답`, { daily: { date: d, idx: i }, sol: lv.solution, flows: 1 });
  if (cases.length <= 8) add(`오늘의 퍼즐 ${d} #${i + 1} 조각 하나 뺌`, { daily: { date: d, idx: i }, sol: lv.solution.slice(1), flows: 2 });
});
add('오늘의 퍼즐 방향 바꿈', { daily: { date: dates[5], idx: 1 }, sol: flip(new Function('s', html.slice(html.indexOf('// ==ENGINE START=='), html.indexOf('// ==RULES END==')) + 'return Rules.decodeDaily(s, "x").solution;')(DAILY[dates[5]][1])), flows: 4, hint: true });
add('오늘의 퍼즐 놓는 자리가 아닌 칸', { daily: { date: dates[6], idx: 0 }, sol: [{ cell: [0, 0], piece: 'trough', dir: 'left' }, { cell: [0, 0], piece: 'split' }] });
add('오늘의 퍼즐 개수 초과', { daily: { date: dates[7], idx: 2 }, sol: new Function('s', html.slice(html.indexOf('// ==ENGINE START=='), html.indexOf('// ==RULES END==')) + 'const l=Rules.decodeDaily(s,"x"); return l.slots.map(c=>({cell:c,piece:"split"}));')(DAILY[dates[7]][2]) });
// 본편 판 (새 요소별): 판 데이터를 서버에 그대로 넘김
const kinds = [
  ['펌프', l => l.solution.some(s => s.piece === 'pump')],
  ['저수조', l => (l.inventory.tank1 || l.inventory.tank2 || l.inventory.tank3 || l.inventory.tank4)],
  ['얼음', l => l.ice && l.ice.length],
  ['두 색 물', l => l.sources.some(s => s.color === 'purple')],
  ['밸브·스위치', l => l.valves && l.valves.length],
  ['고정 조각', l => l.fixed && l.fixed.length],
  ['10구역 마지막 판', l => l.id === '10-10'],
];
kinds.forEach(([n, f], k) => { const l = pick(f); if (!l) throw new Error('판 없음: ' + n); add(`${l.id} ${n} ${k % 2 ? '방향 바꿈' : '정답'}`, { level: l, sol: k % 2 ? flip(l.solution) : l.solution, flows: k + 1, hint: k === 3 }); });
while (cases.length > 20) cases.pop();
if (cases.length !== 20) throw new Error('시험 수가 20이 아님: ' + cases.length);

(async () => {
  // 브라우저: 실제 game.html 을 크롬에서 열고 그 안의 Engine·Rules·Daily 로 계산
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const page = await browser.newPage();
  await page.goto('file://' + path.join(ROOT, 'game.html'));
  const web = await page.evaluate(cases => cases.map(c => {
    const level = c.daily ? Daily.levels(c.daily.date)[c.daily.idx] : c.level;
    const j = Rules.judge(level, c.sol), chk = Rules.checkPlacement(level, c.sol);
    const sim = chk.ok ? Engine.simulate(level, chk.placed) : null;
    const lv = c.daily ? Object.assign({}, level) : null;
    return JSON.stringify({ level: lv, judge: j, sim, stars: Rules.stars(c.flows, c.hint) });
  }), cases);
  await browser.close();
  // 서버: Deno 로 Edge Function 용 파일을 계산
  const srv = JSON.parse(execFileSync(DENO, ['run', '--allow-read', path.join(__dirname, 'parity-server.mjs')], { input: JSON.stringify(cases), maxBuffer: 1 << 28 }).toString());
  let pass = 0;
  cases.forEach((c, i) => {
    const same = web[i] === srv[i], j = JSON.parse(srv[i]).judge;
    if (same) pass++;
    console.log(`${same ? '통과' : '실패'} ${String(i + 1).padStart(2)}. ${c.name}  → 성공 ${j.success}${j.reason ? ' (' + j.reason + ')' : ''}, 별 ${JSON.parse(srv[i]).stars}`);
  });
  console.log(`\n엔진 같은 결과 테스트: 통과 ${pass} / ${cases.length}`);
  process.exit(pass === cases.length ? 0 : 1);
})();
