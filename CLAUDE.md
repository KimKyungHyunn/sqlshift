# SQLShift

Oracle SQL · MyBatis 매퍼(XML)를 Aurora MySQL 호환 문법으로 변환하고, 원본↔변환문을 좌·우 하이라이트로 비교하는 로컬 웹앱 + Claude Code 스킬.

## 스택

- Node.js ≥ 20, Express
- 프런트: 정적 (Monaco Editor, Chart.js, JSZip — 모두 `node_modules` 에서 `/vendor/*` 로 서빙, CDN 미사용)
- LLM 백엔드: `PROVIDER=code` (Claude Code CLI) 또는 `anthropic` (`ANTHROPIC_API_KEY`)

## 실행

```bash
npm install
npm start          # http://localhost:3000
npm run dev        # --watch 재시작
```

## 디렉터리

```
server/
  index.js           Express 부트스트랩
  routes/            convert, convertBatch, explain, skill
  providers/         LLM 어댑터 (code / anthropic)
  prompts/           변환·설명 프롬프트
  knowhow/KNOWHOW.md 사용자 노하우 베이스 (룰 ON 시 주입)
public/              SPA (4 모드: single / batch / explain / knowhow)
samples/             데모 입력 (.sql, .xml)
.claude/skills/sqlshift/SKILL.md   Claude Code 스킬 정의
```

## 핵심 컨벤션

- **매핑은 텍스트 기반** (`srcText`/`dstText`). 문자 오프셋 사용 금지 — 프런트가 `indexOf` 로 위치 계산.
- **하이라이트 팔레트는 고정 8색.** mapping `id` 를 8로 나눈 나머지로 선택. 임의 hex 생성 금지. (팔레트 정의: `.claude/skills/sqlshift/SKILL.md` §B-팔레트)
- **batch 모드 하드 캡 20파일.** 초과 시 거부. `*.converted.{sql,xml}` / `*-converted/` / `node_modules` / `.git` 은 탐색 제외.
- **출력 경로 충돌**: 덮어쓰지 말고 `-2`, `-3` … 숫자 suffix.
- **에러 응답은 항상 JSON** (`{ error: "..." }`).
- **응답 언어 한국어**.

## 작업 원칙

- 시연용 데모. 추측성 기능·과한 추상화 금지 — 요청된 것만 최소로.
- 변경은 외과적으로. 인접 코드 "개선" 금지.
- 비밀값(`ANTHROPIC_API_KEY` 등) 채팅/로그/페이로드 어디에도 노출 금지.

## 참고

- 스킬 트리거·동작 정의: `.claude/skills/sqlshift/SKILL.md`
- 사용자 룰 베이스: `server/knowhow/KNOWHOW.md`
- 프로젝트 배경/요건: `PROMPT.md`, `README.md`
