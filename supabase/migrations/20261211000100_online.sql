-- =====================================================================
-- Flowcraft 온라인 기능 (로그인·기록 동기화·친구·순위배틀)
-- 원칙
--  1. 모든 표에 RLS(행 수준 보안)를 켠다. 게임(브라우저)이 직접 쓸 수 있는 표는 없다.
--  2. 게임은 '자기 행 읽기'와 아래 함수(RPC) 호출만 할 수 있다. 함수가 규칙을 검사한 뒤 쓴다.
--  3. 점수(daily_scores / daily_totals / weekly_totals)는 서버 코드(Edge Function, 비밀 키)만 쓴다.
--  4. 친구가 아닌 사람의 상세 기록(문제별 기록·물 흘리기·시간·본편 기록·마지막 접속)은 읽을 수 없다.
--     전체 순위에는 닉네임·그림·이번 주 별 합만 나온다.
--  5. 계정을 지우면 auth.users 의 행이 지워지고, 아래 모든 표의 행이 함께 지워진다(on delete cascade).
-- 시간: 순위의 '오늘'과 '이번 주'는 한국 시간(Asia/Seoul). 주 = 월요일 0시 ~ 일요일 24시.
-- =====================================================================

create extension if not exists pg_cron;

-- ---------- 설정 (게임 CONFIG.ONLINE 과 같은 값. tests/online-tests.js 가 같은지 검사) ----------
create table public.app_config (
  key text primary key,
  value jsonb not null
);
insert into public.app_config (key, value) values
  ('league_coins', '[10, 6, 3]'),        -- 주간 친구 리그 1·2·3위 코인
  ('league_min_players', '3'),           -- 배지·코인을 주는 최소 참가자 수
  ('max_friends', '50'),
  ('request_days', '7'),                 -- 보낸 친구 요청이 자동 취소되는 날 수
  ('rename_days', '30'),                 -- 닉네임 바꾸기 간격
  ('report_hide', '3'),                  -- 신고 몇 번이면 이름 숨김
  ('submit_per_min', '20'),              -- 1분에 받는 점수 제출 최대 수
  ('min_time_ms', '3000'),               -- 이보다 빨리 푼 제출은 거절
  ('keep_days', '60');                   -- 날짜별 순위 상세 보관 일수

-- ---------- 금칙어 (욕설, 운영자 사칭). 소문자·공백 없이 비교 ----------
create table public.banned_words (word text primary key);

-- ---------- 프로필 ----------
create table public.profiles (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  nickname    text not null,
  tag         smallint not null check (tag between 0 and 9999),   -- 닉네임#0000
  avatar      text not null default 'cap_cyl' check (avatar ~ '^(cap|th)_[a-z0-9_]{1,24}$'),
  friend_code text not null unique check (friend_code ~ '^[2-9A-HJKMNP-Z]{6}$'), -- 0 O 1 I L 없음
  hidden      boolean not null default false,  -- 신고로 이름 숨김 → 다음 로그인 때 새 닉네임
  renamed_at  timestamptz,                      -- 마지막으로 닉네임을 바꾼 때 (처음 정할 때는 비움)
  created_at  timestamptz not null default now(),
  last_seen   timestamptz not null default now(),
  unique (nickname, tag)
);

-- ---------- 클라우드 기록 (게임 저장 데이터 통째로 + 요약) ----------
create table public.saves (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  data       jsonb not null,
  summary    jsonb not null default '{}'::jsonb,   -- { stars, zones, ach, cleared, coins, deco } 본편 비교·합치기 화면용
  rev        integer not null default 1,           -- 올릴 때마다 1씩: 두 기기가 동시에 올리면 늦은 쪽이 다시 받아 합침
  updated_at timestamptz not null default now(),
  check (octet_length(data::text) < 400000)
);

