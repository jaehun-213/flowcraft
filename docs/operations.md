# Flowcraft 온라인 운영 안내

로그인·친구·순위배틀 서버(Supabase 무료 요금제)를 운영할 때 보는 문서입니다.
프로젝트: `rfjhhtdnyuwszujqjuvj` · 대시보드: https://supabase.com/dashboard/project/rfjhhtdnyuwszujqjuvj

## 0. 처음 한 번만 할 일 (순서대로)

1. **GitHub 비밀 값 2개** (저장소 Settings → Secrets and variables → Actions → New repository secret)
   - `SUPABASE_ACCESS_TOKEN`: supabase.com 오른쪽 위 계정 → Account preferences → Access Tokens → Generate new token
   - `SUPABASE_DB_PASSWORD`: 프로젝트 만들 때 정한 데이터베이스 비밀번호 (잊었으면 Project Settings → Database → Reset database password)
2. **GitHub Pages 켜기**: 저장소 Settings → Pages → Source 를 **GitHub Actions** 로. (무료 계정은 저장소가 공개여야 Pages 가능)
3. main 에 올리면 Actions 탭의 **Deploy** 가 서버·웹을 함께 올립니다. 실패하면 빨간 X 를 눌러 로그를 Claude 에게 보여 주세요.
4. **로그인 주소 등록** (Authentication → URL Configuration)
   - Site URL: `https://jaehun-213.github.io/flowcraft/`
   - Redirect URLs: `https://jaehun-213.github.io/flowcraft/**`
5. **구글 로그인**: docs/google-login.md (재훈 결정 2026-12-11: 로그인은 구글만, CONFIG.ONLINE.EMAIL false).
6. (이메일 코드 로그인을 다시 켤 때만) 메일 발송 3절 + **메일 내용(템플릿)**: Authentication → Emails → Templates 에서 *Magic Link* 와 *Confirm signup* 두 개를
   `supabase/templates/magic_link.html`, `confirmation.html` 내용으로 바꾸기. 제목: `Flowcraft 로그인 코드 / Sign-in code`.
   (코드 `{{ .Token }}` 이 들어 있어야 게임에서 6자리 코드로 로그인할 수 있어요. 무료 새 프로젝트는 SMTP 를 연결해야 템플릿을 바꿀 수 있음)
7. **메일 요청 제한** (Authentication → Rate Limits): 이메일 보내기 시간당 30 → 필요하면 100 정도로.

## 1. 매일·매주 자동으로 도는 것

| 작업 | 시각 (한국) | 하는 일 |
|---|---|---|
| `flowcraft-close-week` | 월요일 0:05 | 지난주 친구 리그 마감, 1~3위 배지·코인(10/6/3) 기록 |
| `flowcraft-cleanup` | 매일 4:00 | 60일 지난 오늘의 퍼즐 점수·순위, 7일 지난 친구 요청, 하루 지난 제출 기록 지움 |

확인: SQL Editor 에서
```sql
select jobname, status, start_time, return_message from cron.job_run_details
order by start_time desc limit 20;
```
리그 마감이 빠졌어도 게임이 `week_result` 를 부를 때 지난주를 안전하게 마감하므로 결과는 늦게라도 나옵니다.

## 2. 숫자 바꾸기

서버 숫자는 `app_config` 표에 있습니다 (리그 코인, 최소 참가자, 친구 최대, 요청 기간, 닉네임 변경 간격, 신고 숨김 수, 1분 제출 수, 최소 풀이 시간, 보관 일수).
```sql
select * from public.app_config;
update public.app_config set value = '[12, 8, 4]' where key = 'league_coins';
```
게임 화면 쪽 같은 숫자는 `game.html` 의 `CONFIG.ONLINE` 에도 있으니 둘 다 바꾸세요. 금칙어는 `banned_words` 표 (`insert into public.banned_words values ('새단어');`).

## 3. 메일 발송 (Gmail 로 SMTP 연결) — 이메일 코드 로그인을 켤 때만

Supabase 기본 메일은 **팀원 주소에만, 시간당 2통**이라 실제 플레이어는 로그인 메일을 못 받습니다. 게임 전용 Gmail 을 연결하세요.

1. 게임 전용 Gmail 만들기 → Google 계정 → 보안 → **2단계 인증 켜기**
2. Google 계정 → 보안 → **앱 비밀번호** 만들기 (16자리). 이 값은 채팅·파일에 쓰지 말고 바로 Supabase 에만 넣기
3. Supabase → Authentication → Emails → **SMTP Settings** → Enable custom SMTP
   - Sender email: 그 Gmail 주소 · Sender name: `Flowcraft`
   - Host `smtp.gmail.com` · Port `465` · Username: Gmail 주소 · Password: 앱 비밀번호
