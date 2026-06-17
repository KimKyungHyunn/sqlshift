# SQLShift

> **Oracle SQL · MyBatis 매퍼를 Aurora MySQL 호환 문법으로 변환하는 어시스턴트.**
> 변경된 구문을 좌·우 패널에서 동일 색으로 하이라이트하고, 난이도 분류 · EXPLAIN 해석 · 사내 노하우 룰 주입까지 한 화면에서 제공하는 로컬 웹앱입니다.

<p align="center">
  <img src="docs/demo.gif" alt="SQLShift 데모" width="800" />
  <br/>
  <sub><!-- TODO: 발표용 데모 GIF 자리 (단건 변환 → 하이라이트 → 폴더 일괄 → 노하우 룰) --></sub>
</p>

**Team SQLShift** · Mobigen Project NOVA 본선

---

## 한눈에 보기

DB 마이그레이션에서 가장 비용이 큰 단계는 변환 자체가 아니라 **"무엇이 왜 바뀌었는가"를 사람이 검토하는 일**입니다. SQLShift는 변환 결과의 **신뢰성**과 **검토 효율**에 초점을 맞춰, 바뀐 구문을 시각적으로 짚어 주고 위험한 케이스를 미리 분류합니다.

- 외부 서비스로 코드를 보내지 않는 **로컬 단독 실행** (사내·폐쇄망 대응)
- 모든 프론트 자산(Monaco 포함)을 **로컬 서빙** — CDN 차단 환경에서도 동작
- Anthropic Claude 기반 변환, **두 가지 Provider 모드** 지원

---

## 핵심 기능

### 1. 단건 변환
- Oracle SQL / MyBatis(XML)를 붙여넣고 변환 → Aurora MySQL 결과를 우측 패널에 표시
- **구문 단위 동일색 하이라이트**: 바뀐 구문이 좌·우 패널에서 같은 색으로 칠해짐 (예: `NVL(...)` ↔ `IFNULL(...)`, `SYSDATE` ↔ `NOW()`)
- **호버 노트**: 하이라이트에 마우스를 올리면 "왜 이렇게 바꿨는지" 변환 근거 툴팁 표시
- **난이도 자동 분류**: Easy / Medium / Hard 뱃지로 검토 우선순위 안내

### 2. 폴더 일괄 변환 (일부 웹 기능 포함)
- `webkitdirectory`로 폴더를 통째로 업로드 (`.sql` / `.xml` 자동 필터)
- **난이도 도넛 차트** + 요약 카드(총/Easy/Medium/Hard/실패)로 분포를 한눈에
- **검토 리포트**(`_review_report.md`) 자동 생성 — 파일별 난이도·경고 정리
- **ZIP 다운로드**로 변환 결과 일괄 저장
- 결과 표의 **행 클릭 → 좌·우 비교 모달**(원본 vs 변환, Monaco 재사용)

### 3. EXPLAIN 해석
- MySQL `EXPLAIN` 결과(table / `FORMAT=JSON` / `FORMAT=TREE`)를 붙여넣으면
- **한국어 풀이** + **문제점**(severity 뱃지) + **튜닝 제안**을 구조화해 제시

### 4. 사용자 노하우 베이스
- Claude가 기본적으로 모를 수 있는 **사내 컨벤션 · 특수 규칙**을 `KNOWHOW.md` 기반으로 관리
- 규칙 **추가 / 수정 / 삭제(CRUD)** — atomic write로 안전하게 저장
- **변환 주입 토글**: "사용자 룰" ON이면 변환 프롬프트에 사내 룰을 주입, 적용된 변환엔 `[사용자룰 N]` 마커 표시
- **다운로드**: 현재 `KNOWHOW.md`를 그대로 내려받기 (업로드는 보안상 미제공 · 읽기 전용 반출)

### 5. 변환 파이프라인 시각화
- 변환 시 내부 처리 단계를 띠로 표시: **입력 → 서버 → 프롬프트 빌드 → Claude AI → 파싱 → 결과**
- 단계별 순차 점등으로 "지금 어디를 처리 중인지"를 발표 화면에서 직관적으로 전달
- "사용자 룰" 토글이 켜져 있으면 **프롬프트 빌드** 단계에 `+사용자 룰` 뱃지가 표시되어 룰 주입 지점을 시각화

---

## 기술 스택

| 영역 | 사용 기술 |
|------|-----------|
| 백엔드 | Node.js (≥20) · Express |
| 프론트엔드 | Vanilla JS · Monaco Editor (로컬 서빙) |
| 시각화 | Chart.js (도넛 차트, 로컬 서빙) · JSZip (ZIP, 로컬 서빙) |
| AI | Anthropic Claude — 하이브리드 Provider (`claude -p` CLI / `@anthropic-ai/sdk`) |

