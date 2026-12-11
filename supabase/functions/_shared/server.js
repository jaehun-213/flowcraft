// 서버 코드 공통: 로그인 확인, 데이터베이스 함수 호출(비밀 키), CORS(다른 주소의 게임이 부를 수 있게)
// 비밀 키는 Supabase 가 서버 코드에만 넣어 주는 환경 변수에서 읽는다. 코드·git 에는 없다.
const env = name => (globalThis.Deno ? Deno.env.get(name) : undefined) || '';
export const SUPABASE_URL = env('SUPABASE_URL');
function secretKey() {
  if (env('SUPABASE_SERVICE_ROLE_KEY')) return env('SUPABASE_SERVICE_ROLE_KEY');
  try { const k = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}'); if (k.default) return k.default; } catch (_) { /* 없음 */ }
  return env('SUPABASE_INTERNAL_SECRET_KEY');
}
function publicKey() {
  if (env('SUPABASE_ANON_KEY')) return env('SUPABASE_ANON_KEY');
  try { const k = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}'); if (k.default) return k.default; } catch (_) { /* 없음 */ }
  return env('SUPABASE_INTERNAL_PUBLISHABLE_KEY');
}
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
export const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, CORS) });
// 요청한 사람이 누구인지 로그인 서버에 물어서 확인 (가짜·만료·지운 계정은 null)
export async function getUser(req) {
  const auth = req.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const r = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: { apikey: publicKey(), Authorization: auth } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && u.id ? u : null;
}
function adminHeaders() {
  const k = secretKey(), h = { apikey: k, 'Content-Type': 'application/json' };
  if (k.startsWith('eyJ')) h.Authorization = 'Bearer ' + k;
  return h;
}
// 데이터베이스 함수 부르기 (비밀 키 = 서버 권한)
export async function rpc(name, args) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/' + name, { method: 'POST', headers: adminHeaders(), body: JSON.stringify(args || {}) });
  const t = await r.text();
  if (!r.ok) throw new Error('rpc ' + name + ' ' + r.status + ' ' + t);
  return t ? JSON.parse(t) : null;
}
export async function deleteAuthUser(id) {
  const r = await fetch(SUPABASE_URL + '/auth/v1/admin/users/' + id, { method: 'DELETE', headers: adminHeaders() });
  return r.ok;
}
