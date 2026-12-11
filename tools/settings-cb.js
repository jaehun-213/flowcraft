// 기준 5: 색약 보조 켜고/끄고 흑백 스크린숏 비교
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const fs = require('fs'); const OUT = require('path').join(__dirname, '..', 'docs', 'settings-v0.8.0', 'colorassist'); fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
  const p = await (await b.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 })).newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file://' + require('path').join(__dirname, '..', 'game.html')); await p.waitForTimeout(300);
  await p.evaluate(() => { document.getElementById('opening').remove(); Settings.set('lang', 'ko'); Settings.set('flowSpeed', 'instant'); Save.data.tutorialDone = true; });
  const cases = [['8-4', 'fail'], ['8-4', 'ok'], ['1-3', 'fail'], ['2-5', 'ok']];
  for (const [id, v] of cases) for (const cb of [false, true]) {
    await p.evaluate(({ id, v, cb }) => {
      Settings.set('colorAssist', cb); closeOverlays();
      const L = LEVELS.find(l => l.id === id); delete Save.data.runs[id]; startStage(L);
      L.solution.forEach(s => G.placed[s.cell[0] + ',' + s.cell[1]] = { type: s.piece, dir: s.dir || Engine.DIRS[s.piece][0] });
      if (v === 'fail') { const ks = Object.keys(G.placed); delete G.placed[ks[ks.length - 1]]; }
      renderPieces(); renderInv(); startFlow();
    }, { id, v, cb });
    await p.waitForFunction(() => overlayOpen('resultOk') || overlayOpen('resultFail')); await p.waitForTimeout(1300);
    if (v === 'ok') { await p.evaluate(() => closeOverlay('resultOk')); await p.waitForTimeout(500); } // 판 위 표시를 보려고 결과 창은 닫고 한 장, 결과 창 위 한 장
    await p.addStyleTag({ content: 'html{filter:grayscale(1)}' });
    await p.screenshot({ path: `${OUT}/${id}-${v}-cb${cb ? 'ON' : 'OFF'}.png` });
    if (v === 'ok') { await p.evaluate(() => openOverlay('resultOk')); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/${id}-${v}-cb${cb ? 'ON' : 'OFF'}-panel.png` }); }
    await p.evaluate(() => document.querySelectorAll('style').forEach(s => { if (s.textContent.includes('grayscale(1)')) s.remove(); }));
  }
  console.log('오류:', errs.length ? errs : '없음');
  await b.close();
})();
