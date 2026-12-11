// 기준 4 (글자 크게 + 영어, 360x640 모든 화면 겹침·잘림) + 기준 5 (색약 보조 흑백) 스크린숏과 자동 검사
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs');
const OUT = process.argv[2] || require('path').join(__dirname, '..', 'docs', 'settings-v0.8.0', 'large-en');
fs.mkdirSync(OUT, { recursive: true });
const GAME = 'file://' + require('path').join(__dirname, '..', 'game.html');

// 화면에 보이는 요소 중 (1) 화면 밖으로 나감 (2) 글자가 칸을 넘침 (3) 버튼끼리 겹침 을 찾음
const CHECK = () => {
  const vw = innerWidth, vh = innerHeight, bad = [];
  const roots = [...document.querySelectorAll('.screen.on, .overlay.on')];
  const vis = e => { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const scrollParent = e => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p; } return null; };
  const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ').join('.') : '')) + ' "' + (e.textContent || '').trim().slice(0, 30) + '"';
  const hidden = e => { for (let p = e; p; p = p.parentElement) if (!vis(p) && p !== document.body && p !== document.documentElement) return true; return false; };
  for (const root of roots) {
    const els = [...root.querySelectorAll('button, .sn, .sd, .sv, h1, h2, h3, .tip, .dtext, .derr, .qn, .ttl, .sub, .nm, .ds, .st, .stage, .coins, .date, .streak, .muted, .sgroup, label, input, textarea, .num, .lk')].filter(e => !hidden(e) && !e.closest('svg') && !e.closest('#scene'));
    for (const e of els) {
      const r = e.getBoundingClientRect(), sp = scrollParent(e);
      if (r.right > vw + 0.5 || r.left < -0.5) bad.push('화면 밖(가로) ' + name(e) + ` ${r.left.toFixed(0)}~${r.right.toFixed(0)}`);
      if (!sp && (r.bottom > vh + 0.5 || r.top < -0.5)) bad.push('화면 밖(세로) ' + name(e) + ` ${r.top.toFixed(0)}~${r.bottom.toFixed(0)}`);
      if (sp) { const pr = sp.getBoundingClientRect(); if (r.right > pr.right + 0.5) bad.push('스크롤 칸 밖 ' + name(e)); }
      if (e.tagName !== 'TEXTAREA' && e.tagName !== 'INPUT' && (e.scrollWidth > e.clientWidth + 1 || (e.tagName === 'BUTTON' && e.scrollHeight > e.clientHeight + 1))) bad.push('글자 넘침 ' + name(e) + ` ${e.scrollWidth}>${e.clientWidth} ${e.scrollHeight}>${e.clientHeight}`);
    }
    const btns = els.filter(e => e.tagName === 'BUTTON' || e.tagName === 'INPUT');
    for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
      const a = btns[i], b = btns[j]; if (a.contains(b) || b.contains(a)) continue;
      const A = a.getBoundingClientRect(), B = b.getBoundingClientRect();
      const w = Math.min(A.right, B.right) - Math.max(A.left, B.left), h = Math.min(A.bottom, B.bottom) - Math.max(A.top, B.top);
      if (w > 2.5 && h > 2.5) bad.push('겹침 ' + name(a) + ' / ' + name(b));
    }
    // 눌리는 요소 44px 이상
    for (const e of btns) { if (e.type === 'file' || e.closest('#editor')) continue; const r = e.getBoundingClientRect(); if (r.width < 43.5 || r.height < 43.5) bad.push('44px 미만 ' + name(e) + ` ${r.width.toFixed(0)}x${r.height.toFixed(0)}`); }
  }
  return [...new Set(bad)];
};

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2, locale: 'en-US', hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { navigator.vibrate = () => true; }); // 진동 항목도 보이게 (안드로이드 크롬)
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(GAME); await p.waitForTimeout(400);
  await p.evaluate(() => {
    document.getElementById('opening') && document.getElementById('opening').remove();
    const d = Save.data; d.tutorialDone = true; d.coins = 245;
    for (let c = 0; c < 3; c++) for (let i = 0; i < 10; i++) d.stages[levelAt(c, i).id] = { cleared: true, stars: 1 + (i % 3), minFlows: 1 };
    for (let i = 0; i < 4; i++) d.stages[levelAt(3, i).id] = { cleared: true, stars: 3, minFlows: 1 };
    d.ach = { firstSplit: 1, ch1: 1, ch3: 1 }; Save.write();
    Settings.set('lang', 'auto'); Settings.set('textSize', 'large');
  });
  const report = [];
  let n = 0;
  const snap = async (label, setup) => {
    if (setup) await p.evaluate(setup);
    await p.waitForTimeout(450);
    const bad = await p.evaluate(CHECK);
    const file = `${String(++n).padStart(2, '0')}-${label}.png`;
    await p.screenshot({ path: `${OUT}/${file}` });
    report.push({ file, bad });
    console.log(file, bad.length ? '\n   ' + bad.join('\n   ') : 'OK');
  };
  const solve = id => `(() => { const L = LEVELS.find(l => l.id === '${id}') || TUTORIALS.find(l => l.id === '${id}'); delete Save.data.runs[L.id]; startStage(L); L.solution.forEach(s => G.placed[s.cell[0] + ',' + s.cell[1]] = { type: s.piece, dir: s.dir || Engine.DIRS[s.piece][0] }); renderPieces(); renderInv(); return L; })()`;
  const waitRes = async () => { await p.waitForFunction(() => overlayOpen('resultOk') || overlayOpen('resultFail'), null, { timeout: 20000 }); await p.waitForTimeout(900); };

  await snap('title', () => show('title'));
  await snap('zones', () => show('chapters'));
  await snap('stages', () => { Save.data.last.chapter = 3; show('stages'); });
  await snap('play-T1-tip', () => startStage(TUTORIALS[0]));
  await snap('play-1-3', () => startStage(LEVELS.find(l => l.id === '1-3')));
  await snap('play-10-7', () => startStage(LEVELS.find(l => l.id === '10-7')));
  await snap('pause-quick', () => { startStage(LEVELS.find(l => l.id === '3-6')); pauseGame(); });
  await snap('confirm-flow', () => { closeOverlays(); Settings.set('confirmFlow', true); startStage(LEVELS.find(l => l.id === '3-6')); startFlow(); });
  await p.evaluate(() => { closeOverlays(); Settings.set('confirmFlow', false); Settings.set('flowSpeed', 'instant'); });
  await p.evaluate(`${solve('2-5')}; startFlow();`); await waitRes(); await snap('result-success');
  await p.evaluate(`(() => { const L = ${solve('8-4')}; const ks = Object.keys(G.placed); delete G.placed[ks[ks.length - 1]]; renderPieces(); renderInv(); startFlow(); })()`); await waitRes(); await snap('result-fail');
  await snap('daily', () => { closeOverlays(); Daily.sel = Daily.today(); show('daily'); });
  await snap('shop', () => { shopTab = 'theme'; show('shop'); });
  await snap('achievements', () => show('achievements'));
  await p.evaluate(() => show('settings'));
  const H = await p.evaluate(() => $('settingsList').scrollHeight - $('settingsList').clientHeight);
  for (let y = 0, k = 1; ; y += 420, k++) { await snap('settings-' + k, `$('settingsList').scrollTop = ${Math.min(y, H)}`); if (y >= H) break; }
  await snap('dlg-backup', () => { $('settingsList').scrollTop = 0; SETTING_ACTIONS.backup(); });
  await snap('dlg-restore-error', () => { SETTING_ACTIONS.restore(); $('restoreCode').value = 'FLOWCRAFT1.123'; $('dlgPanel').querySelector('.row .primary').click(); });
  await snap('dlg-restore-summary', () => { const d = JSON.parse(JSON.stringify(Save.data)); SETTING_ACTIONS.restore(); $('restoreCode').value = Backup.make(d); $('dlgPanel').querySelector('.row .primary').click(); });
  await snap('dlg-erase', () => { closeOverlay('dlg'); SETTING_ACTIONS.resetData(); });
  await snap('dlg-credits', () => { closeOverlay('dlg'); SETTING_ACTIONS.credits(); });
  await snap('confirm-defaults', () => { closeOverlay('dlg'); document.querySelector('.sreset').click(); });
  await p.evaluate(() => closeOverlays());
  // 한국어 + 크게 몇 장 (참고)
  await p.evaluate(() => Settings.set('lang', 'ko'));
  await snap('ko-settings-1', () => { show('settings'); $('settingsList').scrollTop = 0; });
  await snap('ko-pause-quick', () => { startStage(LEVELS.find(l => l.id === '3-6')); pauseGame(); });
  await snap('ko-dlg-erase', () => { closeOverlays(); show('settings'); SETTING_ACTIONS.resetData(); });
  fs.writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
  console.log('오류:', errs.length ? errs : '없음', '| 문제 있는 화면:', report.filter(r => r.bad.length).length, '/', report.length);
  await browser.close();
})();
