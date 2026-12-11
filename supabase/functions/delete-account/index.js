// 6단계: 계정 삭제. 로그인 계정을 지우면 데이터베이스의 그 사람 행(프로필·친구·요청·차단·점수·순위·클라우드 기록·신고)이 모두 함께 지워진다.
// 게임이 보내는 것: { confirm: '삭제' 또는 'delete' }
import { json, getUser, deleteAuthUser, CORS } from '../_shared/server.js';

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  const user = await getUser(req);
  if (!user) return json({ ok: false, error: 'not_logged_in' }, 401);
  let body = null;
  try { body = await req.json(); } catch (_) { body = null; }
  if (!body || !['삭제', 'delete'].includes(String(body.confirm || '').trim().toLowerCase())) return json({ ok: false, error: 'confirm' }, 400);
  const ok = await deleteAuthUser(user.id);
  return json({ ok }, ok ? 200 : 500);
});
