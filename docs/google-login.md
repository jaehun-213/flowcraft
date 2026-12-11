# 구글 로그인 켜기 (10단계)

재훈 결정(2026-12-11): 로그인은 **구글만** (`CONFIG.ONLINE.GOOGLE: true`, `EMAIL: false`). 이메일 코드 로그인 코드는 남아 있어 `EMAIL: true` + 메일 발송(운영 문서 3절)으로 다시 켤 수 있음.
아래 1·2를 해야 "Google로 계속하기" 버튼이 실제로 동작합니다. 웹 계정 삭제 페이지도 같은 구글 로그인을 씁니다.
(출처: https://supabase.com/docs/guides/auth/social-login/auth-google)

## 1. Google Cloud 에서 (약 10분)
1. https://console.cloud.google.com 에서 새 프로젝트 `Flowcraft` 만들기
2. 메뉴 → **Google Auth Platform**
   - Branding: 앱 이름 `Flowcraft`, 지원 메일(게임 전용 Gmail), 개인정보 처리방침 주소 `https://jaehun-213.github.io/flowcraft/privacy.html`
   - Audience: User type **External**, 게시 상태를 **In production** 으로 (Testing 이면 등록한 테스트 계정만 로그인됨)
   - Data Access: `openid` 추가 (email·profile 은 기본)
3. **Clients → Create client** → 종류 **Web application**
   - Authorized JavaScript origins: `https://jaehun-213.github.io`
   - Authorized redirect URIs: `https://rfjhhtdnyuwszujqjuvj.supabase.co/auth/v1/callback`
4. 만들면 나오는 **Client ID** 와 **Client secret** 을 복사 (Client secret 은 채팅·파일에 쓰지 말 것)

## 2. Supabase 에서
1. Authentication → **Sign In / Providers → Google** 켜기
2. Client ID, Client secret 붙여 넣고 저장
3. Authentication → URL Configuration 의 Redirect URLs 에 `https://jaehun-213.github.io/flowcraft/**` 가 있는지 확인 (운영 문서 0절에서 넣은 것)

## 3. 게임에서
이미 켜져 있음 (`GOOGLE: true`).
게임은 구글 로그인 후 같은 페이지로 돌아와 주소 뒤의 토큰을 읽어 로그인합니다 (이메일 링크 로그인과 같은 방식).
처음 로그인한 구글 계정도 이메일 로그인과 똑같이 14세 확인·닉네임 정하기 화면이 나옵니다.

## 4. 앱(안드로이드)으로 포장할 때 — 나중에
Capacitor 앱 안에서는 웹 주소로 돌아올 수 없으므로 **앱 주소(딥 링크, 예: `com.flowcraft.app://login`)** 가 필요합니다.
- Supabase Redirect URLs 에 그 주소 추가, `CONFIG.ONLINE.REDIRECT_URL` 을 그 주소로
- 앱이 그 주소로 열리면 주소 뒤 토큰을 게임에 넘겨 주는 짧은 코드(Capacitor App 플러그인 `appUrlOpen`) 추가
- 구글은 앱 안 웹뷰 로그인을 막으므로 시스템 브라우저(Capacitor Browser 플러그인)로 열어야 함
앱 포장을 시작할 때 이 부분을 함께 만들면 됩니다. 이메일 코드 로그인은 앱에서도 그대로 동작합니다.

## 구매 검증에 대해
명세 10단계의 "구매 검증"은 실제 돈으로 사는 20번(코인 구매) 기능이 있을 때를 위한 것인데, 이 게임에는 그 기능이 없습니다 (코인은 게임 안에서만 얻고 씀).
코인은 거래 기록(id 마다 한 번)으로 저장되고, 서버가 주는 코인(주간 리그)은 서버 표 `coin_grants` 에서만 나옵니다.
나중에 유료 구매를 넣으면 Google Play 결제 영수증을 서버 함수에서 확인하는 단계를 따로 만들어야 합니다.
