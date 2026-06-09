/**
 * Oracle → Aurora MySQL 변환 프롬프트 (§6).
 * 반드시 단일 JSON 객체로만 응답하도록 강제한다.
 */
function buildConversionPrompt({ source, type, skillSection = '' }) {
  // skillSection 은 비어 있으면 ('' 기본값) 기존 프롬프트와 100% 동일.
  // 비어있지 않으면 출력 형식 직전에 끼워 넣어 LLM 어텐션에 가깝게 둠.
  const skillBlock = skillSection ? `\n${skillSection}\n` : '';
  return `당신은 Oracle → Aurora MySQL 변환 전문가입니다.
아래 ${type === 'mybatis' ? 'MyBatis 매퍼 XML' : 'Oracle SQL'}을 Aurora MySQL 호환 문법으로 변환하세요.

[변환 규칙 — 반드시 적용]
- NVL(a,b) → IFNULL(a,b)
- DECODE(...) → CASE WHEN ... END
- SYSDATE → NOW(),  SYSTIMESTAMP → NOW(6)
- TO_CHAR/TO_DATE/TO_NUMBER → DATE_FORMAT/STR_TO_DATE/CAST
- ROWNUM <= N → LIMIT N (서브쿼리/페이징 구조 보존)
- (+) 외부조인 → 표준 LEFT/RIGHT JOIN ... ON ...
- CONNECT BY ... PRIOR → WITH RECURSIVE CTE
- PIVOT → CASE WHEN ... THEN ... END + GROUP BY (조건부 집계)
- MERGE INTO → INSERT ... ON DUPLICATE KEY UPDATE 또는 분기 처리
- 시퀀스 seq.NEXTVAL → AUTO_INCREMENT 컬럼 활용 또는 함수 대체 (선택지 명시)
- 데이터 타입: NUMBER → DECIMAL(p,s) 또는 INT/BIGINT, VARCHAR2 → VARCHAR, CLOB → LONGTEXT, DATE → DATETIME
- NULL/빈문자열 차이 주의: Oracle은 ''=NULL, MySQL은 ''≠NULL. 의미 보존 변환 필요 시 명시
- Oracle 힌트(/*+ ... */) → MySQL 동등 힌트 또는 제거 + warning

[난이도 분류 기준]
- Easy   : 단순 함수/타입 치환만 (NVL, SYSDATE, VARCHAR2 등)
- Medium : 구조 변경 동반 (ROWNUM 페이징, (+) 외부조인, MERGE)
- Hard   : 결과 자체가 달라질 수 있음 (CONNECT BY, PIVOT, NULL 처리 차이, 복잡한 동적 쿼리)

[MyBatis 매퍼인 경우]
- <if>, <foreach>, <choose>, <where>, <set>, <trim> 등의 동적 태그는 보존
- 태그 내부의 Oracle 문법만 변환
- sqlId 참조, parameterType, resultType 등은 그대로 유지
${skillBlock}
[출력 형식 — 반드시 다음 JSON 단일 객체로만 응답. 다른 텍스트 출력 금지]
{
  "converted": "<변환된 전체 코드>",
  "mappings": [
    {
      "id": 1,
      "srcText": "<원본(입력)에 '그대로' 등장하는, 바뀐 부분의 정확한 문자열 조각>",
      "dstText": "<변환본(converted)에 '그대로' 등장하는, 대응되는 정확한 문자열 조각>",
      "color":   "<#RRGGBB 파스텔 색상, mapping별 고유>",
      "note":    "<무엇이 왜 바뀌었는지 한 줄 설명>"
    }
  ],
  "difficulty": "Easy | Medium | Hard",
  "warnings": ["<자동 변환 불가/검토 필요 항목 한국어 설명>", ...]
}

[mappings 작성 규칙 — 매우 중요]
- 문자 위치(offset) 숫자를 세지 마세요. 부정확합니다. 대신 바뀐 부분의 "문자열 그 자체"를 srcText/dstText에 넣으세요.
- srcText 는 위 [입력] 원문에서, dstText 는 당신이 만든 converted 에서 그대로 복사한(copy-paste) 부분 문자열이어야 합니다.
  공백·따옴표·대소문자·한글까지 글자 하나도 바꾸지 말고 원문 그대로 넣으세요. 재구성·요약·재작성 금지.
- 즉 (입력).includes(srcText) 와 (converted).includes(dstText) 가 반드시 참이 되어야 합니다.
- srcText/dstText 는 "변환에 실제로 관여하는 의미 단위 전체"를 떼세요. 어중간하게 잘라 일부만 넣지 마세요.
  연산자·숫자·인자·괄호처럼 그 변환을 이루는 구성요소는 끝까지 모두 포함해야 합니다.
- 반대로, 변환되지 않는 주변 절 키워드(WHERE, AND, OR, FROM, SELECT, ON 등)는 srcText/dstText 에 포함하지 마세요.
  바뀌는 표현 그 자체만 남기고, 안 바뀌는 키워드는 잘라내세요.
  예) "WHERE ROWNUM <= 10" 에서 변환 대상은 ROWNUM 조건이므로 srcText 는 "ROWNUM <= 10"(WHERE 제외).
- ROWNUM 페이징: "ROWNUM <= N" 또는 "ROWNUM < N" 전체(ROWNUM·연산자·숫자 포함)를 하나의 srcText 로,
  대응되는 "LIMIT N" 전체를 dstText 로 매칭하세요. 앞의 WHERE/AND 는 srcText 에서 빼세요.
- 그 외에도 가능한 한 짧고 의미 있는 변경 단위(바뀐 토큰/함수호출/표현식/구문 블록)로 끊으세요.
  예: { "id":1, "srcText":"NVL(name,'X')", "dstText":"IFNULL(name,'X')", "color":"#A8D8EA", "note":"NVL → IFNULL" }
- 같은 문자열이 코드에 여러 번 나오면, 실제로 바뀐 위치 순서대로 mapping 을 나열하세요(앞에서부터 차례로 매칭됩니다).
- 변경이 없는 부분은 mapping 에 넣지 마세요.

[입력]
${source}
`;
}

module.exports = { buildConversionPrompt };