> 외부 CDN 의존성 0. Monaco · Chart.js · JSZip 모두 `node_modules`에서 `/vendor/*`로 서빙되므로, `npm install` 후 오프라인·CDN 차단 환경에서도 정상 동작합니다.

---

## 사전 준비 (Prerequisites)

처음 설치한다면 아래를 먼저 확인하세요.

**1. Node.js 20 이상**
```bash
node -v   # v20.x 이상이어야 함
```

**2. Claude 연결 — 두 방법 중 하나 (필수)**

변환·해석은 Anthropic Claude 호출에 의존합니다. `.env`의 `PROVIDER` 값에 따라 준비물이 다릅니다.

- **`PROVIDER=code` (기본값) — Claude Code CLI + Max/Pro 구독**
  ```bash
  npm install -g @anthropic-ai/claude-code   # Claude Code CLI 설치
  claude                                     # 실행 후 프롬프트에서:
  # > /login                                 # 브라우저 로그인 (Claude Max/Pro 구독 계정)
  ```
  CLI가 설치되어 있고 로그인된 상태여야 `claude -p` 서브프로세스 호출이 동작합니다. **Max 또는 Pro 구독이 필요**합니다.

- **`PROVIDER=api` — 구독 없이 Anthropic API 키로**
  구독이 없거나 CLI를 쓰지 않으려면 이 모드를 쓰세요. `.env`에 `PROVIDER=api`와 `ANTHROPIC_API_KEY=sk-ant-...`를 설정하면 됩니다. (회사 지원 API 키 등)

---

## 설치 및 실행

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
# .env 를 환경에 맞게 수정 (아래 'Provider 모드' 참고)
npm start
```

브라우저에서 **`http://localhost:3000`** 접속.

`package.json` 스크립트:

| 명령 | 설명 |
|------|------|
| `npm start` | 서버 기동 (`node server/index.js`) |
| `npm run dev` | 코드 변경 시 자동 재시작 (`node --watch`) |
| `npm run test:provider` | Claude 연결 점검 ("1+1은?" 응답 출력) |

---

## Provider 모드

변환 호출 방식은 `.env`의 `PROVIDER` 값으로 전환합니다.

| 모드 | 동작 | 필요 조건 |
|------|------|-----------|
| `code` *(기본값)* | `claude -p` CLI를 자식 프로세스로 호출 (Claude Max 구독 OAuth 사용) | Claude Code CLI 설치 + 로그인 |
| `api` | `@anthropic-ai/sdk`로 Anthropic API 직접 호출 | `ANTHROPIC_API_KEY` 설정 |

`.env` 예시:

```bash
# code = Claude Code subprocess (Max 구독) / api = Anthropic API (회사 지원 키)
PROVIDER=code

# api 모드일 때만 사용
ANTHROPIC_API_KEY=

# 모델 (옵션)
CLAUDE_MODEL=claude-opus-4-7

# 서버 포트
PORT=3000
```

> ⚠️ `code` 모드는 subprocess spawn 시 `ANTHROPIC_API_KEY`를 **명시적으로 제거**합니다. 키가 환경에 남아 있으면 Max 구독 대신 API 키로 청구되기 때문입니다.

연결 점검:

```bash
PROVIDER=code npm run test:provider   # "1+1은?" 응답이 출력되면 정상
```

---

## 사용자 노하우 베이스 사용법

일반 변환 규칙(`NVL → IFNULL` 등) 외에, **우리 팀만 아는 컨벤션**을 누적해 변환 품질을 높입니다.

1. 상단 **노하우 베이스** 탭 진입
2. **+ 규칙 추가** → 규칙명 / 대상 패턴 / 변환 지침 / 주의사항 입력 후 저장
3. 단건·폴더 모드 툴바의 **"사용자 룰" 토글을 ON** → 변환 시 위 규칙이 프롬프트에 주입됨
4. 적용된 변환은 결과의 경고/노트에 `[사용자룰 N]` 마커로 표시
5. **다운로드** 버튼으로 현재 `KNOWHOW.md`를 파일로 반출 가능

**규칙 예시**

| 항목 | 내용 |
|------|------|
| 규칙명 | `NUMBER(1) 은 BOOLEAN 컬럼 컨벤션` |
| 대상 패턴 | `NUMBER(1)` 타입 컬럼 (Y/N, 1/0 플래그 용도) |
| 변환 지침 | `TINYINT(1)` 로 변환하고, 0/1 의미를 주석으로 부착 |
| 주의사항 | 기존 데이터에 `Y`/`N` 문자열이 섞여 있는지 검토 필요 |

규칙은 `server/knowhow/KNOWHOW.md`에 사람이 읽을 수 있는 마크다운으로 저장되며, 변환 시점에 자동 로드됩니다.

---

## 여러 터미널 동시 시연 (멀티 세션)