-- ---------- 친구 ----------
create table public.friendships (           -- 한 쌍에 한 행 (a < b)
  a uuid not null references auth.users(id) on delete cascade,
  b uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index friendships_b on public.friendships (b);

create table public.friend_requests (
  from_id uuid not null references auth.users(id) on delete cascade,
  to_id   uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index friend_requests_to on public.friend_requests (to_id);

create table public.blocks (
  blocker uuid not null references auth.users(id) on delete cascade,
  blocked uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked)
);
create index blocks_blocked on public.blocks (blocked);

-- ---------- 오늘의 퍼즐 점수 (서버 코드만 씀) ----------
create table public.daily_scores (          -- 검증된 첫 성공만. 60일 지나면 지움
  user_id uuid not null references auth.users(id) on delete cascade,
  date    date not null,
  idx     smallint not null check (idx between 0 and 2),
  flows   integer not null check (flows between 1 and 9999),
  time_ms integer not null check (time_ms >= 0),
  hint    boolean not null default false,
  stars   smallint not null check (stars between 1 and 3),
  placement jsonb not null,
  created_at timestamptz not null default now(),
  primary key (user_id, date, idx)
);

create table public.daily_totals (          -- 날짜별 순위용 미리 계산한 합 (제출할 때 갱신)
  user_id uuid not null references auth.users(id) on delete cascade,
  date    date not null,
  solved  smallint not null default 0,
  stars   smallint not null default 0,
  flows   integer not null default 0,
  time_ms bigint not null default 0,
  hint    boolean not null default false,
  primary key (user_id, date)
);
create index daily_totals_date on public.daily_totals (date);

create table public.weekly_totals (         -- 주간 순위용 미리 계산한 합 (제출할 때 갱신)
  user_id    uuid not null references auth.users(id) on delete cascade,
  week_start date not null,                 -- 그 주 월요일
  stars   integer not null default 0,
  solved  integer not null default 0,
  flows   integer not null default 0,
  time_ms bigint not null default 0,
  primary key (user_id, week_start)
);
create index weekly_totals_rank on public.weekly_totals (week_start, stars desc, flows, time_ms);

create table public.submit_log (            -- 1분 제출 수 세기 (하루 지나면 지움)
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now(),
  ok boolean not null default false,
  reason text
);
create index submit_log_user on public.submit_log (user_id, at);

-- ---------- 주간 친구 리그 결과 · 서버가 주는 코인 ----------
create table public.weekly_results (
  user_id    uuid not null references auth.users(id) on delete cascade,
  week_start date not null,
  rank         integer not null,
  participants integer not null,
  stars        integer not null,
  coins        integer not null default 0,
  seen         boolean not null default false,  -- 결과 창을 봤는지
  primary key (user_id, week_start)
);
create table public.closed_weeks (week_start date primary key, closed_at timestamptz not null default now());

create table public.coin_grants (           -- 게임 기록의 코인 거래로 들어감 (id 로 중복 방지)
  user_id uuid not null references auth.users(id) on delete cascade,
  id      text not null,                    -- 예: lg:2026-12-07
  amount  integer not null,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- ---------- 닉네임 신고 ----------
create table public.reports (
  reporter uuid not null references auth.users(id) on delete cascade,
  target   uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (reporter, target),
  check (reporter <> target)
);
create index reports_target on public.reports (target, created_at);

-- =====================================================================
-- RLS: 모두 켜고, 자기 행 읽기만 허용. 쓰기 정책은 하나도 없음 (= 게임은 직접 못 씀)
-- =====================================================================
alter table public.app_config      enable row level security;
alter table public.banned_words    enable row level security;
alter table public.profiles        enable row level security;
alter table public.saves           enable row level security;
alter table public.friendships     enable row level security;
alter table public.friend_requests enable row level security;
alter table public.blocks          enable row level security;
alter table public.daily_scores    enable row level security;
alter table public.daily_totals    enable row level security;
alter table public.weekly_totals   enable row level security;
alter table public.submit_log      enable row level security;
alter table public.weekly_results  enable row level security;
alter table public.closed_weeks    enable row level security;
alter table public.coin_grants     enable row level security;
alter table public.reports         enable row level security;

create policy own_read on public.profiles        for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.saves           for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.friendships     for select to authenticated using ((select auth.uid()) in (a, b));
create policy own_read on public.friend_requests for select to authenticated using ((select auth.uid()) in (from_id, to_id));
create policy own_read on public.blocks          for select to authenticated using (blocker = (select auth.uid()));
create policy own_read on public.daily_scores    for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.daily_totals    for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.weekly_totals   for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.weekly_results  for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.coin_grants     for select to authenticated using (user_id = (select auth.uid()));
-- app_config, banned_words, submit_log, closed_weeks, reports: 게임에서 읽기·쓰기 모두 불가

revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.saves, public.friendships, public.friend_requests, public.blocks,
  public.daily_scores, public.daily_totals, public.weekly_totals, public.weekly_results, public.coin_grants to authenticated;

-- =====================================================================
-- 도우미
-- =====================================================================
create or replace function public.cfg(k text) returns jsonb language sql stable set search_path = '' as $$
  select value from public.app_config where key = k
$$;
create or replace function public.kst_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Seoul')::date
$$;
create or replace function public.week_of(d date) returns date language sql immutable set search_path = '' as $$
  select d - ((extract(isodow from d)::int) - 1)
$$;
create or replace function public.me() returns uuid language sql stable set search_path = '' as $$
  select auth.uid()
$$;
create or replace function public.are_friends(x uuid, y uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.friendships where a = least(x, y) and b = greatest(x, y))
$$;
create or replace function public.is_blocked(x uuid, y uuid) returns boolean language sql stable set search_path = '' as $$
  select exists (select 1 from public.blocks where (blocker = x and blocked = y) or (blocker = y and blocked = x))
$$;
create or replace function public.friend_count(x uuid) returns integer language sql stable set search_path = '' as $$
  select count(*)::int from public.friendships where a = x or b = x
$$;
-- 표시용 닉네임 (숨김이면 '이름 숨김')
create or replace function public.display_name(p public.profiles) returns text language sql stable set search_path = '' as $$
  select case when p.hidden then '이름 숨김' else p.nickname end
$$;
-- 지난주 배지 (1 금, 2 은, 3 동) — 리그가 끝난 뒤 1주일 동안 표시
create or replace function public.badge_of(x uuid) returns integer language sql stable set search_path = '' as $$
  select r.rank from public.weekly_results r
  where r.user_id = x and r.week_start = public.week_of(public.kst_today()) - 7
    and r.rank <= 3 and r.participants >= (public.cfg('league_min_players'))::int
$$;

-- 닉네임 검사: 맞으면 null, 아니면 이유
create or replace function public.nickname_problem(n text) returns text language plpgsql stable set search_path = '' as $$
declare norm text;
begin
  if n is null or char_length(n) < 2 or char_length(n) > 12 then return 'length'; end if;
  if n !~ '^[가-힣A-Za-z0-9]+$' then return 'chars'; end if;
  norm := lower(n);
  if exists (select 1 from public.banned_words w where position(w.word in norm) > 0) then return 'banned'; end if;
  return null;
end $$;

-- 비어 있는 #번호 고르기
create or replace function public.free_tag(n text, keep smallint default null) returns smallint language plpgsql volatile set search_path = '' as $$
declare t smallint; i int;
begin
  if keep is not null and not exists (select 1 from public.profiles where nickname = n and tag = keep) then return keep; end if;
  for i in 1..60 loop
    t := floor(random() * 10000)::smallint;
    if not exists (select 1 from public.profiles where nickname = n and tag = t) then return t; end if;
  end loop;
  for t in 0..9999 loop
    if not exists (select 1 from public.profiles where nickname = n and tag = t) then return t; end if;
  end loop;
  raise exception 'nickname_full';
end $$;

create or replace function public.new_friend_code() returns text language plpgsql volatile set search_path = '' as $$
declare abc text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; c text; i int;
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
    exit when not exists (select 1 from public.profiles where friend_code = c);
  end loop;
  return c;
end $$;

-- 다른 사람에게 보여 주는 짧은 프로필
create or replace function public.card(p public.profiles) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.user_id, 'name', public.display_name(p), 'tag', lpad(p.tag::text, 4, '0'), 'avatar', p.avatar, 'badge', public.badge_of(p.user_id))
$$;

-- =====================================================================
-- 1·2단계: 계정과 기록
-- =====================================================================
-- 내 프로필 (없으면 profile: null → 첫 로그인 화면)
create or replace function public.my_profile() returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.profiles; uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not_logged_in'; end if;
  select * into p from public.profiles where user_id = uid;
  if not found then return jsonb_build_object('profile', null); end if;
  update public.profiles set last_seen = now() where user_id = uid;
  return jsonb_build_object('profile', public.card(p) || jsonb_build_object(
    'friend_code', p.friend_code, 'hidden', p.hidden, 'renamed_at', p.renamed_at,
    'can_rename_at', case when p.hidden or p.renamed_at is null then null else p.renamed_at + make_interval(days => (public.cfg('rename_days'))::int) end));
end $$;

-- 첫 로그인: 만 14세 확인 + 닉네임 + 그림
create or replace function public.create_profile(p_nickname text, p_avatar text, p_age_ok boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); prob text;
begin
  if uid is null then raise exception 'not_logged_in'; end if;
  if p_age_ok is not true then return jsonb_build_object('ok', false, 'error', 'age'); end if;
  if exists (select 1 from public.profiles where user_id = uid) then return jsonb_build_object('ok', false, 'error', 'exists'); end if;
  p_nickname := btrim(p_nickname);
  prob := public.nickname_problem(p_nickname);
  if prob is not null then return jsonb_build_object('ok', false, 'error', prob); end if;
  if p_avatar is null or p_avatar !~ '^(cap|th)_[a-z0-9_]{1,24}$' then p_avatar := 'cap_cyl'; end if;
  insert into public.profiles (user_id, nickname, tag, avatar, friend_code)
  values (uid, p_nickname, public.free_tag(p_nickname), p_avatar, public.new_friend_code());
  return jsonb_build_object('ok', true) || public.my_profile();
end $$;

-- 닉네임(30일에 한 번, 숨김 상태면 바로)·그림 바꾸기. null 이면 그대로
create or replace function public.update_profile(p_nickname text, p_avatar text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles; prob text; days int := (public.cfg('rename_days'))::int;
begin
  select * into p from public.profiles where user_id = uid for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_profile'); end if;
  if p_avatar is not null then
    if p_avatar !~ '^(cap|th)_[a-z0-9_]{1,24}$' then return jsonb_build_object('ok', false, 'error', 'avatar'); end if;
    update public.profiles set avatar = p_avatar where user_id = uid;
  end if;
  if p_nickname is not null and (btrim(p_nickname) <> p.nickname or p.hidden) then
    p_nickname := btrim(p_nickname);
    if not p.hidden and p.renamed_at is not null and p.renamed_at > now() - make_interval(days => days) then
      return jsonb_build_object('ok', false, 'error', 'too_soon', 'can_rename_at', p.renamed_at + make_interval(days => days));
    end if;
    prob := public.nickname_problem(p_nickname);
    if prob is not null then return jsonb_build_object('ok', false, 'error', prob); end if;
    update public.profiles set nickname = p_nickname, tag = public.free_tag(p_nickname, case when p.hidden then null else p.tag end),
      hidden = false, renamed_at = now() where user_id = uid;
  end if;
  return jsonb_build_object('ok', true) || public.my_profile();
end $$;

-- 클라우드 기록 받기
create or replace function public.save_get() returns jsonb language sql security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('data', s.data, 'summary', s.summary, 'rev', s.rev, 'updated_at', s.updated_at)
                   from public.saves s where s.user_id = auth.uid()), jsonb_build_object('data', null, 'rev', 0))
