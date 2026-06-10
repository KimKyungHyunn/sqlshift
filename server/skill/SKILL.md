# SQLShift 사용자 노하우 베이스

> 일반 Oracle → Aurora MySQL 변환 규칙(NVL → IFNULL 등) 외에,
> **Claude 가 기본적으로 모를 수 있는 사용자 컨벤션 · 특수 규칙**을 누적 관리합니다.
> 각 규칙은 변환 시점에 프롬프트로 주입되어, 사용자 데이터에 맞는 변환을 유도합니다.
> 화면(노하우 베이스 탭)에서 규칙을 추가·수정·삭제할 수 있으며, 단건·폴더 모드의 "사용자 룰" 토글을 켜면
> 변환 프롬프트에 이 규칙들이 주입됩니다. 현재 등록된 규칙은 [다운로드] 버튼으로 이 파일째 내려받을 수 있습니다.

---

## 문자열 결합(||) → CONCAT 시 NULL 처리 차이

**대상 패턴**
Oracle 문자열 결합 연산자 `||` 를 MySQL `CONCAT()` 으로 변환하는 모든 경우. 특히 결합 대상 컬럼에 NULL 이 들어갈 수 있는 경우.

**변환 지침**
`a || b` 를 `CONCAT(a, b)` 로 단순 변환하지 말고, NULL 가능성이 있으면 `CONCAT_WS('', a, b)` 또는 각 인자를 `IFNULL(a, '')` 로 감싸서 변환한다. Oracle은 NULL을 빈 문자열로 취급하지만 MySQL CONCAT은 인자 중 하나라도 NULL이면 전체가 NULL이 되기 때문.

**주의사항**
Oracle: `'A' || NULL` → `'A'` (NULL 무시). MySQL: `CONCAT('A', NULL)` → `NULL` (전체 NULL). 이 차이로 화면에 값이 안 보이거나 데이터가 누락된 것처럼 보일 수 있음. 결합 컬럼에 NULL이 섞이는 테이블이면 반드시 IFNULL/CONCAT_WS 처리 확인할 것.

---

## 날짜 포맷 토큰 변환 (Oracle ↔ MySQL 형식 문자열)

**대상 패턴**
TO_CHAR(date, 'YYYY-MM-DD'), TO_DATE(str, 'YYYYMMDD') 등 Oracle 날짜 포맷 마스크.

**변환 지침**
DATE_FORMAT/STR_TO_DATE로 바꿀 때 포맷 토큰을 MySQL 식으로 반드시 치환. Oracle 'YYYY'→MySQL '%Y', 'MM'→'%m', 'DD'→'%d', 'HH24'→'%H', 'MI'→'%i', 'SS'→'%s'. 토큰 안 바꾸고 그대로 두면 결과 문자열이 깨짐.

**주의사항**
Oracle 'MM'(월)과 'MI'(분)를 MySQL이 구분 못 해 혼동하기 쉬움. 특히 'HH24:MI:SS'를 잘못 바꾸면 분 자리에 월이 출력됨. 변환 후 실제 출력값 샘플 확인 필수.

---

## 빈 문자열과 NULL

**대상 패턴**
WHERE col IS NULL, col = '', NVL(col, ...) 등 빈 문자열/NULL 비교 로직.

**변환 지침**
Oracle은 ''를 NULL과 동일 취급하지만 MySQL은 ''와 NULL을 다르게 봄. 'col IS NULL' 조건을 옮길 때 빈 문자열도 잡아야 하면 (col IS NULL OR col = '')로 확장 검토.

**주의사항**
Oracle에서 빈 문자열로 INSERT된 값이 MySQL에선 ''로 저장돼 'IS NULL' 조건에 안 걸림. 마이그레이션 후 NULL 조건 쿼리가 누락 건을 놓칠 수 있음.

---

## ROWNUM → LIMIT 시 정렬 보장 차이

**대상 패턴**
WHERE ROWNUM <= N (ORDER BY 없이 상위 N건 선택).

**변환 지침**
ROWNUM <= N을 LIMIT N으로 바꾸되, 원본에 ORDER BY가 없으면 "어떤 N건이 나올지 비결정적"임을 경고. 특정 순서의 상위 N건이 필요하면 ORDER BY 추가 검토.

**주의사항**
Oracle ROWNUM은 정렬 전 행에 매겨지고 MySQL LIMIT도 ORDER BY 없으면 순서 미보장. 둘 다 비결정적이지만 실제 반환 행이 서로 달라 "같은 쿼리인데 결과가 다르다"는 혼란 발생.

---
