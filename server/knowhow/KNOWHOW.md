# SQLShift 사용자 노하우 베이스

> 일반 Oracle → Aurora MySQL 변환 규칙(NVL → IFNULL 등)은 LLM 이 학습으로 이미 알고 있다.
> 이 파일에는 **LLM 이 알 수 없는, 우리 팀만의 컨벤션·운영 정책·보안 규칙**만 누적 관리한다.
> 각 규칙은 변환 시점에 프롬프트로 주입되어, 사내 데이터·운영 정책에 맞는 변환을 유도한다.
> 화면(노하우 베이스 탭)에서 규칙을 추가·수정·삭제할 수 있으며, 단건·폴더 모드의 "사용자 룰" 토글을 켜면
> 변환 프롬프트에 이 규칙들이 주입된다. 현재 등록된 규칙은 [다운로드] 버튼으로 이 파일째 내려받을 수 있다.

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

## 민감정보 컬럼(PHONE, JUMIN, EMAIL) 자동 마스킹

**대상 패턴**
SELECT 절에서 `PHONE`, `MOBILE`, `HP`, `JUMIN`, `RRN`, `EMAIL`, `MAIL` 같은 개인정보 컬럼을 별도 가공 없이 그대로 노출하는 경우. 단, 마스킹 함수(`fn_mask_*`)로 이미 감싸진 경우는 제외.

**변환 지침**
사내 보안 정책상 운영 환경에서 개인정보 컬럼은 원본 그대로 SELECT 할 수 없다. 변환 시 사내 표준 마스킹 패턴으로 자동 래핑하되, 원본 컬럼명을 alias 로 반드시 유지한다. `PHONE`/`MOBILE`/`HP` 는 `CONCAT(LEFT(PHONE, 3), '-****-', RIGHT(PHONE, 4)) AS PHONE` 로, `JUMIN`/`RRN` 은 `CONCAT(LEFT(JUMIN, 6), '-*******') AS JUMIN` 로, `EMAIL`/`MAIL` 은 `CONCAT(LEFT(SUBSTRING_INDEX(EMAIL,'@',1), 2), '****@', SUBSTRING_INDEX(EMAIL,'@',-1)) AS EMAIL` 로 변환. WHERE 절·JOIN 키로 쓰이는 경우는 마스킹하지 않는다(원본 값 비교 필요).

**주의사항**
관리자 전용/배치 쿼리는 원본 값이 필요할 수 있다. 변환 후 warning 에 "관리자/배치용이면 마스킹 해제 후 별도 권한 분기 필요" 를 한 줄로 남길 것. 또한 마스킹된 컬럼 별칭이 기존 코드(`resultType=map`) 매핑 키와 일치해야 하므로 원본 컬럼명을 alias 로 반드시 유지한다.

---

## 변환 파일 상단 표준 헤더 코멘트

**대상 패턴**
변환되는 모든 SQL 파일·MyBatis 매퍼 XML 의 최상단(혹은 `<mapper>` 태그 직후).

**변환 지침**
사내 마이그레이션 추적용으로, 변환된 결과 코드 최상단에 표준 헤더 한 줄을 반드시 삽입한다. SQL 파일은 첫 줄에 `-- [MIGRATED 2026 by SQLShift] Oracle to Aurora MySQL` 을 삽입하고, MyBatis XML 은 `<mapper ...>` 시작 태그 다음 줄에 `<!-- [MIGRATED 2026 by SQLShift] Oracle to Aurora MySQL -->` 를 삽입한다. 헤더는 변환물에 반드시 추가되며, 매핑(`mappings`)에는 포함하지 않는다(원본에 대응 토막이 없으므로).

**주의사항**
원본에 이미 동일 헤더가 있으면 중복 삽입하지 말고 생략한다. 헤더 자체는 변환 결과 비교 시 visual diff 의 첫 줄로 잡혀, 룰 ON/OFF 차이를 한눈에 보여주는 표지 역할도 한다.

---

## 정수형 표준: NUMBER → BIGINT 고정

**대상 패턴**
DDL/매퍼/타입 캐스팅에서 등장하는 `NUMBER` (정수 용도), `NUMBER(10)`, `NUMBER(19)` 등 자릿수만 있고 소수부가 없는 NUMBER. ID/카운트/플래그/외래키 컬럼이 주 대상.

**변환 지침**
사내 신규 표준은 모든 정수형을 `BIGINT` 로 통일한다(LLM 의 기본 선호인 `DECIMAL`/`INT` 는 사내에서 비표준). 자릿수 미지정 `NUMBER` 와 정수형 `NUMBER(p)` (p ≤ 18) 는 모두 `BIGINT` (signed, 최대 약 9.22×10¹⁸) 로 바꾼다. `NUMBER(19)` 는 signed BIGINT 상한(9,223,372,036,854,775,807)을 넘을 수 있으므로 음수값을 쓰지 않는 게 확실하면 `BIGINT UNSIGNED` (0 ~ 약 1.84×10¹⁹) 로, 음수가 필요하면 `DECIMAL(19,0)` 으로 변환한다. `NUMBER(p)` (p ≥ 20) 도 동일하게 `DECIMAL(p,0)` 유지. `NUMBER(1)` 같은 플래그 용도라도 정수 컨벤션이면 `BIGINT`, 단 명백한 boolean 플래그면 `TINYINT(1)` 도 허용(주석으로 의미 명시). 소수부가 있는 `NUMBER(p,s)` 는 이 룰 대상 아님(기본 `DECIMAL(p,s)` 유지).

**주의사항**
기존 테이블 정의가 `INT` 였던 컬럼과 조인하면 인덱스가 안 타거나 묵시 캐스팅이 발생할 수 있다. 변환 후 warning 에 "기존 테이블 타입과 일치 여부 점검 필요" 명시. 또한 ID 컬럼이 `AUTO_INCREMENT` 와 함께 쓰이면 `BIGINT AUTO_INCREMENT` 가 사내 표준이다. `BIGINT UNSIGNED` 를 사용할 경우 음수 리터럴이나 음수 결과식(예: `col - n`) 과의 비교/연산에 주의.

---