$$;

-- 클라우드 기록 올리기: base_rev 가 지금 rev 와 같을 때만 (아니면 conflict → 게임이 다시 받아 합친 뒤 올림)
create or replace function public.save_put(p_data jsonb, p_summary jsonb, p_base_rev integer) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); cur int;
begin
  if uid is null then raise exception 'not_logged_in'; end if;
  if jsonb_typeof(p_data) <> 'object' then return jsonb_build_object('ok', false, 'error', 'bad_data'); end if;
  select rev into cur from public.saves where user_id = uid for update;
  if not found then
    if p_base_rev <> 0 then return jsonb_build_object('ok', false, 'conflict', true, 'rev', 0); end if;
    insert into public.saves (user_id, data, summary, rev) values (uid, p_data, coalesce(p_summary, '{}'), 1);
    cur := 1;
  else
    if cur <> p_base_rev then return jsonb_build_object('ok', false, 'conflict', true, 'rev', cur); end if;
    cur := cur + 1;
    update public.saves set data = p_data, summary = coalesce(p_summary, '{}'), rev = cur, updated_at = now() where user_id = uid;
  end if;
  update public.profiles set last_seen = now() where user_id = uid;
  return jsonb_build_object('ok', true, 'rev', cur);
end $$;

-- 서버가 준 코인 (주간 리그 보상). 게임이 거래 id 로 기록에 넣음
create or replace function public.my_grants() returns jsonb language sql security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'n', amount) order by created_at), '[]'::jsonb) from public.coin_grants where user_id = auth.uid()
$$;

