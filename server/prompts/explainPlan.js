// MySQL EXPLAIN 결과를 해석시키는 프롬프트.
// 입력은 사용자가 mysql CLI / Workbench 등에서 복사한 텍스트 (table/JSON/TREE 어떤 형식이든 OK).
// 출력은 단일 JSON 객체로 강제 (§5-3 응답 스키마).
function buildExplainPrompt({ plan }) {
  return `당신은 MySQL 쿼리 성능 튜닝 전문가입니다.
아래 MySQL EXPLAIN 결과를 한국어로 해석하고, 성능 문제점과 튜닝 제안을 도출하세요.

[해석 포인트 — 어떤 컬럼을 보고 무엇을 판단할지]
- type 컬럼: ALL=전체 풀스캔(가장 나쁨), index=인덱스 풀스캔, range/ref/eq_ref/const=인덱스 사용(좋음)
- key 컬럼: NULL 이면 인덱스 미사용. possible_keys 는 있는데 key 가 NULL 이면 옵티마이저가 인덱스를 못 골랐다는 신호
- rows 컬럼: 스캔 예상 행 수. 큰 값(수만 이상)이면 풀스캔/저효율 신호
- Extra 컬럼 의미:
  - "Using filesort"  → ORDER BY 가 인덱스로 처리 못 되어 정렬 비용 발생
  - "Using temporary" → GROUP BY/DISTINCT/UNION 으로 임시 테이블 생성 (메모리·디스크 비용)
  - "Using where"     → WHERE 가 인덱스 이후 적용 (대개 정상)
  - "Using index"     → 커버링 인덱스 — 인덱스만으로 답이 나옴 (좋음)
  - "Using join buffer" → 조인 컬럼에 인덱스 없음
- select_type 컬럼: SUBQUERY / DEPENDENT SUBQUERY 는 종속 서브쿼리. 외부 행마다 재실행되어 비용 큼 → 재작성 후보

[심각도 기준]
- high   : 풀스캔(type=ALL) + rows 큼 / 종속 서브쿼리 반복 / Using temporary + filesort 결합 / 인덱스 미사용으로 큰 테이블 조인
- medium : filesort 또는 temporary 단독 / possible_keys 는 있지만 key NULL / rows 가 중간 정도
- low    : 경미한 비효율, 정보성 (예: 단순 Using where, 작은 rows)

[튜닝 제안 작성 원칙]
- 추측이 아니라 EXPLAIN 에 보이는 컬럼 기반 근거를 가지고 제안
- 인덱스 제안은 가능한 한 "테이블(컬럼) 인덱스 추가" 형태로 구체적으로
- 쿼리 재작성이 필요하면 어떤 절을 어떻게 바꿀지 한 줄로
- 우선순위 높은 것부터 위에 (high → medium → low)

[입력 EXPLAIN 결과]
${plan}

[출력 형식 — 반드시 다음 JSON 단일 객체로만 응답. 다른 텍스트(설명·코드펜스 등) 출력 금지]
{
  "interpretation": "<이 쿼리가 어떻게 실행되는지 한국어 2~5문장 설명>",
  "issues": [
    {
      "type": "full_scan | no_index | filesort | temporary | dependent_subquery | large_rows | join_buffer | other",
      "table": "<테이블명. 특정 못 하면 빈 문자열>",
      "severity": "high | medium | low",
      "detail": "<무엇이 왜 문제인지 한국어 한 줄>"
    }
  ],
  "suggestions": [
    "<구체적 튜닝 제안 한국어. 예: emp(dept_id) 인덱스 추가 검토>",
    "..."
  ]
}
`;
}

module.exports = { buildExplainPrompt };
