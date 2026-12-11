// 웹 페이지 검사: 계정 삭제 페이지(앱 밖) + 개인정보 처리방침. 로컬 Supabase 필요 (supabase start).
const L = require('./lib');
const { execSync, spawn } = require('child_process');
const path = require('path'), fs = require('fs');
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const root = path.join(__dirname, '..');
(async () => {
  execSync(`node tools/build-web.js --url ${L.URL} --key ${L.KEY} --email true`, { cwd: root });
  const srv = spawn('python3', ['-m', 'http.server', '8091', '--bind', '127.0.0.1'], { cwd: path.join(root, '_site'), stdio: 'ignore' });
  await L.sleep(700);
  const shots = path.join(root, 'docs/online-shots'); fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  try {
    // 계정 하나 만들고 프로필까지
    const email = `webdel${Date.now()}@test.local`;
    const u = await L.signIn(email);
    await L.rpc(u, 'create_profile', { p_nickname: '웹삭제' + String(Date.now()).slice(-3), p_avatar: 'cap_cyl', p_age_ok: true });
    const prof = await L.rpc(u, 'my_profile');
    L.ok(prof.data && prof.data.profile && prof.data.profile.name, '삭제 전 프로필 있음', prof.data);

    const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: 390, height: 780 } });
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto('http://127.0.0.1:8091/delete-account.html');
    L.ok(await page.textContent('h1') === 'Flowcraft 계정 삭제', '한국어 제목');
    // 없는 계정 이메일 → 코드 메일이 가지 않음 (새 계정 만들지 않음)
    const ghost = `ghost${Date.now()}@test.local`;
    await page.fill('#email', ghost); await page.click('#sendBtn');
    await page.waitForSelector('#step2:not(.hide)');
    await L.sleep(1500);
    const g = await (await fetch(L.MAIL + '/api/v1/search?query=' + encodeURIComponent('to:' + ghost))).json();
    L.ok((g.messages || []).length === 0, '없는 계정에는 메일 안 보냄·계정 안 만듦');
    L.ok(L.sql(`select count(*) from auth.users where email='${ghost}'`) === '0', '없는 계정이 생기지 않음');

    await page.reload();
    const t0 = new Date(Date.now() - 1000);
    await page.fill('#email', email); await page.click('#sendBtn');
    const { code } = await L.mailCode(email, t0);
    await page.fill('#code', '000000'); await page.click('#verifyBtn');
    await page.waitForFunction(() => document.querySelector('#msg2').textContent.length > 0);
    L.ok(/맞지 않/.test(await page.textContent('#msg2')), '틀린 코드 거절');
    await page.fill('#code', code); await page.click('#verifyBtn');
    await page.waitForSelector('#step3:not(.hide)');
    L.ok(await page.isDisabled('#deleteBtn'), '"삭제" 입력 전 버튼 꺼짐');
    await page.fill('#confirm', '삭 제'); L.ok(await page.isDisabled('#deleteBtn'), '다른 글자면 꺼짐');
    await page.fill('#confirm', '삭제'); L.ok(!(await page.isDisabled('#deleteBtn')), '"삭제" 입력하면 켜짐');
    await page.screenshot({ path: path.join(shots, '20-web-delete-confirm.png') });
    await page.click('#deleteBtn');
    await page.waitForSelector('#done:not(.hide)', { timeout: 10000 });
    await page.screenshot({ path: path.join(shots, '21-web-delete-done.png') });
    L.ok(L.sql(`select count(*) from auth.users where email='${email}'`) === '0', '로그인 계정 지워짐');
    L.ok(L.sql(`select count(*) from public.profiles where user_id='${u.id}'`) === '0', '프로필도 함께 지워짐');
    L.ok(errs.length === 0, '페이지 오류 없음', errs);

    // 구글 로그인으로 돌아온 경우 (주소 # 뒤 토큰) → 바로 삭제 단계
    const gmail = `webg${Date.now()}@test.local`;
    const g2 = await L.signIn(gmail);
    const gp = await browser.newPage({ locale: 'ko-KR' });
    await gp.goto('http://127.0.0.1:8091/delete-account.html#access_token=' + g2.token + '&token_type=bearer');
    await gp.waitForSelector('#step3:not(.hide)', { timeout: 8000 });
    L.ok((await gp.textContent('#t-who')).includes(gmail), '구글 로그인 후 돌아오면 계정 이메일 표시');
    L.ok(!(await gp.url()).includes('access_token'), '주소에서 토큰 지움');
    await gp.fill('#confirm', '삭제'); await gp.click('#deleteBtn');
    await gp.waitForSelector('#done:not(.hide)', { timeout: 10000 });
    L.ok(L.sql(`select count(*) from auth.users where email='${gmail}'`) === '0', '구글 경로로도 계정 삭제됨');
    // 구글 버튼은 Supabase 구글 로그인 주소로 보냄
    const bp = await browser.newPage();
    await bp.goto('http://127.0.0.1:8091/delete-account.html');
    let went = '';
    await bp.route('**/auth/v1/authorize**', r => { went = r.request().url(); r.fulfill({ status: 200, body: 'ok' }); });
    await bp.click('#googleBtn'); await L.sleep(800);
    L.ok(/provider=google/.test(went) && /redirect_to=.*delete-account\.html/.test(decodeURIComponent(went)), '구글 버튼 → 구글 로그인 주소', went);
    // 영어
    const en = await browser.newPage({ locale: 'en-US', viewport: { width: 390, height: 780 } });
    await en.goto('http://127.0.0.1:8091/delete-account.html');
    L.ok(/Delete your Flowcraft account/.test(await en.textContent('h1')), '영어 기기면 영어');
    await en.click('#langBtn'); L.ok(await en.textContent('h1') === 'Flowcraft 계정 삭제', '언어 바꾸기');

    // 개인정보 처리방침
    const pv = await browser.newPage({ viewport: { width: 390, height: 780 } });
    await pv.goto('http://127.0.0.1:8091/privacy.html');
    const txt = await pv.textContent('body');
    L.ok(/모으는 정보/.test(txt) && /What we collect/.test(txt), '처리방침 한국어·영어');
    L.ok(!/\{\{/.test(txt), '처리방침 빈칸 표시 없음');
    L.ok(await pv.locator('table').count() === 2, '정보 표 2개');
    L.ok(await pv.locator('a[href="delete-account.html"]').count() === 2, '삭제 페이지 링크');
    await pv.screenshot({ path: path.join(shots, '22-web-privacy.png') });
    // 게임 index.html 이 그대로 열림
    const gm = await browser.newPage();
    await gm.goto('http://127.0.0.1:8091/index.html');
    L.ok(await gm.evaluate(() => typeof CONFIG === 'object' && CONFIG.VERSION), '게임 index.html 열림');
    // 게임: 구글 로그인만 (이메일 칸 없음)
    const lg = await gm.evaluate(() => { CONFIG.ONLINE.EMAIL = false; openLogin(); return { g: !!document.getElementById('googleBtn'), e: !!document.getElementById('loginEmail') }; });
    L.ok(lg.g && !lg.e, '게임 로그인 창: 구글 버튼만', lg);
    let gw = '';
    await gm.route('**/auth/v1/authorize**', r => { gw = r.request().url(); r.fulfill({ status: 200, body: 'ok' }); });
    await gm.click('#googleBtn'); await L.sleep(800);
    L.ok(/provider=google/.test(gw) && /redirect_to=http:\/\/127\.0\.0\.1:8091\/index\.html/.test(decodeURIComponent(gw)), '게임 구글 버튼 → 구글 로그인, 돌아올 주소는 게임', gw);
    // 구글에서 돌아오면(# 뒤 토큰) 로그인되고 처음 로그인 창(14세·닉네임)
    const gu = await L.signIn(`gameg${Date.now()}@test.local`);
    const g3 = await browser.newPage();
    await g3.goto('http://127.0.0.1:8091/index.html#access_token=' + gu.token + '&refresh_token=' + gu.refresh + '&expires_in=3600&token_type=bearer');
    await g3.waitForSelector('#nickInput', { timeout: 10000 });
    L.ok(await g3.evaluate(() => Online.loggedIn() && !location.hash), '구글에서 돌아오면 로그인됨, 주소 토큰 지움');
  } finally { await browser.close(); srv.kill(); execSync('node tools/build-web.js', { cwd: root }); }
  const r = L.result(); console.log(`\n웹 페이지 테스트: 통과 ${r.pass} / 실패 ${r.fail}`); if (r.fail) { console.log(r.fails); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
