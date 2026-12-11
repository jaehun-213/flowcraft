// 서버 규칙 자동 테스트 (로컬 Supabase: supabase start 후 실행). 계정 여러 개를 만들어 실제 서버처럼 시험
// 3 친구, 4·7 순위·주간 리그, 5 점수 검증(조작 거절), 6 계정 삭제, 9 신고·정리, RLS
// 실행: node tests/server-tests.js
const L = require('./lib'), { ok, rpc, fn, http, sql } = L;
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'game.html'), 'utf8');
const core = new Function(html.slice(html.indexOf('// ==ENGINE START=='), html.indexOf('// ==RULES END==')) + html.slice(html.indexOf('// ==DAILY START=='), html.indexOf('// ==DAILY END==')) + '\nreturn { Engine, Rules, DAILY_DATA };')();
const { Rules, DAILY_DATA } = core;
const stamp = Date.now().toString(36);
const mk = async (name, nick) => { const u = await L.signIn(`${name}.${stamp}@test.local`); const r = await rpc(u, 'create_profile', { p_nickname: nick, p_avatar: 'cap_hex', p_age_ok: true }); u.profile = r.data.profile; return u; };
const sol = (date, idx) => Rules.dailyLevel(DAILY_DATA, date, idx).solution;
(async () => {
  const today = Rules.kstDate(Date.now()), yesterday = Rules.addDays(today, -1);
  console.log('[1 계정·닉네임]');
  const A = await mk('a', '물길장인'), B = await mk('b', '물길장인'), C = await mk('c', 'Carol3');
  ok(A.profile && B.profile && A.profile.name === B.profile.name && A.profile.tag !== B.profile.tag, '같은 닉네임 허용, #번호가 다름', [A.profile.tag, B.profile.tag]);
  ok(/^[2-9A-HJKMNP-Z]{6}$/.test(A.profile.friend_code), '친구 코드 6자리 (0 O 1 I L 없음)', A.profile.friend_code);
  for (const [n, e] of [['a', 'length'], ['가나다라마바사아자차카타파', 'length'], ['물길 장인', 'chars'], ['hi!', 'chars'], ['운영자물길', 'banned'], ['ADMIN1', 'banned'], ['씨발놈', 'banned']]) {
    const t = await L.signIn(`n${Math.random().toString(36).slice(2, 7)}.${stamp}@test.local`);
    const r = await rpc(t, 'create_profile', { p_nickname: n, p_avatar: 'cap_cyl', p_age_ok: true });
    ok(r.data && r.data.ok === false && r.data.error === e, `닉네임 "${n}" 거절 (${e})`, r.data);
  }
  { const t = await L.signIn(`age.${stamp}@test.local`); const r = await rpc(t, 'create_profile', { p_nickname: '나이확인', p_avatar: 'cap_cyl', p_age_ok: false }); ok(r.data.ok === false && r.data.error === 'age', '만 14세 확인 안 하면 거절'); }
  { const r = await rpc(A, 'update_profile', { p_nickname: '새이름', p_avatar: null }); ok(r.data.ok, '첫 닉네임 바꾸기 됨');
    const r2 = await rpc(A, 'update_profile', { p_nickname: '또새이름', p_avatar: null }); ok(r2.data.ok === false && r2.data.error === 'too_soon', '30일 안에 또 바꾸면 거절', r2.data);
    const r3 = await rpc(A, 'update_profile', { p_nickname: null, p_avatar: 'th_deep' }); ok(r3.data.ok && r3.data.profile.avatar === 'th_deep', '프로필 그림은 언제든');
    const r4 = await rpc(A, 'update_profile', { p_nickname: null, p_avatar: '<script>' }); ok(r4.data.ok === false, '이상한 그림 이름 거절'); }

  console.log('[RLS: 게임이 직접 읽고 쓰기]');
  { const r = await http('GET', '/rest/v1/profiles?select=*', { token: B.token }); ok(r.status === 200 && r.data.length === 1 && r.data[0].user_id === B.id, '프로필 표: 내 행만 보임', r.data.length); }
  { const r = await http('GET', '/rest/v1/saves?select=*', { token: B.token }); ok(r.status === 200 && r.data.every(x => x.user_id === B.id), '클라우드 기록: 내 것만'); }
  for (const tb of ['daily_scores', 'daily_totals', 'weekly_totals', 'weekly_results', 'coin_grants', 'profiles', 'saves', 'friendships', 'reports']) {
    const r = await http('POST', '/rest/v1/' + tb, { token: A.token, body: { user_id: A.id } });
    ok(r.status >= 400, `${tb} 표에 직접 쓰기 거절`, r.status);
  }
  { const r = await http('PATCH', '/rest/v1/profiles?user_id=eq.' + A.id, { token: A.token, body: { nickname: 'hacker', tag: 1 } }); ok(r.status >= 400, '내 프로필도 직접 고치기 거절 (함수로만)', r.status); }
  for (const t of ['app_config', 'banned_words', 'submit_log', 'reports']) { const r = await http('GET', `/rest/v1/${t}?select=*`, { token: A.token }); ok(r.status >= 400 || (Array.isArray(r.data) && !r.data.length), `${t} 읽기 막힘`, r.status); }
  { const r = await http('GET', '/rest/v1/profiles?select=*', {}); ok(r.status >= 400 || !r.data.length, '로그인 안 하면 아무것도 못 읽음', r.status); }
  { const r = await rpc(A, 'record_daily', { p_user: A.id, p_date: today, p_idx: 0, p_flows: 1, p_time_ms: 5000, p_hint: false, p_stars: 3, p_placement: [] }); ok(r.status >= 400, '점수 기록 함수를 게임이 직접 부르면 거절', r.status); }
  { const r = await rpc(A, 'close_week', { p_week: '2026-11-30' }); ok(r.status >= 400, '리그 마감 함수 직접 호출 거절', r.status); }

  console.log('[2 클라우드 기록]');
  { const r1 = await rpc(A, 'save_put', { p_data: { stages: { '1-1': { cleared: true, stars: 3 } }, ledger: { tut: 10 } }, p_summary: { stars: 3 }, p_base_rev: 0 });
    const r2 = await rpc(A, 'save_put', { p_data: { stages: {} }, p_summary: {}, p_base_rev: 0 });
    const g = await rpc(A, 'save_get');
    ok(r1.data.ok && r1.data.rev === 1, '처음 올리기 rev 1'); ok(r2.data.ok === false && r2.data.conflict, '옛 rev 로 올리면 충돌 (덮어쓰지 않음)'); ok(g.data.data.stages['1-1'].stars === 3, '받기');
    const r3 = await rpc(B, 'save_get'); ok(!r3.data.data, '다른 사람 기록은 안 보임'); }

  console.log('[3 친구: 요청·수락·거절·삭제·차단]');
  const code = u => u.profile.friend_code;
  { const f = await rpc(B, 'friend_find', { p_code: code(A) }); ok(f.data.found && f.data.status === 'none' && !('last_seen' in f.data.user), '코드로 찾기 (상세 정보 없음)', f.data); }
  { const r = await rpc(B, 'friend_request', { p_to: A.id }); ok(r.data.ok && !r.data.friends, 'B → A 요청'); }
  { const l = await rpc(A, 'friend_lists'); ok(l.data.received.length === 1 && l.data.received[0].id === B.id, 'A 받은 요청에 B'); const lb = await rpc(B, 'friend_lists'); ok(lb.data.sent.length === 1 && lb.data.sent[0].expires, 'B 보낸 요청 (자동 취소 날짜)'); }
  { const r = await rpc(A, 'friend_respond', { p_from: B.id, p_accept: true }); ok(r.data.ok && r.data.friends, 'A 수락 → 친구'); }
  { const r = await rpc(C, 'friend_request', { p_to: A.id }); const d = await rpc(A, 'friend_respond', { p_from: C.id, p_accept: false }); const l = await rpc(C, 'friend_lists'); ok(r.data.ok && d.data.ok && !l.data.friends.length && !l.data.sent.length, 'C → A 요청, A 거절 → 친구 아님'); }
  { await rpc(C, 'friend_request', { p_to: B.id }); const r = await rpc(B, 'friend_request', { p_to: C.id }); ok(r.data.friends === true, '서로 요청하면 바로 친구 (B↔C)'); }
  { const l = await rpc(B, 'friend_lists'); ok(l.data.friends.length === 2 && l.data.friends.every(f => 'last_seen' in f && 'week_stars' in f), 'B 친구 2명 (마지막 접속·이번 주 별)'); }
  { const r = await rpc(A, 'friend_compare', { p_other: B.id }); const r2 = await rpc(A, 'friend_compare', { p_other: C.id }); ok(r.data.ok && r2.data.ok === false, '본편 비교: 친구만'); }
  { sql(`update public.friend_requests set created_at = now() - interval '8 days'`); await rpc(C, 'friend_request', { p_to: A.id }); sql(`update public.friend_requests set created_at = now() - interval '8 days' where to_id = '${A.id}'`);
    const l = await rpc(A, 'friend_lists'); const lc = await rpc(C, 'friend_lists'); ok(!l.data.received.length && !lc.data.sent.length, '7일 지난 요청은 자동 취소'); }
  // 차단
  { const r = await rpc(A, 'block_user', { p_other: B.id }); const la = await rpc(A, 'friend_lists'), lb = await rpc(B, 'friend_lists');
    ok(r.data.ok && !la.data.friends.some(f => f.id === B.id) && !lb.data.friends.some(f => f.id === A.id), 'A 가 B 차단 → 친구에서 빠짐');
    const q = await rpc(B, 'friend_request', { p_to: A.id }); ok(q.data.ok === false, '차단당한 B 는 A 에게 요청 못 함', q.data);
    const q2 = await rpc(A, 'friend_request', { p_to: B.id }); ok(q2.data.ok === false, '차단한 A 도 B 에게 요청 못 함 (해제 전)', q2.data);
    const f = await rpc(B, 'friend_find', { p_code: code(A) }); ok(f.data.found === false, 'B 에게는 A 가 안 보임');
    ok(la.data.blocked.length === 1, 'A 의 차단 목록'); }
  { const r = await rpc(B, 'friend_remove', { p_other: C.id }); const l = await rpc(C, 'friend_lists'); ok(r.data.ok && !l.data.friends.length, 'B 가 C 삭제 → C 목록에서도 빠짐'); }
  { await rpc(A, 'unblock_user', { p_other: B.id }); await rpc(A, 'friend_request', { p_to: B.id }); await rpc(B, 'friend_respond', { p_from: A.id, p_accept: true });
    await rpc(C, 'friend_request', { p_to: A.id }); await rpc(A, 'friend_respond', { p_from: C.id, p_accept: true });
    await rpc(B, 'friend_request', { p_to: C.id }); await rpc(C, 'friend_respond', { p_from: B.id, p_accept: true });
    const l = await rpc(A, 'friend_lists'); ok(l.data.friends.length === 2, '차단 해제 후 다시 친구 (A·B·C 모두 친구)'); }
  { sql(`insert into public.app_config(key,value) values('max_friends','2') on conflict (key) do update set value='2'`);
    const D = await mk('d', 'Dave'); const r = await rpc(D, 'friend_request', { p_to: A.id }); ok(r.data.ok === false && r.data.error === 'their_full', '친구 최대 수 넘으면 거절', r.data);
    sql(`update public.app_config set value='50' where key='max_friends'`); }

  console.log('[5 점수 제출: 서버가 다시 계산]');
  const good = idx => ({ date: today, idx, placement: sol(today, idx), flows: 1, time_ms: 25000 + idx, hint: false });
  { const r = await fn(A, 'submit-daily', good(0)); ok(r.status === 200 && r.data.ok && r.data.stars === 3, '정답 배치 → 저장, 별 3 (서버 계산)', r.data); }
  { const r = await fn(A, 'submit-daily', Object.assign(good(0), { flows: 1 })); ok(r.data.ok === false && r.data.error === 'duplicate', '같은 문제 다시 제출 → 거절 (첫 성공만)', r.data); }
  { const r = await fn(A, 'submit-daily', Object.assign(good(1), { placement: sol(today, 1).slice(1) })); ok(r.data.error === 'not_success', '실패 배치 → 거절', r.data); }
  { const r = await fn(A, 'submit-daily', Object.assign(good(1), { placement: [{ cell: [0, 0], piece: 'pump', dir: 'up' }] })); ok(r.data.ok === false, '규칙에 없는 배치 → 거절', r.data); }
  { const r = await fn(A, 'submit-daily', Object.assign(good(1), { date: yesterday, placement: sol(yesterday, 1) })); ok(r.data.error === 'not_today', '어제 날짜 → 거절', r.data); }
  { const r = await fn(A, 'submit-daily', Object.assign(good(1), { date: Rules.addDays(today, 1), placement: sol(Rules.addDays(today, 1), 1) })); ok(r.data.error === 'not_today', '내일 날짜 → 거절', r.data); }
  { const r = await fn(A, 'submit-daily', Object.assign(good(1), { time_ms: 2999 })); ok(r.data.error === 'too_fast', '3초 미만 → 거절', r.data); }
  { const r = await fn(A, 'submit-daily', Object.assign(good(1), { stars: 3, score: 99999, flows: 0 })); ok(r.data.ok === false, '가짜 점수·0번 흘리기 → 거절', r.data); }
  { const r = await fn(A, 'submit-daily', Object.assign(good(2), { flows: 4, hint: true })); ok(r.data.ok && r.data.stars === 1, '물 4번 → 서버가 별 1로 계산 (보낸 값 무시)', r.data); }
  { const r = await fn(null, 'submit-daily', good(1)); ok(r.status === 401, '로그인 없이 → 거절'); }
  { const r = await http('POST', '/functions/v1/submit-daily', { token: A.token.slice(0, -4) + 'AAAA', body: good(1) }); ok(r.status === 401, '위조한 열쇠 → 거절', r.status); }
  { const r = await fn(B, 'submit-daily', Object.assign(good(1), { flows: 2, time_ms: 9000 })); ok(r.data.ok && r.data.friend_rank >= 1 && r.data.friend_total >= 2, 'B 제출 → 친구 중 순위가 돌아옴', r.data); }
  { const r = await fn(C, 'submit-daily', good(0)); ok(r.data.ok, 'C 제출'); }
  // 1분에 20번 넘게
  { let last; for (let i = 0; i < 22; i++) last = await fn(C, 'submit-daily', Object.assign(good(1), { time_ms: 100 })); ok(last.status === 429 && last.data.error === 'rate', '1분에 20번 넘으면 거절', last.data); }
  { const n = +sql(`select count(*) from public.daily_scores`); ok(n === 4, '저장된 점수는 검증된 4개뿐', n); }

  console.log('[4·6 순위]');
  { const r = await rpc(A, 'lb_daily'); const rows = r.data.rows;
    ok(rows.length === 3 && rows[0].solved >= rows[1].solved, '오늘 친구 순위 3명 (성공 수 순)', rows.map(x => [x.name, x.solved, x.stars]));
    ok(rows.some(x => x.me) && rows.every(x => 'flows' in x && 'time_ms' in x), '내 줄 표시, 물 흘리기·시간 (친구라서 보임)'); }
  { const r = await rpc(B, 'lb_week_friends'); ok(r.data.rows.length === 3 && r.data.rows[0].stars >= r.data.rows[2].stars, '이번 주 친구 순위 (별 합 순)'); }
  { const D = await mk('e', 'Eve'); await fn(D, 'submit-daily', good(0));
    const g = await rpc(D, 'lb_global'); const row = g.data.rows.find(x => x.id === A.id);
    ok(g.data.rows.length >= 4 && g.data.my_rank >= 1, '전체 순위 + 내 순위', g.data.my_rank);
    ok(row && !('flows' in row) && !('time_ms' in row) && row.friend === false, '친구 아닌 사람: 닉네임·별만 (상세 없음)', row);
    const ga = await rpc(A, 'lb_global'); ok(ga.data.rows.find(x => x.id === B.id).friend === true, '전체 순위에서 친구 표시');
    const dl = await rpc(D, 'lb_daily'); ok(dl.data.rows.length === 1, '친구가 아니면 오늘 순위에 안 보임');
    await rpc(A, 'block_user', { p_other: D.id }); const gb = await rpc(D, 'lb_global'); ok(!gb.data.rows.some(x => x.id === A.id), '차단하면 전체 순위에서도 서로 안 보임');
    L.ctx = { D }; }

  console.log('[7 주간 리그 마감·배지·코인]');
  { const lw = Rules.addDays(Rules.weekStart(today), -7);
    sql(`delete from public.closed_weeks where week_start='${lw}'; insert into public.weekly_totals(user_id,week_start,stars,solved,flows,time_ms) values
      ('${A.id}','${lw}',15,6,8,90000),('${B.id}','${lw}',18,7,9,80000),('${C.id}','${lw}',15,6,8,70000) on conflict (user_id,week_start) do update set stars=excluded.stars, flows=excluded.flows, time_ms=excluded.time_ms`);
    const w = await rpc(A, 'week_result'); const R = w.data.result;
    ok(R && R.rank === 3 && R.participants === 3 && R.badge === 3 && R.coins === 3, 'A: 3명 중 3위 → 동 배지, 코인 3 (같은 별이면 시간 짧은 C 가 위)', R);
    const wb = await rpc(B, 'week_result'); ok(wb.data.result.rank === 1 && wb.data.result.coins === 10, 'B: 1위, 코인 10', wb.data.result);
    const g = await rpc(B, 'my_grants'); ok(g.data.some(x => x.id === 'lg:' + lw && x.n === 10), '코인은 거래 id lg:주 로 받음');
    await rpc(A, 'week_result_seen', { p_week: lw }); const again = await rpc(A, 'week_result'); ok(!again.data.result, '결과 창은 한 번만');
    const n = +sql(`select count(*) from public.weekly_results where week_start='${lw}'`); sql(`select public.close_week('${lw}')`);
    ok(+sql(`select count(*) from public.weekly_results where week_start='${lw}'`) === n && +sql(`select count(*) from public.coin_grants where id='lg:${lw}'`) === 3, '마감을 두 번 해도 한 번만 처리');
    const lf = await rpc(C, 'friend_lists'); ok(lf.data.friends.find(f => f.id === B.id).badge === 1, '친구 목록에 지난주 배지 표시');
    const lw2 = Rules.addDays(lw, -7);
    sql(`insert into public.weekly_totals(user_id,week_start,stars) values ('${A.id}','${lw2}',9),('${B.id}','${lw2}',3)`); sql(`select public.close_week('${lw2}')`);
    ok(+sql(`select coins from public.weekly_results where week_start='${lw2}' and user_id='${A.id}'`) === 0, '참가자 2명이면 배지·코인 없음');
    const cur = await (async () => sql(`select public.close_week('${Rules.weekStart(today)}')`))(); ok(cur === '0', '안 끝난 주는 마감 안 됨'); }

  console.log('[9 신고 3번 → 이름 숨김]');
  { const X = await mk('x', '나쁜이름'), r1 = await mk('r1', 'Rep1'), r2 = await mk('r2', 'Rep2'), r3 = await mk('r3', 'Rep3');
    await rpc(r1, 'report_user', { p_target: X.id }); await rpc(r1, 'report_user', { p_target: X.id }); await rpc(r2, 'report_user', { p_target: X.id });
    let p = (await rpc(X, 'my_profile')).data.profile; ok(!p.hidden, '같은 사람이 두 번 신고해도 1번으로 셈 (2명 = 그대로)');
    await rpc(r3, 'report_user', { p_target: X.id }); p = (await rpc(X, 'my_profile')).data.profile;
    ok(p.hidden && p.name === '이름 숨김' && /^\d{4}$/.test(p.tag), '3명이 신고 → "이름 숨김#1234"', p);
    const u = await rpc(X, 'update_profile', { p_nickname: '새닉네임', p_avatar: null }); ok(u.data.ok && !u.data.profile.hidden, '숨김이면 30일 기다리지 않고 새 닉네임'); }

  console.log('[7·9 매일 정리]');
  { sql(`insert into public.daily_scores(user_id,date,idx,flows,time_ms,hint,stars,placement) values ('${A.id}', public.kst_today()-61, 0, 1, 5000, false, 3, '[]'); insert into public.daily_totals(user_id,date,solved,stars) values ('${A.id}', public.kst_today()-61,1,3)`);
    const r = JSON.parse(sql(`select public.daily_cleanup()`));
    ok(r.daily_scores >= 1 && r.daily_totals >= 1 && +sql(`select count(*) from public.daily_scores where date < public.kst_today()-60`) === 0, '60일 지난 날짜별 기록 지움', r);
    ok(+sql(`select count(*) from public.weekly_results`) > 0, '주간 결과는 남음');
    ok(sql(`select count(*) from cron.job where jobname in ('flowcraft-close-week','flowcraft-cleanup')`) === '2', '정기 작업 2개 등록 (월 0:05 마감, 매일 4시 정리)'); }

  console.log('[6 계정 삭제]');
  { const Bemail = B.email;
    const bad = await fn(B, 'delete-account', { confirm: 'yes' }); ok(bad.status === 400, '"삭제" 입력 없으면 거절');
    const r = await fn(B, 'delete-account', { confirm: '삭제' }); ok(r.data.ok, '계정 삭제');
    const left = ['profiles', 'saves', 'friendships', 'daily_scores', 'daily_totals', 'weekly_totals', 'weekly_results', 'coin_grants', 'friend_requests', 'reports', 'blocks', 'submit_log']
      .map(t => [t, +sql(`select count(*) from public.${t} where ${t === 'friendships' ? `a='${B.id}' or b='${B.id}'` : t === 'friend_requests' ? `from_id='${B.id}' or to_id='${B.id}'` : t === 'reports' ? `reporter='${B.id}' or target='${B.id}'` : t === 'blocks' ? `blocker='${B.id}' or blocked='${B.id}'` : `user_id='${B.id}'`}`)]).filter(x => x[1]);
    ok(!left.length, '그 계정의 모든 행이 지워짐', left);
    const la = await rpc(A, 'friend_lists'); ok(!la.data.friends.some(f => f.id === B.id), '친구들 목록에서도 사라짐');
    const old = await rpc(B, 'my_profile'), oldc = await rpc(B, 'create_profile', { p_nickname: '되살리기', p_avatar: 'cap_cyl', p_age_ok: true }), olds = await fn(B, 'submit-daily', good(2));
    ok(old.data && old.data.profile === null && oldc.status >= 400 && olds.status === 401, '지운 계정의 열쇠로는 아무것도 못 함 (프로필 없음, 만들기·제출 거절)', [old.data, oldc.status, olds.status]);
    const B2 = await L.signIn(Bemail); const p = await rpc(B2, 'my_profile'); const s = await rpc(B2, 'save_get');
    ok(B2.id !== B.id && p.data.profile === null && !s.data.data, '같은 메일로 다시 로그인 → 새 계정처럼 시작'); }

  const r = L.result();
  console.log(`\n서버 테스트: 통과 ${r.pass} / 실패 ${r.fail}` + (r.fail ? '\n실패: ' + r.fails.join(' | ') : ''));
  process.exit(r.fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