-- =====================================================================
-- 3단계: 친구
-- =====================================================================
-- 친구 코드로 찾기. 나를 차단한 사람은 '없음'으로 보임
create or replace function public.friend_find(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles; st text;
begin
  select * into p from public.profiles where friend_code = upper(btrim(p_code));
  if not found or exists (select 1 from public.blocks where blocker = p.user_id and blocked = uid) then
    return jsonb_build_object('found', false);
  end if;
  st := case
    when p.user_id = uid then 'self'
    when exists (select 1 from public.blocks where blocker = uid and blocked = p.user_id) then 'blocked'
    when public.are_friends(uid, p.user_id) then 'friend'
    when exists (select 1 from public.friend_requests where from_id = uid and to_id = p.user_id and created_at > now() - make_interval(days => (public.cfg('request_days'))::int)) then 'sent'
    when exists (select 1 from public.friend_requests where from_id = p.user_id and to_id = uid and created_at > now() - make_interval(days => (public.cfg('request_days'))::int)) then 'received'
    else 'none' end;
  return jsonb_build_object('found', true, 'status', st, 'user', public.card(p));
end $$;

create or replace function public.friend_request(p_to uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); maxf int := (public.cfg('max_friends'))::int; days int := (public.cfg('request_days'))::int;
begin
  if uid is null then raise exception 'not_logged_in'; end if;
  if p_to = uid then return jsonb_build_object('ok', false, 'error', 'self'); end if;
  if not exists (select 1 from public.profiles where user_id = p_to) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if public.is_blocked(uid, p_to) then return jsonb_build_object('ok', false, 'error', 'not_found'); end if; -- 차단 관계는 '없음'처럼
  if public.are_friends(uid, p_to) then return jsonb_build_object('ok', false, 'error', 'already'); end if;
  if public.friend_count(uid) >= maxf then return jsonb_build_object('ok', false, 'error', 'my_full'); end if;
  if public.friend_count(p_to) >= maxf then return jsonb_build_object('ok', false, 'error', 'their_full'); end if;
  delete from public.friend_requests where created_at <= now() - make_interval(days => days) and (from_id = uid or to_id = uid);
  -- 상대가 이미 나에게 요청했으면 바로 친구
  if exists (select 1 from public.friend_requests where from_id = p_to and to_id = uid) then
    delete from public.friend_requests where (from_id = p_to and to_id = uid) or (from_id = uid and to_id = p_to);
    insert into public.friendships (a, b) values (least(uid, p_to), greatest(uid, p_to)) on conflict do nothing;
    return jsonb_build_object('ok', true, 'friends', true);
  end if;
  if (select count(*) from public.friend_requests where from_id = uid) >= maxf then return jsonb_build_object('ok', false, 'error', 'too_many_requests'); end if;
  insert into public.friend_requests (from_id, to_id) values (uid, p_to)
    on conflict (from_id, to_id) do update set created_at = now();
  return jsonb_build_object('ok', true, 'friends', false);
end $$;

create or replace function public.friend_respond(p_from uuid, p_accept boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); maxf int := (public.cfg('max_friends'))::int;
begin
  if not exists (select 1 from public.friend_requests where from_id = p_from and to_id = uid
                 and created_at > now() - make_interval(days => (public.cfg('request_days'))::int)) then
    return jsonb_build_object('ok', false, 'error', 'no_request');
  end if;
  delete from public.friend_requests where from_id = p_from and to_id = uid;
  if not p_accept then return jsonb_build_object('ok', true, 'friends', false); end if;
  if public.friend_count(uid) >= maxf then return jsonb_build_object('ok', false, 'error', 'my_full'); end if;
  if public.friend_count(p_from) >= maxf then return jsonb_build_object('ok', false, 'error', 'their_full'); end if;
  delete from public.friend_requests where from_id = uid and to_id = p_from;
  insert into public.friendships (a, b) values (least(uid, p_from), greatest(uid, p_from)) on conflict do nothing;
  return jsonb_build_object('ok', true, 'friends', true);
end $$;

create or replace function public.friend_cancel(p_to uuid) returns jsonb language sql security definer set search_path = '' as $$
  with d as (delete from public.friend_requests where from_id = auth.uid() and to_id = p_to returning 1)
  select jsonb_build_object('ok', exists (select 1 from d))
$$;

create or replace function public.friend_remove(p_other uuid) returns jsonb language sql security definer set search_path = '' as $$
  with d as (delete from public.friendships where a = least(auth.uid(), p_other) and b = greatest(auth.uid(), p_other) returning 1)
  select jsonb_build_object('ok', exists (select 1 from d))
$$;

-- 차단: 친구·요청을 모두 지우고, 서로 요청·순위 표시가 안 됨
create or replace function public.block_user(p_other uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if p_other = uid or not exists (select 1 from public.profiles where user_id = p_other) then return jsonb_build_object('ok', false); end if;
  delete from public.friendships where a = least(uid, p_other) and b = greatest(uid, p_other);
  delete from public.friend_requests where (from_id = uid and to_id = p_other) or (from_id = p_other and to_id = uid);
  insert into public.blocks (blocker, blocked) values (uid, p_other) on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.unblock_user(p_other uuid) returns jsonb language sql security definer set search_path = '' as $$
  with d as (delete from public.blocks where blocker = auth.uid() and blocked = p_other returning 1)
  select jsonb_build_object('ok', exists (select 1 from d))
$$;

-- 친구 화면 한 번에: 친구(마지막 접속, 이번 주 별), 받은 요청, 보낸 요청(7일 이내), 차단 목록
create or replace function public.friend_lists() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); days int := (public.cfg('request_days'))::int; wk date := public.week_of(public.kst_today());
begin
  if uid is null then raise exception 'not_logged_in'; end if;
  update public.profiles set last_seen = now() where user_id = uid;
  return jsonb_build_object(
    'friends', coalesce((select jsonb_agg(public.card(p) || jsonb_build_object('last_seen', p.last_seen,
                 'week_stars', coalesce((select w.stars from public.weekly_totals w where w.user_id = p.user_id and w.week_start = wk), 0))
                 order by p.last_seen desc)
               from public.friendships f join public.profiles p on p.user_id = case when f.a = uid then f.b else f.a end
               where uid in (f.a, f.b)), '[]'::jsonb),
    'received', coalesce((select jsonb_agg(public.card(p) || jsonb_build_object('at', r.created_at) order by r.created_at desc)
               from public.friend_requests r join public.profiles p on p.user_id = r.from_id
               where r.to_id = uid and r.created_at > now() - make_interval(days => days)), '[]'::jsonb),
    'sent', coalesce((select jsonb_agg(public.card(p) || jsonb_build_object('at', r.created_at, 'expires', r.created_at + make_interval(days => days)) order by r.created_at desc)
               from public.friend_requests r join public.profiles p on p.user_id = r.to_id
               where r.from_id = uid and r.created_at > now() - make_interval(days => days)), '[]'::jsonb),
    'blocked', coalesce((select jsonb_agg(public.card(p) order by b.created_at desc)
               from public.blocks b join public.profiles p on p.user_id = b.blocked where b.blocker = uid), '[]'::jsonb),
    'max', (public.cfg('max_friends'))::int);
end $$;

-- 본편 비교: 친구만 (총 별, 깬 구역, 업적 수)
create or replace function public.friend_compare(p_other uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if not public.are_friends(uid, p_other) then return jsonb_build_object('ok', false, 'error', 'not_friend'); end if;
  return jsonb_build_object('ok', true,
    'me', coalesce((select summary from public.saves where user_id = uid), '{}'::jsonb),
    'friend', coalesce((select summary from public.saves where user_id = p_other), '{}'::jsonb));
end $$;

-- =====================================================================
-- 5단계: 점수 기록 (서버 코드만: 비밀 키로 호출). 검사는 Edge Function 이 엔진으로 끝낸 뒤 부름
-- =====================================================================
create or replace function public.submit_count(p_user uuid) returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.submit_log where user_id = p_user and at > now() - interval '1 minute'
$$;
create or replace function public.log_submit(p_user uuid, p_ok boolean, p_reason text) returns void language sql security definer set search_path = '' as $$
  insert into public.submit_log (user_id, ok, reason) values (p_user, p_ok, p_reason)
$$;

create or replace function public.record_daily(p_user uuid, p_date date, p_idx integer, p_flows integer, p_time_ms integer,
  p_hint boolean, p_stars integer, p_placement jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare wk date := public.week_of(p_date); rk int; n int;
begin
  insert into public.daily_scores (user_id, date, idx, flows, time_ms, hint, stars, placement)
  values (p_user, p_date, p_idx, p_flows, p_time_ms, p_hint, p_stars, p_placement)
  on conflict do nothing;
  if not found then return jsonb_build_object('ok', false, 'error', 'duplicate'); end if;
  insert into public.daily_totals as t (user_id, date, solved, stars, flows, time_ms, hint)
  values (p_user, p_date, 1, p_stars, p_flows, p_time_ms, p_hint)
  on conflict (user_id, date) do update set solved = t.solved + 1, stars = t.stars + excluded.stars,
    flows = t.flows + excluded.flows, time_ms = t.time_ms + excluded.time_ms, hint = t.hint or excluded.hint;
  insert into public.weekly_totals as w (user_id, week_start, stars, solved, flows, time_ms)
  values (p_user, wk, p_stars, 1, p_flows, p_time_ms)
  on conflict (user_id, week_start) do update set stars = w.stars + excluded.stars, solved = w.solved + 1,
    flows = w.flows + excluded.flows, time_ms = w.time_ms + excluded.time_ms;
  select x.rank, x.total into rk, n from public.daily_rank_of(p_user, p_date) x;
  return jsonb_build_object('ok', true, 'stars', p_stars, 'friend_rank', rk, 'friend_total', n);
end $$;

-- =====================================================================
-- 4·6단계: 순위 (미리 계산한 합계 표에서 읽기만)
-- =====================================================================
-- 나 + 친구 (차단 관계 제외는 친구 관계에서 이미 빠짐)
create or replace function public.circle(x uuid) returns table (user_id uuid) language sql stable set search_path = '' as $$
  select x union select case when f.a = x then f.b else f.a end from public.friendships f where x in (f.a, f.b)
$$;

-- 그날 친구 순위에서 내 순위: 성공 수 ↓, 별 합 ↓, 물 흘리기 합 ↑, 시간 합 ↑
create or replace function public.daily_rank_of(x uuid, d date) returns table (rank integer, total integer) language sql stable set search_path = '' as $$
  with t as (
    select c.user_id, dt.solved, dt.stars, dt.flows, dt.time_ms
    from public.circle(x) c join public.daily_totals dt on dt.user_id = c.user_id and dt.date = d),
  r as (select user_id, rank() over (order by solved desc, stars desc, flows asc, time_ms asc) rk, count(*) over () n from t)
  select rk::int, n::int from r where user_id = x
$$;

create or replace function public.lb_daily(p_date date default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d date := coalesce(p_date, public.kst_today());
begin
  if uid is null then raise exception 'not_logged_in'; end if;
  return jsonb_build_object('date', d, 'rows', coalesce((
    select jsonb_agg(row order by rk, (row->>'me')::boolean desc) from (
      select rank() over (order by dt.solved desc, dt.stars desc, dt.flows asc, dt.time_ms asc) rk,
             public.card(p) || jsonb_build_object('rank', rank() over (order by dt.solved desc, dt.stars desc, dt.flows asc, dt.time_ms asc),
               'solved', dt.solved, 'stars', dt.stars, 'flows', dt.flows, 'time_ms', dt.time_ms, 'hint', dt.hint, 'me', p.user_id = uid) as row
      from public.circle(uid) c join public.daily_totals dt on dt.user_id = c.user_id and dt.date = d
      join public.profiles p on p.user_id = c.user_id) s), '[]'::jsonb));
end $$;

create or replace function public.lb_week_friends(p_week date default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); wk date := public.week_of(coalesce(p_week, public.kst_today()));
begin
  if uid is null then raise exception 'not_logged_in'; end if;
  return jsonb_build_object('week', wk, 'ends', wk + 7, 'rows', coalesce((
    select jsonb_agg(row order by rk, (row->>'me')::boolean desc) from (
      select rank() over (order by w.stars desc, w.flows asc, w.time_ms asc) rk,
             public.card(p) || jsonb_build_object('rank', rank() over (order by w.stars desc, w.flows asc, w.time_ms asc),
               'stars', w.stars, 'solved', w.solved, 'me', p.user_id = uid) as row
      from public.circle(uid) c join public.weekly_totals w on w.user_id = c.user_id and w.week_start = wk and w.stars > 0
      join public.profiles p on p.user_id = c.user_id) s), '[]'::jsonb));
end $$;

-- 전체 순위: 이번 주 별 합 상위 100 + 내 순위. 닉네임·그림·별 합만 (상세 기록 없음). 차단 관계는 서로 안 보임
create or replace function public.lb_global(p_week date default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); wk date := public.week_of(coalesce(p_week, public.kst_today())); mine public.weekly_totals; my_rank int; total int;
begin
  if uid is null then raise exception 'not_logged_in'; end if;
  select * into mine from public.weekly_totals where user_id = uid and week_start = wk;
  select count(*) into total from public.weekly_totals where week_start = wk and stars > 0;
  if found and mine.stars > 0 then
    select count(*) + 1 into my_rank from public.weekly_totals w
     where w.week_start = wk and (w.stars > mine.stars or (w.stars = mine.stars and (w.flows < mine.flows or (w.flows = mine.flows and w.time_ms < mine.time_ms))));
  end if;
  return jsonb_build_object('week', wk, 'total', total, 'my_rank', my_rank, 'my_stars', coalesce(mine.stars, 0), 'rows', coalesce((
    select jsonb_agg(public.card(p) || jsonb_build_object('rank', t.rk, 'stars', t.stars, 'me', p.user_id = uid,
                     'friend', public.are_friends(uid, p.user_id)) order by t.rk, t.user_id = uid desc)
    from (select w.user_id, w.stars, rank() over (order by w.stars desc, w.flows asc, w.time_ms asc) rk
          from public.weekly_totals w where w.week_start = wk and w.stars > 0
          order by w.stars desc, w.flows asc, w.time_ms asc limit 100) t
    join public.profiles p on p.user_id = t.user_id
    where not public.is_blocked(uid, t.user_id)), '[]'::jsonb));
end $$;

-- =====================================================================
-- 7단계: 주간 리그 마감 (월요일 0시 5분 한국 시간에 pg_cron 이 실행, 여러 번 불러도 한 번만 처리)
-- 내 리그 = 나 + 친구 중 그 주 별이 1개 이상인 사람. 순위: 별 합 ↓, 물 흘리기 ↑, 시간 ↑
-- 참가자 3명 이상이면 1~3위 배지 + 코인(coin_grants)
-- =====================================================================
create or replace function public.close_week(p_week date) returns integer language plpgsql security definer set search_path = '' as $$
declare v_coins jsonb := public.cfg('league_coins'); minp int := (public.cfg('league_min_players'))::int; n int;
begin
  if p_week + 7 > public.kst_today() then return 0; end if;           -- 아직 안 끝난 주
  insert into public.closed_weeks (week_start) values (p_week) on conflict do nothing;
  if not found then return 0; end if;                                  -- 이미 마감
  with part as (select user_id, stars, flows, time_ms from public.weekly_totals where week_start = p_week and stars > 0),
  league as (
    select o.user_id owner, m.user_id member, m.stars, m.flows, m.time_ms
    from part o join part m on m.user_id = o.user_id or public.are_friends(o.user_id, m.user_id)),
  ranked as (
    select owner, member, stars, rank() over (partition by owner order by stars desc, flows asc, time_ms asc) rk,
           count(*) over (partition by owner) cnt from league)
  insert into public.weekly_results (user_id, week_start, rank, participants, stars, coins)
  select owner, p_week, rk, cnt, stars,
         case when cnt >= minp and rk <= 3 then coalesce((v_coins->>(rk - 1)::int)::int, 0) else 0 end
  from ranked where member = owner
  on conflict do nothing;
  get diagnostics n = row_count;
  insert into public.coin_grants (user_id, id, amount)
  select r.user_id, 'lg:' || p_week::text, r.coins from public.weekly_results r where r.week_start = p_week and r.coins > 0
  on conflict do nothing;
  return n;
end $$;

-- 게임이 켜질 때: 지난주 리그 결과(아직 안 본 것). 혹시 마감이 안 됐으면 여기서 마감
create or replace function public.week_result() returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); lw date := public.week_of(public.kst_today()) - 7; r public.weekly_results;
begin
  if uid is null then raise exception 'not_logged_in'; end if;
  perform public.close_week(lw);
  select * into r from public.weekly_results where user_id = uid and week_start = lw and not seen;
  if not found then return jsonb_build_object('result', null); end if;
  return jsonb_build_object('result', jsonb_build_object('week', r.week_start, 'rank', r.rank, 'participants', r.participants,
    'stars', r.stars, 'coins', r.coins, 'badge', case when r.participants >= (public.cfg('league_min_players'))::int and r.rank <= 3 then r.rank end),
    'top', coalesce((select jsonb_agg(public.card(p) || jsonb_build_object('rank', x.rank, 'stars', x.stars, 'me', x.user_id = uid) order by x.rank)
       from (select w.user_id, w.stars, rank() over (order by w.stars desc, w.flows asc, w.time_ms asc) rank
             from public.circle(uid) c join public.weekly_totals w on w.user_id = c.user_id and w.week_start = lw and w.stars > 0) x
       join public.profiles p on p.user_id = x.user_id where x.rank <= 3 or x.user_id = uid), '[]'::jsonb));
end $$;

create or replace function public.week_result_seen(p_week date) returns void language sql security definer set search_path = '' as $$
  update public.weekly_results set seen = true where user_id = auth.uid() and week_start = p_week
$$;

-- =====================================================================
-- 9단계: 닉네임 신고 (3명이 신고하면 '이름 숨김' → 다음 로그인 때 새 닉네임)
-- =====================================================================
create or replace function public.report_user(p_target uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles; n int;
begin
  if uid is null or p_target = uid then return jsonb_build_object('ok', false); end if;
  select * into p from public.profiles where user_id = p_target for update;
  if not found then return jsonb_build_object('ok', false); end if;
  insert into public.reports (reporter, target) values (uid, p_target)
    on conflict (reporter, target) do update set created_at = now();
  select count(*) into n from public.reports where target = p_target and created_at > coalesce(p.renamed_at, p.created_at);
  if n >= (public.cfg('report_hide'))::int and not p.hidden then
    update public.profiles set hidden = true, tag = public.free_tag('이름 숨김') where user_id = p_target;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================
-- 7·9단계: 매일 정리 (한국 시간 새벽 4시)
-- =====================================================================
create or replace function public.daily_cleanup() returns jsonb language plpgsql security definer set search_path = '' as $$
declare keep int := (public.cfg('keep_days'))::int; a int; b int; c int; d int;
begin
  delete from public.daily_scores where date < public.kst_today() - keep; get diagnostics a = row_count;
  delete from public.daily_totals where date < public.kst_today() - keep; get diagnostics b = row_count;
  delete from public.friend_requests where created_at < now() - make_interval(days => (public.cfg('request_days'))::int); get diagnostics c = row_count;
  delete from public.submit_log where at < now() - interval '1 day'; get diagnostics d = row_count;
  delete from public.weekly_totals where week_start < public.kst_today() - 2 * keep;
  return jsonb_build_object('daily_scores', a, 'daily_totals', b, 'requests', c, 'submit_log', d);
end $$;

-- =====================================================================
-- 함수 권한: 기본으로 막고, 게임(authenticated)에 필요한 것만 열기. 점수 기록은 서버(service_role)만
-- =====================================================================
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.my_profile(), public.create_profile(text, text, boolean), public.update_profile(text, text),
  public.save_get(), public.save_put(jsonb, jsonb, integer), public.my_grants(),
  public.friend_find(text), public.friend_request(uuid), public.friend_respond(uuid, boolean), public.friend_cancel(uuid),
  public.friend_remove(uuid), public.block_user(uuid), public.unblock_user(uuid), public.friend_lists(), public.friend_compare(uuid),
  public.lb_daily(date), public.lb_week_friends(date), public.lb_global(date), public.week_result(), public.week_result_seen(date),
  public.report_user(uuid)
  to authenticated;
grant execute on function public.record_daily(uuid, date, integer, integer, integer, boolean, integer, jsonb),
  public.submit_count(uuid), public.log_submit(uuid, boolean, text), public.close_week(date), public.daily_cleanup(),
  public.kst_today() to service_role;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- 정기 작업 (UTC 기준 시각: 15:05 일요일 = 한국 월요일 0:05, 19:00 = 한국 새벽 4시)
select cron.schedule('flowcraft-close-week', '5 15 * * 0', $$select public.close_week(public.week_of(public.kst_today()) - 7)$$);
select cron.schedule('flowcraft-cleanup', '0 19 * * *', $$select public.daily_cleanup()$$);
