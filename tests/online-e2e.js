// 브라우저 여러 개로 하는 온라인 자동 테스트 (로컬 Supabase + 실제 game.html 화면)
// 1 두 브라우저 가입·로그아웃·재로그인 유지 / 2 기기 A 3판 + 기기 B 2판 합치기 / 3 친구 화면 / 4·6 결과 창 친구 순위·순위 화면 / 5 개발자 도구로 가짜 제출 / 6 계정 삭제 / 7 리그 결과 창
// 실행: node tests/online-e2e.js   (supabase start, google-chrome, playwright 필요)
const fs = require('fs'), path = require('path'), http = require('http');
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const L = require('./lib'), { ok, sql } = L;
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(ROOT, 'docs', 'online-shots');
fs.mkdirSync(SHOTS, { recursive: true });
// 테스트용 게임: 서버 주소만 로컬 Supabase 로 바꿈
let html = fs.readFileSync(path.join(ROOT, 'game.html'), 'utf8');
html = html.replace(/SUPABASE_URL: '[^']*'/, `SUPABASE_URL: '${L.URL}'`).replace(/SUPABASE_KEY: '[^']*'/, `SUPABASE_KEY: '${L.KEY}'`).replace(/OPENING_SEC: [\d.]+/, 'OPENING_SEC: 0').replace('EMAIL: false,', 'EMAIL: true,');
const srv = http.createServer((q, s) => { if (q.url.startsWith('/game.html')) { s.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); s.end(html); } else { s.writeHead(404); s.end(); } }).listen(8080, '127.0.0.1');
const GAME = 'http://127.0.0.1:8080/game.html';
const stamp = Date.now().toString(36);
const sleep = L.sleep;
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const dev = async (lang = 'ko') => { const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, locale: lang === 'ko' ? 'ko-KR' : 'en-US' }); const p = await ctx.newPage(); p.on('pageerror', e => { console.log('  [페이지 오류]', e.message); errors++; }); await p.goto(GAME); await p.waitForTimeout(400); await p.evaluate(l => { Settings.set('lang', l); Settings.set('flowSpeed', 'instant'); }, lang); return { ctx, p }; };
  let errors = 0;
  const shot = (p, n) => p.screenshot({ path: path.join(SHOTS, n + '.png') });
  const solve = (p, id) => p.evaluate(async id => { const lv = LEVELS.find(l => l.id === id); startStage(lv); G.placed = Engine.solToPlaced(lv.solution); startFlow(true); finishFlow(); await new Promise(r => setTimeout(r, 50)); closeOverlays(); }, id);
  const login = async (p, email, nick) => {
    await p.evaluate(() => show('settings')); await p.click('[data-key=login]');
    await p.fill('#loginEmail', email); const t0 = new Date(Date.now() - 1000); await p.click('#sendCodeBtn');
    const { code } = await L.mailCode(email, t0); await p.fill('#loginCode', code); await p.click('#verifyBtn');
    if (nick) { await p.waitForSelector('#ageOk', { timeout: 8000 }); await p.check('#ageOk'); await p.fill('#nickInput', nick); await p.click('#createProfile'); }
    await p.waitForFunction(() => Online.ready() || document.querySelector('#link-merge'), null, { timeout: 10000 });
  };
  const state = p => p.evaluate(() => ({ ledger: Object.assign({}, Save.data.ledger), cleared: Object.values(Save.data.stages).filter(r => r.cleared).length, coins: Save.data.coins, sum: Ledger.sum(Save.data), ids: Object.keys(Save.data.ledger), name: Online.profile && Online.profile.name, tag: Online.profile && Online.profile.tag, avatar: Online.profile && Online.profile.avatar }));

  console.log('[1·2 기기 A 3판, 기기 B 다른 2판 → 같은 계정으로 합치기]');
  const emailX = `x.${stamp}@test.local`;
  const A = await dev(), B = await dev();
  for (const d of [A, B]) await d.p.evaluate(() => { Save.data.tutorialDone = true; earn('tut', CONFIG.START_COINS); });
  for (const id of ['1-1', '1-2', '1-3']) await solve(A.p, id);
  for (const id of ['1-4', '1-5']) await solve(B.p, id);
  const a0 = await state(A.p), b0 = await state(B.p);
  ok(a0.cleared === 3 && b0.cleared === 2, '로그인 전: A 3판, B 2판', [a0.cleared, b0.cleared]);
  await A.p.evaluate(() => show('settings')); await shot(A.p, '01-settings-logged-out');
  await A.p.evaluate(() => show('settings')); await A.p.click('[data-key=login]'); await shot(A.p, '02-login');
  await A.p.evaluate(() => closeOverlay('dlg'));
  await login(A.p, emailX, '물길장인');
  await A.p.waitForTimeout(1500);
  const cloud1 = JSON.parse(sql(`select summary::text from public.saves s join auth.users u on u.id = s.user_id where u.email = '${emailX}'`) || '{}');
  ok(cloud1.cleared === 3, '첫 로그인: 계정에 기록이 없으니 A 기록을 올림', cloud1);
  await login(B.p, emailX, null);
  ok(await B.p.isVisible('#link-merge'), 'B 로그인: 계정에 기록이 있으니 고르기 창 (합치기 / 계정 / 이 기기)');
  await shot(B.p, '03-link-choice');
  await B.p.click('#link-merge'); await B.p.waitForTimeout(2000);
  const b1 = await state(B.p);
  const uni = Object.assign({}, a0.ledger, b0.ledger), expectCoins = Object.values(uni).reduce((x, y) => x + y, 0); // 양쪽에 다 있는 보상(튜토리얼, 같은 업적)은 한 번만
  const both = Object.keys(a0.ledger).filter(k => k in b0.ledger);
  ok(b1.cleared === 5, '합친 뒤 B: 5판 모두 클리어', b1.cleared);
  ok(b1.coins === expectCoins && b1.coins === b1.sum && new Set(b1.ids).size === b1.ids.length, `코인 중복 없음: A ${a0.sum} + B ${b0.sum} - 양쪽에 같은 보상(${both.join(', ')}) = ${expectCoins}`, [b1.coins, expectCoins]);
  await A.p.evaluate(() => Online.sync()); await A.p.waitForTimeout(800);
  const a1 = await state(A.p);
  ok(a1.cleared === 5 && a1.coins === b1.coins, 'A 도 동기화하면 5판·같은 코인', [a1.cleared, a1.coins]);
  // 동기화: 판을 깨면 올라감
  await solve(A.p, '1-6'); await A.p.waitForTimeout(2500);
  await B.p.evaluate(() => Online.sync()); await B.p.waitForTimeout(800);
  ok((await state(B.p)).cleared === 6, 'A 에서 판을 깨면 B 에서 받음 (판 깰 때·앱 켤 때 동기화)');
  // 오프라인에서 깨고 연결되면 올림
  if (process.env.DBG) { A.p.on('console', m => console.log('   A:', m.text())); await A.p.evaluate(() => { const o = Online.sync.bind(Online); Online.sync = async (...a) => { console.log('sync start', Online.syncing, Online.ready()); try { await o(...a); } finally { console.log('sync end', Online.status, Online.cloud().dirty); } }; }); }
  await A.ctx.setOffline(true); await solve(A.p, '1-7'); await A.p.waitForTimeout(2500);
  ok(await A.p.evaluate(() => Online.cloud().dirty === true), '오프라인: 기기에 쌓아 둠');
  await A.ctx.setOffline(false); await A.p.evaluate(() => window.dispatchEvent(new Event('online')));
  ok(await A.p.waitForFunction(() => Online.cloud().dirty === false, null, { timeout: 25000 }).then(() => true, () => false), '연결되면 다시 올림');

  console.log('[1 두 브라우저 가입 · 로그아웃 · 재로그인 유지]');
  const emailY = `y.${stamp}@test.local`;
  const C = await dev();
  await C.p.evaluate(() => { Save.data.tutorialDone = true; Save.data.ownedItems.push('th_deep'); Save.write(); });
  await C.p.evaluate(() => show('settings')); await C.p.click('[data-key=login]'); await C.p.fill('#loginEmail', emailY);
  { const t0 = new Date(Date.now() - 1000); await C.p.click('#sendCodeBtn'); const { code } = await L.mailCode(emailY, t0); await C.p.fill('#loginCode', code); await C.p.click('#verifyBtn'); }
  await C.p.waitForSelector('#ageOk'); await C.p.fill('#nickInput', 'Carol'); await C.p.click('.avpick [data-id=th_deep]'); await shot(C.p, '04-first-login');
  ok(await C.p.isDisabled('#createProfile'), '만 14세 확인 전에는 시작 버튼이 꺼져 있음');
  await C.p.check('#ageOk'); await C.p.click('#createProfile'); await C.p.waitForFunction(() => Online.ready(), null, { timeout: 10000 });
  const c0 = await state(C.p);
  await C.p.evaluate(() => show('settings')); await C.p.waitForTimeout(300); await shot(C.p, '05-settings-account');
  await C.p.evaluate(() => Online.logout()); await C.p.waitForTimeout(500);
  ok(await C.p.evaluate(() => !Online.loggedIn() && Object.keys(Save.data.stages).length >= 0), '로그아웃 (이 기기 기록은 그대로)');
  await login(C.p, emailY, null); await C.p.waitForTimeout(800);
  const c1 = await state(C.p);
  ok(c1.name === 'Carol' && c1.tag === c0.tag && c1.avatar === 'th_deep', '재로그인: 닉네임·#번호·그림 유지', [c0, c1].map(x => [x.name, x.tag, x.avatar]));
  const a2 = await state(A.p);
  ok(a2.name === '물길장인' && /^\d{4}$/.test(a2.tag), '다른 브라우저(A) 계정도 유지', a2.name);

  console.log('[3 친구 화면: 코드로 요청 → 수락]');
  const codeA = await A.p.evaluate(() => Online.profile.friend_code);
  await C.p.evaluate(() => show('friends')); await C.p.waitForSelector('#friendCodeInput');
  await C.p.fill('#friendCodeInput', codeA); await C.p.click('#findBtn'); await C.p.waitForSelector('#sendReqBtn'); await C.p.click('#sendReqBtn'); await C.p.waitForTimeout(800);
  await A.p.evaluate(() => { Online.lb = {}; show('friends'); }); await A.p.waitForTimeout(1200); await shot(A.p, '06-friends-request');
  const acc = A.p.locator('.prow .btns button.primary').first(); ok(await acc.count() === 1, 'A 받은 요청에 수락 버튼'); await acc.click(); await A.p.waitForTimeout(1200);
  ok(await A.p.locator('.prow.act').count() === 1, 'A 친구 목록 1명'); await shot(A.p, '07-friends-list');
  await A.p.locator('.prow.act').first().click(); await A.p.waitForTimeout(800); await shot(A.p, '08-compare');
  ok(await A.p.isVisible('#dlg .sum3'), '친구를 누르면 본편 비교 (총 별·깬 구역·업적)'); await A.p.evaluate(() => closeOverlay('dlg'));
  // 공유 링크로 열면 친구 추가 화면
  const D = await dev(); await D.p.goto(GAME + '?friend=' + codeA); await D.p.waitForTimeout(800);
  ok(await D.p.evaluate(() => current === 'friends'), '공유 링크(?friend=코드)를 열면 친구 화면');

  console.log('[4·5 오늘의 퍼즐 제출 → 결과 창 "친구 중 n위", 순위 화면]');
  const today = await A.p.evaluate(() => Rules.kstDate(Date.now()));
  const solveDaily = async (p, idx, waitMs) => p.evaluate(async ([d, i, w]) => { const lv = Daily.levels(d)[i]; startStage(lv, false, { date: d, idx: i }); await new Promise(r => setTimeout(r, w)); G.placed = Engine.solToPlaced(lv.solution); startFlow(true); finishFlow(); }, [today, idx, waitMs]);
  await solveDaily(C.p, 0, 3300); await C.p.waitForTimeout(2600);
  await solveDaily(A.p, 0, 3600); await A.p.waitForFunction(() => /위|#/.test(document.getElementById('resultRank').textContent), null, { timeout: 8000 });
  const rr = await A.p.textContent('#resultRank'); await shot(A.p, '09-result-friend-rank');
  ok(/친구 중 [12]위/.test(rr), '결과 창에 "친구 중 n위"', rr);
  await solveDaily(A.p, 1, 200); await A.p.waitForTimeout(2500);
  ok(/빨라서/.test(await A.p.textContent('#resultRank')), '3초 미만이면 순위에 안 들어간다고 알림', await A.p.textContent('#resultRank'));
  await A.p.evaluate(() => { closeOverlays(); Online.lb = {}; show('rank'); }); await A.p.waitForSelector('.prow.me'); await shot(A.p, '10-rank-today');
  ok(await A.p.locator('#rankList .prow').count() === 2 && await A.p.locator('#rankList .prow.me').count() === 1, '오늘 탭: 친구 2명, 내 줄 강조');
  await A.p.click('#rankTabs button:nth-child(2)'); await A.p.waitForSelector('#rankList .prow.me'); await shot(A.p, '11-rank-week');
  await A.p.click('#rankTabs button:nth-child(3)'); await A.p.waitForSelector('#rankList .rmine'); await shot(A.p, '12-rank-global');
  ok(/내 순위 \d+위/.test(await A.p.textContent('#rankList .rmine')), '전체 탭: 내 순위');
  { const n0 = await A.p.evaluate(() => Online.lb.g.at); await A.p.click('#rankTabs button:nth-child(1)'); await A.p.click('#rankTabs button:nth-child(3)'); await A.p.waitForTimeout(300); ok(await A.p.evaluate(n => Online.lb.g.at === n, n0), '30초 안에 다시 열면 서버에 다시 묻지 않음'); }
  await D.p.evaluate(() => show('rank')); await D.p.waitForTimeout(300); await shot(D.p, '13-rank-logged-out');
  ok(/로그인하면 친구와 순위를/.test(await D.p.textContent('#rankList')), '로그인 안 하면 "로그인하면 친구와 순위를 겨룰 수 있어요 [로그인]"');
  // 길게 누르기 → 신고·차단 메뉴
  await A.p.click('#rankTabs button:nth-child(1)'); await A.p.waitForSelector('#rankList .prow:not(.me)');
  const other = A.p.locator('#rankList .prow:not(.me)').first(); const bb = await other.boundingBox();
  await A.p.mouse.move(bb.x + 60, bb.y + 20); await A.p.mouse.down(); await A.p.waitForTimeout(800); await A.p.mouse.up(); await A.p.waitForTimeout(300);
  ok(await A.p.isVisible('#dlg') && /신고/.test(await A.p.textContent('#dlgPanel')), '닉네임 길게 누르기 → [신고] [차단]'); await shot(A.p, '14-report-menu'); await A.p.evaluate(() => closeOverlay('dlg'));

  console.log('[5 개발자 도구로 가짜 점수·가짜 배치 보내기]');
  const fake = await A.p.evaluate(async today => {
    const s = Net.session(), base = CONFIG.ONLINE.SUPABASE_URL, h = { apikey: CONFIG.ONLINE.SUPABASE_KEY, Authorization: 'Bearer ' + s.at, 'Content-Type': 'application/json' };
    const post = async (u, b, m = 'POST') => { const r = await fetch(base + u, { method: m, headers: h, body: JSON.stringify(b) }); return r.status; };
    const lv = Daily.levels(today)[2];
    return {
      direct: await post('/rest/v1/daily_totals', { user_id: s.uid, date: today, solved: 3, stars: 9 }),
      weekly: await post('/rest/v1/weekly_totals', { user_id: s.uid, week_start: Rules.weekStart(today), stars: 999 }),
      rpc: await post('/rest/v1/rpc/record_daily', { p_user: s.uid, p_date: today, p_idx: 2, p_flows: 1, p_time_ms: 9999, p_hint: false, p_stars: 3, p_placement: [] }),
      fakeScore: await post('/functions/v1/submit-daily', { date: today, idx: 2, stars: 3, score: 999999 }),
      fakeLayout: await post('/functions/v1/submit-daily', { date: today, idx: 2, placement: lv.solution.slice(0, 1), flows: 1, time_ms: 30000, hint: false }),
      cheatSlots: await post('/functions/v1/submit-daily', { date: today, idx: 2, placement: [{ cell: [0, lv.sources[0].col], piece: 'merge' }], flows: 1, time_ms: 30000, hint: false }),
    };
  }, today);
  ok(fake.direct >= 400 && fake.weekly >= 400 && fake.rpc >= 400, '순위 표 직접 쓰기·점수 함수 직접 호출 거절', fake);
  ok(fake.fakeScore >= 400 && fake.fakeLayout >= 400 && fake.cheatSlots >= 400, '가짜 점수·가짜 배치 제출 거절', fake);
  const lbAfter = await A.p.evaluate(async () => (await Net.rpc('lb_daily')).rows.find(r => r.me));
  ok(lbAfter.solved === 1 && lbAfter.stars === 3, '순위에는 검증된 1문제만', lbAfter);

  console.log('[7 지난주 리그 결과 창 · 코인]');
  const lw = await A.p.evaluate(() => Rules.addDays(Rules.weekStart(Rules.kstDate(Date.now())), -7));
  const ids = sql(`select u.id from auth.users u where u.email in ('${emailX}','${emailY}') order by u.email`).split('\n');
  const E = await dev(); await login(E.p, `e.${stamp}@test.local`, 'Erin'); const eid = await E.p.evaluate(() => Online.profile.id);
  const codeE = await E.p.evaluate(() => Online.profile.friend_code);
  await A.p.evaluate(async c => { const f = await Net.rpc('friend_find', { p_code: c }); await Net.rpc('friend_request', { p_to: f.user.id }); }, codeE);
  await E.p.evaluate(async id => Net.rpc('friend_respond', { p_from: id, p_accept: true }), ids[0]);
  sql(`delete from public.closed_weeks where week_start='${lw}'; insert into public.weekly_totals(user_id,week_start,stars,flows,time_ms) values ('${ids[0]}','${lw}',20,6,1000),('${ids[1]}','${lw}',12,6,1000),('${eid}','${lw}',7,6,1000) on conflict do nothing`);
  const coinsBefore = (await state(A.p)).coins;
  await A.p.reload(); await A.p.waitForSelector('#dlg.on .wkbig', { timeout: 10000 }); await shot(A.p, '15-week-result');
  ok(/3명 중 1위/.test(await A.p.textContent('#dlgPanel')), '리그 결과 창: 3명 중 1위 + 금 배지');
  await A.p.click('#dlgPanel .row button.primary'); await A.p.waitForTimeout(2500);
  const coinsAfter = (await state(A.p)).coins;
  ok(coinsAfter === coinsBefore + 10, '1위 코인 10 (거래 id 로 한 번만)', [coinsBefore, coinsAfter]);
  await A.p.reload(); await A.p.waitForTimeout(2500);
  ok(!(await A.p.isVisible('#dlg.on .wkbig')) && (await state(A.p)).coins === coinsAfter, '다시 켜도 결과 창·코인 다시 안 나옴');

  console.log('[6 계정 삭제]');
  await E.p.evaluate(() => show('settings')); await E.p.click('[data-key=deleteAccount]'); await shot(E.p, '16-delete-account');
  ok(await E.p.isDisabled('#deleteYes'), '"삭제"를 입력해야 버튼이 켜짐'); await E.p.fill('#deleteInput', '삭제'); await E.p.click('#deleteYes'); await E.p.waitForTimeout(1500);
  ok(await E.p.evaluate(() => !Online.loggedIn() && Save.data.tutorialDone !== undefined), '삭제 후 로그아웃, 이 기기 기록은 남음');
  ok(sql(`select count(*) from auth.users where id='${eid}'`) === '0', '서버에서 로그인 계정까지 지워짐');
  await login(E.p, `e.${stamp}@test.local`, null).catch(() => {}); 
  ok(await E.p.isVisible('#ageOk'), '같은 메일로 다시 로그인 → 새 계정처럼 첫 로그인 화면'); await E.p.evaluate(() => closeOverlay('dlg'));
  const fl = await A.p.evaluate(async () => (await Net.rpc('friend_lists')).friends.map(f => f.name));
  ok(!fl.includes('Erin'), '친구들 목록에서도 사라짐', fl);
  console.log('[영어 화면]');
  await A.p.evaluate(() => { Settings.set('lang', 'en'); Online.lb = {}; show('rank'); }); await A.p.waitForSelector('#rankList .prow'); await shot(A.p, '17-rank-en');
  await A.p.evaluate(() => show('friends')); await A.p.waitForTimeout(1000); await shot(A.p, '18-friends-en');
  ok(errors === 0, '페이지 오류 없음', errors);
  await browser.close(); srv.close();
  const r = L.result();
  console.log(`\n온라인 브라우저 테스트: 통과 ${r.pass} / 실패 ${r.fail}` + (r.fail ? '\n실패: ' + r.fails.join(' | ') : ''));
  process.exit(r.fail ? 1 : 0);
})().catch(async e => { console.error(e); srv.close(); process.exit(1); });
