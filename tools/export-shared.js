// game.html 안의 엔진·판정 규칙·오늘의 퍼즐 문제를 서버(Supabase Edge Function, Deno)용 파일로 그대로 꺼낸다.
// 게임과 서버가 '같은 코드'로 계산하게 하는 장치. game.html 을 고친 뒤 반드시 실행: node tools/export-shared.js
// --check : 서버용 파일이 game.html 과 똑같은지 검사만 (다르면 실패)
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'game.html'), 'utf8');
const block = (a, b) => {
  const i = html.indexOf(a), j = html.indexOf(b);
  if (i < 0 || j < i) throw new Error('표시를 찾을 수 없음: ' + a);
  return html.slice(i, j + b.length) + '\n';
};
// 서버에 필요한 설정값만 (규칙에 영향을 주는 숫자). 게임의 CONFIG 에서 그대로 읽는다
const cfgSrc = html.slice(html.indexOf('const CONFIG = {'), html.indexOf('\n};', html.indexOf('const CONFIG = {')) + 3);
const CONFIG = new Function(cfgSrc + '\nreturn CONFIG;')();
const KEYS = ['VERSION', 'SOURCE_AMOUNT', 'ICE_MELT', 'VALVE_MAX_PASSES', 'STARS3_MAX_FLOWS', 'STARS2_MAX_FLOWS', 'HINT_STAR_CAP', 'ONLINE'];
const sub = {}; KEYS.forEach(k => { if (k in CONFIG) sub[k] = CONFIG[k]; });
const HEAD = '// 자동 생성 파일: 직접 고치지 마세요. game.html 을 고친 뒤 node tools/export-shared.js 로 다시 만듭니다.\n';
const files = {
  'supabase/functions/_shared/core.js': HEAD + '/* eslint-disable */\n// 게임 CONFIG 중 규칙에 쓰이는 값\nconst CONFIG = ' + JSON.stringify(sub, null, 2) + ';\n' +
    block('// ==ENGINE START==', '// ==ENGINE END==') + block('// ==RULES START==', '// ==RULES END==') + 'export { CONFIG, Engine, Rules };\n',
  'supabase/functions/_shared/daily-data.js': HEAD + block('// ==DAILY START==', '// ==DAILY END==') + 'export { DAILY_DATA };\n',
};
const check = process.argv.includes('--check');
let bad = 0;
for (const [f, txt] of Object.entries(files)) {
  const p = path.join(ROOT, f);
  if (check) { const cur = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : ''; if (cur !== txt) { bad++; console.log('다름: ' + f + ' (node tools/export-shared.js 실행 필요)'); } else console.log('같음: ' + f); }
  else { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, txt); console.log('만듦: ' + f + ' (' + (txt.length / 1024).toFixed(1) + ' KB)'); }
}
process.exit(bad ? 1 : 0);
