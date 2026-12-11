// 설정 화면 개편 자동 테스트 (기능 기준 1, 2, 3, 6). 실행: node tests.js [game.html 경로]
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const GAME = 'file://' + (process.argv[2] || require('path').join(__dirname, '..', 'game.html'));
let pass = 0, fail = 0;
const ok = (cond, name, extra) => { if (cond) pass++; else { fail++; console.log('  실패:', name, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ''); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function open(browser, opts = {}, init) {
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 360, height: 640 } }, opts));
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  p.errs = [];
  p.on('pageerror', e => p.errs.push('PAGEERR ' + e.message));
  p.on('console', m => { if (m.type() === 'error') p.errs.push(m.text()); });
  await p.goto(GAME); await p.waitForTimeout(300);
  await p.evaluate(() => { const o = document.getElementById('opening'); if (o) o.remove(); });
  return { ctx, p };
}
const reload = async p => { await p.reload(); await p.waitForTimeout(300); await p.evaluate(() => { const o = document.getElementById('opening'); if (o) o.remove(); }); };

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });

  // ===== 기준 1: 설정 유지 + 옛 형식에서 옮기기 =====
  console.log('[1] 설정 유지와 옛 형식 옮기기');
  {
    const { ctx, p } = await open(browser);
    const cases = [
      { old: { sfx: false, music: true, lang: 'en', calm: true }, want: { sfxVolume: 0, musicVolume: 40, lang: 'en', calm: true } },
      { old: { sfx: true, music: false, lang: 'ko', calm: false }, want: { sfxVolume: 80, musicVolume: 0, lang: 'ko', calm: false } },
      { old: { sfx: true, music: true, lang: 'ko' }, want: { sfxVolume: 80, musicVolume: 40, lang: 'ko' } },
    ];
    for (const c of cases) {
      const oldSave = { tutorialDone: true, coins: 37, coinsVersion: 3, stages: { '1-1': { cleared: true, stars: 3, minFlows: 1 } }, ach: { ch1: 1 }, ownedItems: ['th_deep'], equipped: { theme: 'th_deep' }, settings: c.old };
      await p.evaluate(s => { localStorage.clear(); localStorage.setItem(CONFIG.SAVE_KEY, JSON.stringify(s)); }, oldSave);
      await reload(p);
      const d = await p.evaluate(() => ({ s: Save.data.settings, v: Save.data.settingsVersion, coins: Save.data.coins, stages: Save.data.stages, owned: Save.data.ownedItems, eq: Save.data.equipped.theme, stored: JSON.parse(localStorage.getItem(CONFIG.SAVE_KEY)) }));
      for (const k in c.want) ok(d.s[k] === c.want[k], `옛 형식 ${JSON.stringify(c.old)} → ${k}`, d.s);
      ok(d.v === 2 && d.stored.settingsVersion === 2, '옮긴 뒤 settingsVersion 2로 저장', d.v);
      ok(d.coins === 37 && d.stages['1-1'].stars === 3 && d.owned[0] === 'th_deep' && d.eq === 'th_deep', '옮겨도 기록 그대로', d);
      await reload(p); // 두 번째로 열 때는 다시 옮기지 않음
      const d2 = await p.evaluate(() => Save.data.settings);
      ok(eq(d2, d.s), '두 번째 열 때 같은 값 (한 번만 옮김)');
    }
    // 모든 설정을 바꾸고 껐다 켜기
    await p.evaluate(() => { localStorage.clear(); }); await reload(p);
    const want = { sfxVolume: 30, musicVolume: 70, vibration: false, flowSpeed: 'instant', longPress: 'long', slotBlink: false, confirmFlow: true, lang: 'ko', calm: true, textSize: 'large', colorAssist: true, keepAwake: false, dailyReminder: false };
    const setOk = await p.evaluate(w => Object.entries(w).every(([k, v]) => Settings.set(k, v)), want);
    ok(setOk, '모든 설정 바꾸기 허용');
    ok(await p.evaluate(() => !Settings.set('sfxVolume', 55) && !Settings.set('flowSpeed', 'slow') && !Settings.set('calm', 'yes')), '허용되지 않는 값은 거부 (55, slow, "yes")');
    await reload(p);
    const got = await p.evaluate(() => Save.data.settings);
    ok(eq(got, Object.assign({}, got, want)), '껐다 켜도 모든 설정 유지', got);
    ok(await p.evaluate(() => document.body.classList.contains('big') && document.body.classList.contains('cb') && document.body.classList.contains('noblink') && document.body.classList.contains('calm') && document.documentElement.lang === 'ko'), '다시 열 때 설정이 화면에 적용됨');
    // 화면 조작으로 바꾸기 (스위치, 선택 버튼, 슬라이더)
    await p.evaluate(() => { localStorage.clear(); }); await reload(p);
    await p.evaluate(() => show('settings')); await p.waitForTimeout(300);
    await p.click('.sw[data-key=colorAssist]');
    await p.click('.seg[data-key=flowSpeed] button[data-v=fast]');
    await p.click('.seg[data-key=lang] button[data-v=ko]');
    await p.locator('.rng[data-key=musicVolume]').fill('70');
    await p.locator('.rng[data-key=sfxVolume]').fill('0');
    await reload(p);
    const ui = await p.evaluate(() => Save.data.settings);
    ok(ui.colorAssist === true && ui.flowSpeed === 'fast' && ui.lang === 'ko' && ui.musicVolume === 70 && ui.sfxVolume === 0, '화면에서 바꾼 값 바로 저장', ui);
    // 기본값으로
    await p.evaluate(() => show('settings')); await p.waitForTimeout(200);
    await p.click('.sreset'); await p.click('[data-act=confirmYes]');
    const def = await p.evaluate(() => ({ s: Save.data.settings, d: Settings.defaults() }));
    ok(eq(def.s, def.d), '모든 설정 기본값으로', def);
    // 기록 지우기: '지우기'를 입력해야 눌림, 설정은 남음
    await p.evaluate(() => { Settings.set('lang', 'ko'); Settings.set('musicVolume', 20); Save.data.coins = 50; Save.data.ledger = null; Save.adopt(Save.data); Save.data.tutorialDone = true; Save.write(); show('settings'); });
    await p.waitForTimeout(200);
    await p.click('button.srow[data-key=resetData]');
    ok(await p.isDisabled('#eraseYes'), '기록 지우기: 처음에는 버튼이 안 눌림');
    await p.fill('#eraseInput', '지우');
    ok(await p.isDisabled('#eraseYes'), '기록 지우기: 틀린 글자면 안 눌림');
    await p.fill('#eraseInput', '지우기');
    ok(!(await p.isDisabled('#eraseYes')), "기록 지우기: '지우기' 입력하면 눌림");
    ok((await p.textContent('#dlgPanel')).includes('꾸미기와 코인'), '기록 지우기: 꾸미기·코인도 사라진다는 문구');
    await p.click('#eraseYes');
    const er = await p.evaluate(() => ({ c: Save.data.coins, t: Save.data.tutorialDone, s: Save.data.settings }));
    ok(er.c === 0 && !er.t && er.s.lang === 'ko' && er.s.musicVolume === 20, '기록은 지워지고 설정은 남음', er);
    ok(p.errs.length === 0, '오류 없음', p.errs);
    await ctx.close();
  }

  // ===== 기준 2: 물 흐름 속도 3가지 + 빨리 감기에서 판정 같음 =====
  console.log('[2] 물 흐름 속도와 판정');
  {
    const { ctx, p } = await open(browser);
    await p.evaluate(() => { Save.data.tutorialDone = true; Settings.set('confirmFlow', false); });
    const ids = ['T2', '1-3', '2-5', '3-6', '5-2', '6-3', '8-4', '9-2', '10-7'];
    const runOne = async (id, variant, mode) => p.evaluate(async ({ id, variant, mode }) => {
      const L = id[0] === 'T' ? TUTORIALS.find(l => l.id === id) : LEVELS.find(l => l.id === id);
      Settings.set('flowSpeed', mode === 'tap' ? 'normal' : mode);
      delete Save.data.runs[L.id]; startStage(L);
      const pl = {}; L.solution.forEach(s => pl[s.cell[0] + ',' + s.cell[1]] = { type: s.piece, dir: s.dir || Engine.DIRS[s.piece][0] });
      if (variant === 'fail') { const ks = Object.keys(pl); delete pl[ks[ks.length - 1]]; }
      G.placed = pl; renderPieces(); renderInv();
      const t0 = performance.now();
      startFlow();
      if (mode === 'tap') { await new Promise(r => setTimeout(r, 150)); const r = $('board').getBoundingClientRect(); $('board').dispatchEvent(new PointerEvent('pointerdown', { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, pointerId: 1, isPrimary: true })); }
      while (!(G.phase === 'result' && (overlayOpen('resultOk') || overlayOpen('resultFail')))) { await new Promise(r => setTimeout(r, 40)); if (performance.now() - t0 > 30000) return { timeout: true }; }
      const ms = Math.round(performance.now() - t0);
      return { ms, out: {
        success: overlayOpen('resultOk'), failText: $('failText').textContent, result: G.result.success,
        pots: G.B.pots.map(q => [Math.round(q.shown * 1000) / 1000, q.body.getAttribute('stroke'), q.xMark.getAttribute('opacity'), q.okMark.getAttribute('opacity'), q.mark.textContent + q.mark.getAttribute('opacity')]),
        water: [...G.B.L.water.querySelectorAll('polyline')].map(e => e.getAttribute('points') + e.getAttribute('stroke')).join('|'),
        flows: G.flows } };
    }, { id, variant, mode });
    for (const id of ids) for (const variant of ['ok', 'fail']) {
      const res = {};
      for (const mode of ['normal', 'fast', 'instant', 'tap']) res[mode] = await runOne(id, variant, mode);
      const base = res.normal.out;
      ok(base && base.success === (variant === 'ok'), `${id} ${variant}: 보통 속도 판정이 예상대로`, base && base.success);
      for (const mode of ['fast', 'instant', 'tap']) ok(res[mode].out && eq(res[mode].out, base), `${id} ${variant}: ${mode} 판정·표시가 보통과 같음`, res[mode]);
      ok(res.fast.ms < res.normal.ms && res.instant.ms <= res.fast.ms + 50 && res.tap.ms < res.normal.ms, `${id} ${variant}: 빠르기 순서 (보통 ${res.normal.ms} > 빠르게 ${res.fast.ms} ≥ 바로 ${res.instant.ms}, 탭 ${res.tap.ms})`);
      console.log(`  ${id} ${variant.padEnd(4)} 보통 ${res.normal.ms}ms, 빠르게 ${res.fast.ms}ms, 바로 결과 ${res.instant.ms}ms, 한 번 누름 ${res.tap.ms}ms → ${base.success ? '성공' : '실패'}`);
    }
    // 물 흘리기 전 확인: 조각이 남았을 때만
    const cf = await p.evaluate(() => {
      Settings.set('confirmFlow', true); Settings.set('flowSpeed', 'instant');
      const L = LEVELS.find(l => l.id === '1-3'); startStage(L);
      startFlow(); const asked = overlayOpen('confirm') && $('confirmText').textContent; const phase1 = G.phase;
      ACTIONS.confirmNo();
      L.solution.forEach(s => G.placed[s.cell[0] + ',' + s.cell[1]] = { type: s.piece, dir: s.dir || Engine.DIRS[s.piece][0] }); renderPieces(); renderInv();
      const left = Engine.TYPES.reduce((n, tp) => n + Math.max(0, invLeft(tp)), 0);
      startFlow(); const asked2 = overlayOpen('confirm'); const phase2 = G.phase;
      return { asked, phase1, left, asked2, phase2 };
    });
    ok(cf.asked && /남았어요|left/.test(cf.asked) && cf.phase1 === 'edit', '확인 켬 + 조각 남음 → 묻고 기다림', cf);
    ok(cf.left > 0 ? cf.asked2 : (!cf.asked2 && cf.phase2 === 'flow'), '조각을 다 쓰면 묻지 않음 (남았으면 물음)', cf);
    // 길게 누르기 시간
    const lp = [];
    for (const v of ['short', 'normal', 'long']) {
      await p.evaluate(v => { Settings.set('longPress', v); Settings.set('confirmFlow', false); const L = TUTORIALS[0]; startStage(L); G.placed = { '1,1': { type: 'trough', dir: 'right' } }; renderPieces(); renderInv(); }, v);
      await p.waitForTimeout(300);
      const box = await p.evaluate(() => { const svg = $('board'), pt = svg.createSVGPoint(); pt.x = 1.5; pt.y = 1.5; const q = pt.matrixTransform(svg.getScreenCTM()); return { x: q.x, y: q.y }; });
      await p.mouse.move(box.x, box.y); await p.mouse.down();
      const t0 = Date.now(); let took = -1;
      while (Date.now() - t0 < 1500) { if (await p.evaluate(() => !G.placed['1,1'])) { took = Date.now() - t0; break; } await p.waitForTimeout(25); }
      await p.mouse.up();
      lp.push([v, took]);
    }
    ok(lp[0][1] > 200 && lp[0][1] < 480 && lp[1][1] > 420 && lp[1][1] < 700 && lp[2][1] > 720 && lp[2][1] < 1050, '길게 누르기 0.3 / 0.5 / 0.8초', lp);
    console.log('  길게 누르기(ms):', lp.map(x => x.join(' ')).join(', '));
    // 빠른 설정 → 설정 전체 보기 → 돌아오면 판 그대로
    const qs = await p.evaluate(async () => {
      Settings.set('flowSpeed', 'normal');
      const L = LEVELS.find(l => l.id === '2-5'); startStage(L);
      G.placed = { [L.solution[0].cell.join(',')]: { type: L.solution[0].piece, dir: L.solution[0].dir || Engine.DIRS[L.solution[0].piece][0] } }; renderPieces(); renderInv();
      const before = JSON.stringify(G.placed);
      pauseGame();
      const quick = [...$('quickSet').querySelectorAll('[data-key]')].map(e => e.dataset.key);
      $('quickSet').querySelector('.seg button[data-v=fast]').click();
      document.querySelector('[data-act=fullSettings]').click();
      await new Promise(r => setTimeout(r, 300));
      const inSettings = current;
      handleBack();
      await new Promise(r => setTimeout(r, 300));
      return { quick, inSettings, back: current, pause: overlayOpen('pause'), same: JSON.stringify(G.placed) === before, lvl: G.level && G.level.id, speed: Settings.get('flowSpeed') };
    });
    ok(eq(qs.quick, ['sfxVolume', 'musicVolume', 'flowSpeed']), '빠른 설정 3개 (효과음, 음악, 물 흐름 속도)', qs.quick);
    ok(qs.inSettings === 'settings' && qs.back === 'play' && qs.pause && qs.same && qs.lvl === '2-5' && qs.speed === 'fast', '설정 전체 보기 갔다 와도 판 그대로', qs);
    // 흐르는 중에 설정 갔다 오기
    const qs2 = await p.evaluate(async () => {
      Settings.set('flowSpeed', 'normal');
      const L = LEVELS.find(l => l.id === '3-6'); startStage(L);
      L.solution.forEach(s => G.placed[s.cell[0] + ',' + s.cell[1]] = { type: s.piece, dir: s.dir || Engine.DIRS[s.piece][0] }); renderPieces(); renderInv();
      startFlow(); await new Promise(r => setTimeout(r, 300)); pauseGame();
      ACTIONS.fullSettings(); await new Promise(r => setTimeout(r, 200)); handleBack(); await new Promise(r => setTimeout(r, 200));
      resumeGame();
      const t0 = performance.now(); while (!(overlayOpen('resultOk') || overlayOpen('resultFail'))) { await new Promise(r => setTimeout(r, 50)); if (performance.now() - t0 > 20000) break; }
      return overlayOpen('resultOk');
    });
    ok(qs2, '흐르는 중 설정 갔다 와서 계속하면 끝까지 흐르고 성공');
    ok(p.errs.length === 0, '오류 없음', p.errs);
    await ctx.close();
  }

  // ===== 기준 3: 백업 코드 =====
  console.log('[3] 기록 백업과 불러오기');
  {
    const A = await open(browser);
    await A.p.evaluate(() => {
      Settings.set('lang', 'ko');
      const d = Save.data; d.tutorialDone = true; d.coins = 123; d.ledger = null; // (거래 기록 없는 예전 기록처럼: 불러올 때 잔액에 맞춰 거래가 만들어짐)
      ['1-1', '1-2', '1-3', '2-4', '5-1'].forEach((id, i) => d.stages[id] = { cleared: true, stars: 1 + i % 3, minFlows: 1 + i, hintUsed: false, noHint: true });
      d.stageCoins = { '1-1': 1, '1-2': 2 }; d.ach = { firstSplit: 1, ch1: 1 }; d.counters.oneShot = 3;
      d.ownedItems = ['th_deep', 'fx_particles', 'cap_hex', '용 테스트 한글']; d.equipped = { water: 'fx_particles', win: 'win_glow', theme: 'th_deep', cap: 'cap_hex' };
      d.daily = { '2026-12-09': [{ stars: 3 }, { stars: 2 }, null] }; d.dailyCoins = { '2026-12-09#1': 3 }; d.dailyDays = { '2026-12-09': 1 }; d.bestStreak = 1;
      Save.write(); show('settings');
    });
    await A.p.waitForTimeout(200);
    await A.p.click('button.srow[data-key=backup]');
    const code = await A.p.inputValue('#backupCode');
    const aData = await A.p.evaluate(() => JSON.parse(localStorage.getItem(CONFIG.SAVE_KEY)));
    ok(/^FLOWCRAFT1\.[0-9a-f]{8}\./.test(code), '백업 코드 형식 (버전 + 검사값)', code.slice(0, 30));
    console.log('  백업 코드 길이', code.length, '글자');
    // 파일로 저장
    const [dl] = await Promise.all([A.p.waitForEvent('download'), A.p.click('#dlgPanel button:nth-child(2)')]);
    const fpath = require('os').tmpdir() + '/backup-file.txt'; await dl.saveAs(fpath);
    ok(require('fs').readFileSync(fpath, 'utf8').trim() === code, '파일로 저장한 내용 = 코드', dl.suggestedFilename());

    const B = await open(browser); // 다른 브라우저(저장소가 따로)
    await B.p.evaluate(() => { Settings.set('lang', 'en'); Settings.set('musicVolume', 10); Save.data.coins = 7; Save.data.ledger = null; Save.adopt(Save.data); Save.write(); show('settings'); });
    await B.p.waitForTimeout(200);
    const bBefore = await B.p.evaluate(() => JSON.parse(JSON.stringify(Save.data)));
    // 한 글자 바꾸기 → 거부 (앞부분, 검사값, 내용 여러 곳, 끝 글자)
    const flips = [0, 5, 11, 14, 20, 40, Math.floor(code.length / 2), code.length - 3, code.length - 1];
    const flip = (s, i) => { const ch = s[i]; let r = ch === 'A' ? 'B' : 'A'; if (/[0-9a-f]/.test(ch) && i > 10 && i < 19) r = ch === '0' ? '1' : '0'; return s.slice(0, i) + r + s.slice(i + 1); };
    for (const i of flips) {
      await B.p.click('button.srow[data-key=restore]');
      await B.p.fill('#restoreCode', flip(code, i));
      await B.p.click('#dlgPanel .row button.primary');
      const msg = await B.p.textContent('#dlgPanel .derr');
      ok(msg === 'This is not a valid backup code' && !(await B.p.$('#dlgPanel .sum')), `한 글자 바꾼 코드 거부 (위치 ${i})`, msg);
      await B.p.evaluate(() => closeOverlay('dlg'));
    }
    for (const bad of [code.slice(0, code.length - 10), code.replace('FLOWCRAFT1', 'WATERPIPE1'), 'hello', '']) {
      await B.p.click('button.srow[data-key=restore]'); await B.p.fill('#restoreCode', bad); await B.p.click('#dlgPanel .row button.primary');
      ok((await B.p.textContent('#dlgPanel .derr')) === 'This is not a valid backup code', '잘린·다른 게임 코드 거부', bad.slice(0, 20));
      await B.p.evaluate(() => closeOverlay('dlg'));
    }
    // 다른 게임: 형식·검사값은 맞지만 app 이 다름
    const other = await B.p.evaluate(() => { const body = Backup.b64(JSON.stringify({ app: 'othergame', v: 1, data: { stages: {} } })); return `FLOWCRAFT1.${Backup.hash('FLOWCRAFT1.' + body)}.${body}`; });
    await B.p.click('button.srow[data-key=restore]'); await B.p.fill('#restoreCode', other); await B.p.click('#dlgPanel .row button.primary');
    ok((await B.p.textContent('#dlgPanel .derr')) === 'This is not a valid backup code', '다른 게임 데이터 거부');
    await B.p.evaluate(() => closeOverlay('dlg'));
    ok(eq(await B.p.evaluate(() => JSON.parse(JSON.stringify(Save.data))), bBefore), '거부할 때 기록은 그대로');
    // 올바른 코드 (줄바꿈·공백이 섞여도 됨) → 요약 → 바꾸기
    await B.p.click('button.srow[data-key=restore]');
    await B.p.fill('#restoreCode', '  ' + code.slice(0, 50) + '\n' + code.slice(50) + '\n');
    await B.p.click('#dlgPanel .row button.primary');
    const sum = await B.p.textContent('#dlgPanel .sum');
    ok(/TutorialDone/.test(sum) && /Stages cleared5/.test(sum) && /Stars9/.test(sum) && /Coins123/.test(sum), '요약: 튜토리얼, 클리어 5, 별 9, 코인 123', sum);
    ok((await B.p.textContent('#dlgPanel')).includes('Replace your current records'), '바꿀까요? 물음');
    await B.p.click('#dlgPanel .row button.primary');
    const bAfter = await B.p.evaluate(() => JSON.parse(localStorage.getItem(CONFIG.SAVE_KEY)));
    for (const k of ['tutorialDone', 'coins', 'stages', 'stageCoins', 'ach', 'counters', 'ownedItems', 'equipped', 'daily', 'dailyCoins', 'dailyDays', 'bestStreak'])
      ok(eq(bAfter[k], aData[k]), `다른 브라우저에 불러온 ${k} 같음`, [bAfter[k], aData[k]]);
    ok(bAfter.settings.lang === 'en' && bAfter.settings.musicVolume === 10, '이 기기의 설정은 그대로', bAfter.settings);
    ok(await B.p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim().toLowerCase() !== '#0e1424'), '불러온 테마가 바로 적용 (심해 기지)');
    // 되돌리기 1번
    await B.p.waitForTimeout(300);
    ok(!!(await B.p.$('button.srow[data-key=undoRestore]')), "'불러오기 되돌리기' 항목 보임");
    await B.p.click('button.srow[data-key=undoRestore]'); await B.p.click('[data-act=confirmYes]');
    const bUndo = await B.p.evaluate(() => JSON.parse(localStorage.getItem(CONFIG.SAVE_KEY)));
    ok(bUndo.coins === 7 && Object.keys(bUndo.stages).length === 0, '되돌리면 불러오기 전 기록', { c: bUndo.coins });
    await B.p.waitForTimeout(300);
    ok(!(await B.p.$('button.srow[data-key=undoRestore]')), '되돌린 뒤 항목 숨김 (1번만)');
    // 파일로 불러오기
    await B.p.click('button.srow[data-key=restore]');
    await B.p.setInputFiles('#restoreFile', fpath);
    await B.p.waitForSelector('#dlgPanel .sum');
    ok(/Coins123/.test(await B.p.textContent('#dlgPanel .sum')), '파일 골라 불러오기 → 요약');
    ok(A.p.errs.length === 0 && B.p.errs.length === 0, '오류 없음', A.p.errs.concat(B.p.errs));
    await A.ctx.close(); await B.ctx.close();
  }

  // ===== 기준 6: 지원하지 않는 기기 =====
  console.log('[6] 진동·화면 꺼짐 방지 지원 여부');
  {
    const rows = async p => { await p.evaluate(() => show('settings')); await p.waitForTimeout(150); return p.evaluate(() => [...document.querySelectorAll('#settingsList [data-key]')].map(e => e.dataset.key)); };
    const play = async p => p.evaluate(async () => { Settings.set('flowSpeed', 'instant'); const L = TUTORIALS[0]; startStage(L); tapCell(1, 1); tapCell(1, 1); startFlow(); await new Promise(r => setTimeout(r, 1800)); return overlayOpen('resultOk') || overlayOpen('resultFail'); });
    // PC 브라우저 (vibrate 는 있지만 터치가 아님)
    let { ctx, p } = await open(browser);
    let r = await rows(p);
    ok(!r.includes('vibration'), 'PC: 진동 숨김'); ok(r.includes('keepAwake'), 'PC 크롬: 화면 꺼짐 방지 보임 (Wake Lock 지원)');
    ok(await play(p), 'PC: 플레이 정상'); ok(p.errs.length === 0, 'PC: 오류 없음', p.errs); await ctx.close();
    // 안드로이드 크롬 흉내 (터치 + vibrate)
    ({ ctx, p } = await open(browser, { hasTouch: true, isMobile: true }, () => { navigator.vibrate = function (x) { (window.__vib = window.__vib || []).push(x); return true; }; }));
    r = await rows(p);
    ok(r.includes('vibration'), '터치 + 진동 지원: 진동 보임');
    await play(p);
    const vib = await p.evaluate(() => window.__vib || []);
    ok(eq(vib, [10, 10, [30, 70, 30]]), '진동: 놓기·돌리기 10ms, 성공 짧게 두 번', vib);
    await p.evaluate(async () => { window.__vib = []; const L = TUTORIALS[0]; startStage(L); G.placed = { '3,2': { type: 'trough', dir: 'left' } }; renderPieces(); startFlow(); await new Promise(r => setTimeout(r, 1500)); });
    ok(eq(await p.evaluate(() => window.__vib), [60]), '진동: 실패 60ms 한 번', await p.evaluate(() => window.__vib));
    await p.evaluate(() => { Settings.set('vibration', false); window.__vib = []; startStage(TUTORIALS[0]); tapCell(1, 1); });
    ok(eq(await p.evaluate(() => window.__vib), []), '진동 끄면 안 울림');
    ok(p.errs.length === 0, '모바일: 오류 없음', p.errs); await ctx.close();
    // 아이폰 브라우저 흉내 (vibrate 없음, Wake Lock 없음)
    ({ ctx, p } = await open(browser, { hasTouch: true, isMobile: true }, () => { delete Navigator.prototype.vibrate; try { Object.defineProperty(Navigator.prototype, 'wakeLock', { get: () => undefined, configurable: true }); } catch (e) {} }));
    r = await rows(p);
    ok(!r.includes('vibration') && !r.includes('keepAwake'), '지원 안 함: 진동·화면 꺼짐 방지 숨김', r);
    ok(await play(p), '지원 안 함: 플레이 정상');
    ok(p.errs.length === 0, '지원 안 함: 오류 없음', p.errs); await ctx.close();
    // 화면 꺼짐 방지: 플레이 화면에서만 켜짐
    ({ ctx, p } = await open(browser, {}, () => { const st = { n: 0 }; window.__wl = st; Object.defineProperty(Navigator.prototype, 'wakeLock', { get: () => ({ request: async () => { st.n++; const l = new EventTarget(); l.release = async () => { st.n--; }; return l; } }), configurable: true }); }));
    const wl = await p.evaluate(async () => { const w = []; const z = () => new Promise(r => setTimeout(r, 100)); startStage(TUTORIALS[0]); await z(); w.push(window.__wl.n); show('title'); await z(); w.push(window.__wl.n); Settings.set('keepAwake', false); startStage(TUTORIALS[0]); await z(); w.push(window.__wl.n); Settings.set('keepAwake', true); await z(); w.push(window.__wl.n); return w; });
    ok(eq(wl, [1, 0, 0, 1]), '화면 꺼짐 방지: 플레이 중 켜짐, 나가면 꺼짐, 설정 끄면 꺼짐', wl);
    ok(p.errs.length === 0, 'Wake Lock: 오류 없음', p.errs); await ctx.close();
  }

  // ===== 정보: config 값이 비면 숨김, 채우면 보임 =====
  console.log('[정보] 개인정보·문의·평가하기');
  {
    const { ctx, p } = await open(browser);
    let r = await p.evaluate(() => { APP_INFO.PRIVACY_URL = ''; APP_INFO.CONTACT_EMAIL = ''; show('settings'); return [...document.querySelectorAll('#settingsList [data-key]')].map(e => e.dataset.key); });
    ok(!r.includes('privacy') && !r.includes('contact') && !r.includes('rate') && !r.includes('dailyReminder'), '빈 값·웹: 개인정보·문의·평가하기·알림 숨김', r);
    r = await p.evaluate(() => { APP_INFO.PRIVACY_URL = 'https://example.com/p'; APP_INFO.CONTACT_EMAIL = 'a@example.com'; APP_INFO.PLAY_STORE_URL = 'https://play.google.com/x'; renderSettings(); return [...document.querySelectorAll('#settingsList [data-key]')].map(e => e.dataset.key); });
    ok(r.includes('privacy') && r.includes('contact') && !r.includes('rate'), '값을 채우면 개인정보·문의 보임, 웹이라 평가하기는 숨김', r);
    r = await p.evaluate(() => { window.Capacitor = { isNativePlatform: () => true }; renderSettings(); return [...document.querySelectorAll('#settingsList [data-key]')].map(e => e.dataset.key); });
    ok(r.includes('rate'), '앱(Capacitor)에서는 평가하기 보임');
    ok(p.errs.length === 0, '오류 없음', p.errs); await ctx.close();
  }

  console.log(`\n자동 테스트: 통과 ${pass} / 실패 ${fail}`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
