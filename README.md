# SQLShift

> Oracle 전용 SQL·MyBatis 매퍼를 **Aurora MySQL 호환 문법으로 일괄 변환**하고, 변경된 부분을 **구문 단위 하이라이트**로 직관적으로 보여주며, 난이도 자동 분류와 EXPLAIN 해석까지 제공하는 로컬 웹앱.

**팀**: Team SQLShift (모비젠 AI 망운용 플랫폼 개발팀)
**대회**: Mobigen Project NOVA 본선 (2025년 6월)

![demo](docs/demo.gif) <!-- TODO: 데모 GIF 자리 표시 -->

---

## 설치 및 실행

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
# .env 수정 (PROVIDER, ANTHROPIC_API_KEY 등)
npm start
```

브라우저에서 `http://localhost:3000` 접속.

---

## 두 가지 모드 (Claude Provider)

`.env`의 `PROVIDER` 값으로 전환합니다.

| 모드 | 설명 | 필요 조건 |
|------|------|-----------|
| `code` (기본값) | `claude -p` CLI를 자식 프로세스로 호출 (Max 구독 OAuth 사용) | Claude Code CLI 설치 + 로그인 |
| `api` | `@anthropic-ai/sdk`로 Anthropic API 직접 호출 | `ANTHROPIC_API_KEY` 설정 |

> ⚠️ `code` 모드는 spawn 시 `ANTHROPIC_API_KEY`를 제거하여 Max 구독으로 동작합니다.

---

## 시연 시나리오

1. 브라우저에서 `http://localhost:3000` 접속
2. 좌측 패널에 Oracle SQL/MyBatis 매퍼 붙여넣기 (또는 파일 첨부, 또는 폴더 경로 지정)
3. "변환" 클릭 → 우측 패널에 Aurora MySQL 변환 결과 표시
4. 변경된 구문이 양쪽 패널에서 동일한 색상으로 하이라이트 (예: `NVL(...)` ↔ `IFNULL(...)`)
5. 호버 시 변환 근거 툴팁 표시
6. 결과 다운로드 또는 폴더 일괄 변환 시 zip으로 저장

---

## 알려진 한계

- **Hard 케이스(CONNECT BY, PIVOT, NULL 처리 차이)는 결과가 달라질 수 있어 검토 권장**합니다.
- LLM 기반 변환이므로 100% 정확성을 보장하지 않습니다. `_review_report.md`를 반드시 확인하세요.
- 폴더 일괄 변환은 rate limit 방지를 위해 동시 호출 3건으로 제한됩니다.

---

## MVP 범위

- 단건 변환 (`/api/convert`) + 구문 단위 하이라이트
- 폴더 일괄 변환 (`/api/convert-batch`) + 검토 리포트
- 난이도 자동 분류 (Easy / Medium / Hard)
- EXPLAIN 해석 (`/api/explain`, Phase 2)

---

## 라이선스 / 팀 정보

- License: MIT
- Team SQLShift — 모비젠 AI 망운용 플랫폼 개발팀
