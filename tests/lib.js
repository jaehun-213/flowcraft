// 온라인 테스트 도우미: 로컬 Supabase(supabase start)에 여러 계정을 만들어 실제 서버처럼 시험
const { execSync } = require('child_process');
const st = JSON.parse(execSync('supabase status -o json 2>/dev/null', { cwd: require('path').join(__dirname, '..') }).toString());
const URL = st.API_URL, KEY = st.PUBLISHABLE_KEY || st.ANON_KEY, SECRET = st.SECRET_KEY || st.SERVICE_ROLE_KEY, MAIL = st.MAILPIT_URL || 'http://127.0.0.1:54324';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function http(method, path, { token, body, apikey = KEY, headers = {} } = {}) {
  const r = await fetch(URL + path, { method, headers: Object.assign({ apikey, 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}, headers), body: body === undefined ? undefined : JSON.stringify(body) });
  const txt = await r.text(); let data = null; try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
  return { status: r.status, data };
}
// 메일함(Mailpit)에서 그 주소로 온 마지막 로그인 코드
async function mailCode(email, after) {
  for (let i = 0; i < 40; i++) {
    const r = await (await fetch(MAIL + '/api/v1/search?query=' + encodeURIComponent('to:' + email))).json();
    const m = (r.messages || []).filter(x => !after || new Date(x.Created) >= after)[0];
    if (m) { const full = await (await fetch(MAIL + '/api/v1/message/' + m.ID)).json(); const code = (full.Text || full.HTML).match(/\b(\d{6})\b/); if (code) return { code: code[1], html: full.HTML }; }
    await sleep(150);
  }
  throw new Error('메일이 오지 않음: ' + email);
}
async function signIn(email) {
  const t0 = new Date(Date.now() - 1000);
  const r = await http('POST', '/auth/v1/otp', { body: { email, create_user: true } });
  if (r.status !== 200) throw new Error('otp ' + r.status + ' ' + JSON.stringify(r.data));
  const { code } = await mailCode(email, t0);
  const v = await http('POST', '/auth/v1/verify', { body: { type: 'email', email, token: code } });
  if (!v.data || !v.data.access_token) throw new Error('verify ' + JSON.stringify(v.data));
  return { email, token: v.data.access_token, refresh: v.data.refresh_token, id: v.data.user.id };
}
const rpc = (u, name, args = {}) => http('POST', '/rest/v1/rpc/' + name, { token: u && u.token, body: args });
const fn = (u, name, body) => http('POST', '/functions/v1/' + name, { token: u && u.token, body });
const admin = (method, path, body) => http(method, path, { body, apikey: SECRET, headers: { Authorization: 'Bearer ' + (st.SERVICE_ROLE_KEY || SECRET) } });
const sql = q => execSync(`docker exec -i supabase_db_flowcraft psql -U postgres -At -v ON_ERROR_STOP=1`, { input: q }).toString().trim();
let pass = 0, fail = 0; const fails = [];
function ok(cond, name, extra) { if (cond) pass++; else { fail++; fails.push(name); } console.log((cond ? '  통과 ' : '  실패 ') + name + (extra !== undefined && !cond ? '  → ' + JSON.stringify(extra).slice(0, 300) : '')); }
const result = () => ({ pass, fail, fails });
module.exports = { URL, KEY, SECRET, MAIL, http, signIn, mailCode, rpc, fn, admin, sql, ok, result, sleep, st };
