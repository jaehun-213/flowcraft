// 웹에 올릴 파일을 _site/ 에 모은다 (GitHub Pages 가 이 폴더를 올림).
//   index.html          = game.html (게임)
//   privacy.html        = docs/privacy.md 를 웹 페이지로
//   delete-account.html = web/delete-account.html (앱 밖에서 계정 삭제)
// 주소·공개 키·문의 메일은 game.html 의 CONFIG.ONLINE, APP_INFO 에서 읽는다. 비밀 키는 쓰지 않는다.
// 사용: node tools/build-web.js [--url 주소 --key 공개키]  (검사 때 로컬 서버 주소로 바꿀 때만)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, '_site');
const game = fs.readFileSync(path.join(root, 'game.html'), 'utf8');
const pick = re => { const m = game.match(re); return m ? m[1] : ''; };
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const site = {
  SUPABASE_URL: arg('--url') || pick(/SUPABASE_URL:\s*'([^']*)'/),
  SUPABASE_KEY: arg('--key') || pick(/SUPABASE_KEY:\s*'([^']*)'/),
  CONTACT_EMAIL: pick(/CONTACT_EMAIL:\s*'([^']*)'/),
  DELETE_URL: 'delete-account.html',
  EMAIL_LOGIN: arg('--email') || pick(/EMAIL:\s*(true|false),/) || 'false',
};
if (/sb_secret|service_role/.test(site.SUPABASE_KEY)) { console.error('비밀 키는 웹에 넣을 수 없어요. 공개 키(publishable)를 쓰세요.'); process.exit(1); }
const fill = (s, none = '') => s.replace(/\{\{(\w+)\}\}/g, (m, k) => k === 'CONTACT_EMAIL' && !site[k] ? none : (site[k] ?? m));
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(delete-account\.html)/g, '<a href="$1">$1</a>');

// 아주 작은 마크다운 → HTML (제목, 표, 목록, 문단, 가로줄만)
function md(text) {
  const lines = text.split('\n'), html = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^#{1,3} /.test(l)) { const n = l.match(/^#+/)[0].length; html.push(`<h${n}>${inline(l.slice(n + 1))}</h${n}>`); }
    else if (l.startsWith('|')) {
      const rows = []; while (i < lines.length && lines[i].startsWith('|')) rows.push(lines[i++]); i--;
      const cells = r => r.split('|').slice(1, -1).map(c => inline(c.trim()));
      html.push('<table><tr>' + cells(rows[0]).map(c => `<th>${c}</th>`).join('') + '</tr>' +
        rows.slice(2).map(r => '<tr>' + cells(r).map(c => `<td>${c}</td>`).join('') + '</tr>').join('') + '</table>');
    } else if (l.startsWith('- ')) {
      const items = []; while (i < lines.length && lines[i].startsWith('- ')) items.push(lines[i++].slice(2)); i--;
      html.push('<ul>' + items.map(t => `<li>${inline(t)}</li>`).join('') + '</ul>');
    } else if (l.trim() === '---') html.push('<hr>');
    else if (l.trim()) html.push(`<p>${inline(l)}</p>`);
  }
  return html.join('\n');
}
const privacy = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Flowcraft 개인정보 처리방침 / Privacy Policy</title>
<style>body{margin:0;font-family:system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:#0f2233;color:#e8f1f7}
main{max-width:760px;margin:0 auto;padding:28px 18px 60px;line-height:1.65}h1{font-size:24px}h2{margin-top:36px}h3{margin-top:24px;font-size:17px}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{border:1px solid #3c6380;padding:6px 8px;text-align:left;vertical-align:top}th{background:#173247}
a{color:#7cc7f5}hr{border:0;border-top:1px solid #3c6380;margin:36px 0}</style></head>
<body><main>
${md(fill(fs.readFileSync(path.join(root, 'docs/privacy.md'), 'utf8'), '(준비 중 / coming soon)'))}
</main></body></html>
`;
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
// 검사용으로 주소를 바꿨으면 게임에도 같은 주소를 넣음
const gameOut = arg('--url') ? game.replace(/SUPABASE_URL:\s*'[^']*'/, `SUPABASE_URL: '${site.SUPABASE_URL}'`).replace(/SUPABASE_KEY:\s*'[^']*'/, `SUPABASE_KEY: '${site.SUPABASE_KEY}'`) : game;
fs.writeFileSync(path.join(out, 'index.html'), gameOut);
fs.writeFileSync(path.join(out, 'privacy.html'), privacy);
fs.writeFileSync(path.join(out, 'delete-account.html'), fill(fs.readFileSync(path.join(root, 'web/delete-account.html'), 'utf8')));
fs.writeFileSync(path.join(out, '.nojekyll'), '');
for (const f of fs.readdirSync(out)) console.log('만듦: _site/' + f, (fs.statSync(path.join(out, f)).size / 1024).toFixed(1) + ' KB');
