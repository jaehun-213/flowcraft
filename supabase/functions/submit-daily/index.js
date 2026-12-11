// 5단계: 오늘의 퍼즐 점수 제출 → 서버가 엔진으로 다시 계산해 검증하고, 별을 직접 계산해 저장
// 게임이 보내는 것: { date, idx, placement: [{cell:[r,c], piece, dir}], flows, time_ms, hint }  (점수·별은 보내지 않음)
// 거절: 실패 배치·규칙 위반 배치, 날짜가 오늘(한국 시간)이 아님, 3초 미만, 이미 제출함(첫 성공만), 1분에 20번 넘게
import { CONFIG, Rules } from '../_shared/core.js';
import { DAILY_DATA } from '../_shared/daily-data.js';
import { json, getUser, rpc } from '../_shared/server.js';
import { CORS } from '../_shared/server.js';

const ON = CONFIG.ONLINE || {};
const MIN_TIME = ON.MIN_TIME_MS ?? 3000, PER_MIN = ON.SUBMIT_PER_MIN ?? 20, GRACE = (ON.SUBMIT_GRACE_SEC ?? 120) * 1000;

export async function check(body, now) {
  if (!body || typeof body !== 'object') return 'bad_format';
  const { date, idx, placement, flows, time_ms, hint } = body;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'bad_format';
  if (!Number.isInteger(idx) || !Number.isInteger(flows) || flows < 1 || flows > 9999) return 'bad_format';
  if (!Number.isInteger(time_ms) || time_ms < 0 || time_ms > 864e5) return 'bad_format';
  if (typeof hint !== 'boolean') return 'bad_format';
  // 오늘(한국 시간)만. 자정 직전에 풀고 보내는 동안 날짜가 바뀐 경우만 잠깐 봐 줌
  const today = Rules.kstDate(now), justBefore = Rules.kstDate(now - GRACE);
  if (date !== today && date !== justBefore) return 'not_today';
  if (time_ms < MIN_TIME) return 'too_fast';
  const level = Rules.dailyLevel(DAILY_DATA, date, idx);
  if (!level) return 'no_puzzle';
  const j = Rules.judge(level, placement);
  if (!j.ok) return j.reason;           // 놓는 자리 아님, 개수 초과 등
  if (!j.success) return 'not_success'; // 실패 배치
  return null;
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'method' }, 405);
  const user = await getUser(req);
  if (!user) return json({ ok: false, error: 'not_logged_in' }, 401);
  let body = null;
  try { body = await req.json(); } catch (_) { body = null; }
  try {
    if ((await rpc('submit_count', { p_user: user.id })) >= PER_MIN) {
      await rpc('log_submit', { p_user: user.id, p_ok: false, p_reason: 'rate' });
      return json({ ok: false, error: 'rate' }, 429);
    }
    const why = await check(body, Date.now());
    if (why) { await rpc('log_submit', { p_user: user.id, p_ok: false, p_reason: why }); return json({ ok: false, error: why }, 400); }
    const stars = Rules.stars(body.flows, body.hint); // 별은 서버가 계산
    const r = await rpc('record_daily', { p_user: user.id, p_date: body.date, p_idx: body.idx, p_flows: body.flows, p_time_ms: body.time_ms,
      p_hint: body.hint, p_stars: stars, p_placement: body.placement });
    await rpc('log_submit', { p_user: user.id, p_ok: !!r.ok, p_reason: r.ok ? null : r.error });
    return json(r, r.ok ? 200 : 409);
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: 'server' }, 500);
  }
});