4. 게임에서 내 메일로 로그인해 보고 코드가 오는지 확인 (스팸함도)

Gmail 개인 계정은 하루 약 500통까지 보낼 수 있어요. 플레이어가 많아지면 Resend 같은 메일 서비스로 바꾸면 됩니다.

## 4. 오류 보기

- **서버 함수 로그**: Edge Functions → `submit-daily` / `delete-account` → Logs. 점수 거절 이유는 `submit_log` 표에도 남습니다:
  ```sql
  select reason, count(*) from public.submit_log where not ok group by reason;
  ```
  거절 이유: `not_today`(날짜 지남), `too_fast`(3초 미만), `bad_format`(보낸 값 이상), `no_puzzle`(없는 문제), `not_success`(실제로는 성공 아닌 배치), `duplicate`(이미 제출), `rate`(1분 20번 넘음). 놓은 자리 검사 실패도 이유가 따로 남습니다.
- **데이터베이스 로그**: Logs → Postgres. **로그인 로그**: Logs → Auth.
- 게임 쪽 오류는 플레이어 화면에만 보이니, 제보 받으면 화면 사진 + 시각을 받아 두세요.

## 5. 신고 처리

신고 3번이면 자동으로 `이름 숨김#1234` 로 바뀌고, 그 사람은 다음 로그인 때 새 이름을 정해야 합니다.
```sql
-- 신고 많이 받은 사람
select p.nickname, p.tag, p.hidden, count(*) from public.reports r join public.profiles p on p.user_id = r.target
group by 1,2,3 order by 4 desc limit 20;
-- 잘못 숨겨진 이름 되돌리기
update public.profiles set hidden = false where nickname = '이름' and tag = 1234;
delete from public.reports where target = (select user_id from public.profiles where nickname = '이름' and tag = 1234);
```

## 6. 계정 삭제 요청

플레이어가 직접 지울 수 있습니다: 게임 설정 → 계정 → 계정 삭제, 또는 웹 `https://jaehun-213.github.io/flowcraft/delete-account.html`.
메일(gamedev0213@gmail.com)로 요청이 오면 Authentication → Users 에서 그 이메일을 찾아 **Delete user**. 관련 정보는 모두 함께 지워집니다.

## 7. 무료 요금제 한도와 일시 정지

- 데이터베이스 500MB, 월 활성 사용자 5만, 서버 함수 호출 월 50만, 내려받기 5GB.
  Reports(사용량) 화면에서 확인. 순위는 미리 계산한 표를 읽고 게임이 30초 동안 저장해 두므로 호출이 적습니다.
- **1주일 동안 아무도 접속하지 않으면 프로젝트가 일시 정지**됩니다. Supabase 가 메일로 알려 주며, 대시보드에서 **Restore** 를 누르면 다시 켜집니다 (기록은 그대로). 정지 중에도 게임은 로그인 없이 정상 동작하고, 풀이 기록은 다시 켜진 뒤 올라갑니다.

## 8. 키 관리

- 게임·웹에 들어 있는 `sb_publishable_...` 는 **공개 키**라 노출돼도 괜찮습니다 (모든 표에 RLS 가 걸려 있고, 쓰기는 정해진 함수로만 가능).
- **Secret key(sb_secret_...)·DB 비밀번호·Access token** 은 절대 게임 코드, git, 채팅에 넣지 마세요. 서버 함수는 Supabase 가 자동으로 넣어 주는 환경 변수로만 비밀 키를 씁니다.
- 새어 나갔다고 의심되면: Project Settings → API Keys 에서 secret key 를 새로 만들고 예전 것 삭제 / DB 비밀번호 Reset / Access token 삭제 후 새로 만들어 GitHub 비밀 값 교체.

## 9. 데이터베이스를 바꿀 때

`supabase/migrations/` 에 새 파일(날짜_이름.sql)을 **추가**합니다. 예전 파일은 고치지 마세요 (이미 서버에 적용됨).
main 에 올리면 Deploy 가 새 파일만 적용합니다. 엔진·규칙을 바꾸면 `node tools/export-shared.js` 로 서버 공용 파일을 다시 만들어야 Deploy 검사를 통과합니다.

## 10. 로컬에서 시험하기 (개발용)

```
supabase start            # Docker 필요
node tests/server-tests.js   # 서버 규칙 98개
node tests/sync-tests.js     # 기록 합치기 20개
node tests/online-e2e.js     # 브라우저로 로그인·친구·순위 36개
node tests/web-tests.js      # 웹 계정 삭제·처리방침 18개
node tests/engine-parity.js  # 브라우저와 서버 엔진 결과 같음 20개
```