한 대의 노트북에서 여러 터미널이 각자 `/sqlshift` 를 호출하고, 각 결과를 **별개의 브라우저 창**에 띄우고 싶을 때 사용합니다. 서버는 `sessionId` 슬롯별로 마지막 결과를 분리 보관하고, 브라우저는 `?session=<id>` URL 로 해당 슬롯만 폴링합니다. 미지정 시 `default` 슬롯(기존 단일 세션 동작).

**터미널 (Claude Code 띄울 때 env 주입)**

```bash
# ✅ 권장 — 한 줄 prefix. 이 형태는 환경 무관하게 자식 프로세스로 확실히 전달됨.
SQLSHIFT_SESSION=demo1 claude

# ⚠ 주의 — 아래는 일부 wrapper/alias(예: cld) 환경에서 env 가 자식까지 못 가는 경우가 있음.
export SQLSHIFT_SESSION=demo1
claude
```

스킬은 `SQLSHIFT_SESSION` 이 보이면 푸시 페이로드의 `sessionId` 에 자동으로 그 값을 채웁니다. 보이지 않으면 `default` 슬롯으로 갑니다.

**브라우저**

```
http://localhost:3000/?session=demo1   # 터미널 1 결과만 표시
http://localhost:3000/?session=demo2   # 터미널 2 결과만 표시
http://localhost:3000/                  # default 슬롯 (env 미설정 호출과 페어)
```

상단 헤더에 `session: demo1` 뱃지로 현재 폴링 슬롯이 표시됩니다.

**제약**

- 형식: 영숫자 + `._-`, 최대 64자. 위반 시 서버가 400 으로 거부.
- env 가 안 먹는 환경 (`printenv SQLSHIFT_SESSION` 이 빈 값) 이면 한 줄 prefix 형태로 다시 띄우거나, 페이로드에 `sessionId` 를 직접 지정하도록 스킬에 지시하면 됩니다.

---

## API 엔드포인트

| 메서드 | 경로 | 설명 |
|--------|------|------|
| `POST` | `/api/convert` | 단건 변환 (`source`, `type`, `applySkill`) |
| `POST` | `/api/convert-batch-upload` | 폴더 일괄 변환 (업로드 방식, 동시 3건) |
| `POST` | `/api/explain` | EXPLAIN 결과 해석 |
| `GET` | `/api/skill` | 노하우 룰 목록 |
| `POST` / `PUT` / `DELETE` | `/api/skill[/:index]` | 룰 추가 / 수정 / 삭제 |
| `GET` | `/api/skill/download` | 현재 `KNOWHOW.md` 다운로드 |
| `GET` | `/api/health` | 헬스체크 (현재 Provider 표시) |

---

## 알려진 한계

- **Hard 케이스 검토 권장**: `CONNECT BY`(계층 쿼리), `PIVOT`, NULL 처리 차이 등은 의미가 달라질 수 있어 사람이 반드시 확인해야 합니다. 폴더 모드는 이런 케이스를 Hard로 분류하고 `_review_report.md`에 정리합니다.
- **LLM 변환은 결과 검증 필요**: 100% 정확성을 보장하지 않습니다. 운영 반영 전 실행·결과 비교 검증을 권장합니다.
- **Anthropic 연결 필수**: 변환·해석은 Claude 호출에 의존합니다. `code` 모드는 Claude Code CLI 로그인이, `api` 모드는 유효한 `ANTHROPIC_API_KEY`가 있어야 동작합니다.
- **동시 호출 제한**: 폴더 일괄 변환은 rate limit 방지를 위해 동시 3건으로 직렬화됩니다.
- **노하우 베이스는 다운로드 전용**: 보안상 업로드(임의 `KNOWHOW.md` 주입)는 제공하지 않습니다.

---

## 트러블슈팅

| 증상 | 원인 / 해결 |
|------|-------------|
| 변환 시 `claude -p` **401 Unauthorized** | CLI 로그인이 만료/해제된 상태. 터미널에서 대화형 `claude` 실행 후 `/login` 으로 재로그인하세요. (`PROVIDER=code` 모드) |
| 변환이 계속 실패 / 응답 없음 | `npm run test:provider` 로 Claude 연결부터 점검. `code` 모드는 CLI 로그인, `api` 모드는 `ANTHROPIC_API_KEY` 확인. |
| `code` 모드인데 구독이 아니라 API로 청구됨 | 환경에 `ANTHROPIC_API_KEY` 가 남아 있으면 안 됨. `code` 모드는 spawn 시 키를 제거하지만, 셸 전역 export 등은 `.env` 분리 권장. |
| 에디터(Monaco)가 안 뜸 | `npm install` 로 `monaco-editor` 가 받아졌는지 확인. 로컬 `/vendor/monaco` 서빙이라 CDN 차단과 무관. |
| 포트 충돌 (`EADDRINUSE`) | 다른 프로세스가 3000 점유. `.env` 의 `PORT` 변경 또는 점유 프로세스 종료. |

---

## 팀 정보

- **Team SQLShift** — Mobigen Project NOVA 본선
- License: MIT
