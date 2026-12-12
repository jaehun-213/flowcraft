// 휴대폰 터치로 놓인 조각을 보관함 위로 끌어 빼기: 보관함 모양이 그대로인지 (2026-12-12 재훈 제보: 보관함이 사라지고 판이 커짐)
const { chromium, devices } = require('/opt/node22/lib/node_modules/playwright');
const path = require('path');
let pass = 0, fail = 0; const ok = (c, n, x) => { c ? pass++ : fail++; console.log((c ? '  통과 ' : '  실패 ') + n + (c ? '' : '  → ' + JSON.stringify(x))); };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ ...devices['Galaxy S9+'], locale: 'ko-KR' });
  const p = await ctx.newPage();
  await p.goto('file://' + path.join(__dirname, '..', 'game.html'));
  await p.waitForTimeout(4500); // 오프닝
  const pos = await p.evaluate(() => {
    const L = Daily.levels('2026-12-12')[2]; startStage(L, false, { date: '2026-12-12', idx: 2 });
    const s = L.slots[L.slots.length - 1], type = Engine.TYPES.find(t => L.inventory[t] > 0);
    placeFromInv(s[0], s[1], type);
    const pt = G.B.svg.createSVGPoint(); pt.x = s[1] + .5; pt.y = s[0] + .5; const q = pt.matrixTransform(G.B.svg.getScreenCTM());
    const ir = $('inv').getBoundingClientRect();
    return { x: q.x, y: q.y, ix: ir.left + ir.width / 2, iy: ir.top + ir.height / 2, inv: ir.toJSON(), board: $('board').getBoundingClientRect().toJSON() };
  });
  const cdp = await ctx.newCDPSession(p);
  const T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await T('touchStart', pos.x, pos.y);
  const N = 25; const sizes = [];
  for (let i = 1; i <= N; i++) {
    await T('touchMove', pos.x + (pos.ix - pos.x) * i / N, pos.y + (pos.iy - pos.y) * i / N); await p.waitForTimeout(16);
    sizes.push(await p.evaluate(() => { const r = $('inv').getBoundingClientRect(), bb = $('board').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(bb.height)]; }));
  }
  const hover = await p.evaluate(() => $('inv').classList.contains('dropping'));

  for (let k = 0; k < 6; k++) { await T('touchMove', pos.ix + (k % 2 ? 3 : -3), pos.iy); await p.waitForTimeout(16); sizes.push(await p.evaluate(() => { const r = $('inv').getBoundingClientRect(), bb = $('board').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(bb.height)]; })); }
  await T('touchEnd'); await p.waitForTimeout(500);
  const end = await p.evaluate(() => ({ placed: Object.keys(G.placed).length, ghost: getComputedStyle($('dragGhost')).display }));
  ok(hover, '보관함 위에서 빼기 표시 켜짐');
  ok(sizes.every(s => s[0] === Math.round(pos.inv.width) && s[1] === Math.round(pos.inv.height)), '끄는 동안 보관함 크기 그대로', sizes.filter(s => s[0] !== Math.round(pos.inv.width)).slice(0, 3));
  ok(sizes.every(s => s[2] === Math.round(pos.board.height)), '끄는 동안 판 크기 그대로');
  ok(end.placed === 0 && end.ghost === 'none', '보관함에 놓으면 빠짐', end);
  // 친구 코드 칸 안내 글자: 보통 간격이면 글자 폭이 좁음 (간격 3px 이면 넓음)
  const w = await p.evaluate(() => { const d = document.createElement('div'); d.className = 'addrow'; d.style.cssText = 'position:fixed;top:0;left:0;width:300px'; const i = document.createElement('input'); i.placeholder = '친구 코드 6자리'; d.appendChild(i); document.body.appendChild(d); return i; }).then(() => 0);
  await p.evaluate(() => document.querySelector('.addrow input').scrollIntoView());
  const shot = await p.locator('.addrow input').last().screenshot({ path: '/tmp/ph.png' });
  ok(!!shot, '친구 코드 칸 그림 저장 (/tmp/ph.png)');
  await b.close();
  console.log(`\n끌기 테스트: 통과 ${pass} / 실패 ${fail}`); if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
