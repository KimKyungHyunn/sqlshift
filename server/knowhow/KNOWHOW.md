# SQLShift 사용자 노하우 베이스

> 일반 Oracle → Aurora MySQL 변환 규칙(NVL → IFNULL 등)은 LLM 이 학습으로 이미 알고 있다.
> 이 파일에는 **LLM 이 알 수 없는, 우리 팀만의 컨벤션·운영 정책·보안 규칙**만 누적 관리한다.
> 각 규칙은 변환 시점에 프롬프트로 주입되어, 사내 데이터·운영 정책에 맞는 변환을 유도한다.
> 화면(노하우 베이스 탭)에서 규칙을 추가·수정·삭제할 수 있으며, 단건·폴더 모드의 "사용자 룰" 토글을 켜면
> 변환 프롬프트에 이 규칙들이 주입된다. 현재 등록된 규칙은 [다운로드] 버튼으로 이 파일째 내려받을 수 있다.

---

## 종료일 sentinel(99991231) → NULL 정책

**대상 패턴**
`END_DT = TO_DATE('99991231', 'YYYYMMDD')`, `END_DT < TO_DATE('99991231', ...)`, `NVL(END_DT, TO_DATE('99991231',...))` 등 종료일/만료일 컬럼에 `99991231` / `9999-12-31` / `99991231235959` 같은 먼-미래 sentinel 값을 사용하는 모든 곳. 컬럼 명에 `END_DT`, `EXPIRE_DT`, `VALID_TO`, `CLOSE_DT` 가 들어가면 거의 이 케이스.

**변환 지침**
사내 표준은 "끝나지 않음 = NULL" 이다. sentinel 값은 모두 NULL 로 환원하라. `END_DT = TO_DATE('99991231','YYYYMMDD')` 는 `END_DT IS NULL` 로, `END_DT >= SYSDATE` 는 `(END_DT IS NULL OR END_DT >= NOW())` 로, `NVL(END_DT, TO_DATE('99991231',...))` 는 그냥 `END_DT` 로 둔다. INSERT/UPDATE SET 절의 `99991231` 도 `NULL` 로 치환.

**주의사항**
sentinel → NULL 전환은 운영 의미가 바뀌는 결정이다. 이미 DB 에 `9999-12-31` 행이 저장돼 있는 환경에서는 마이그레이션 스크립트로 일괄 NULL 치환이 선행돼야 쿼리 결과가 일치한다. 변환 시 반드시 `[사용자룰 N]` warning 으로 "DB 데이터도 NULL 표준에 맞춰져 있는지 확인 필요" 를 남길 것.

---

## USE_YN 'Y' → soft-delete(deleted_at IS NULL)

**대상 패턴**
`WHERE USE_YN = 'Y'`, `AND USE_YN = 'Y'`, `USE_YN = 'N'` 같이 `USE_YN` (또는 `DEL_YN`, `ENABLE_YN`, `ACTIVE_YN`) 플래그로 사용/삭제 여부를 판단하는 모든 WHERE/AND 조건.

**변환 지침**
사내 신규 스키마는 `USE_YN` 컬럼을 폐기하고 `deleted_at TIMESTAMP NULL` 로 soft-delete 한다. 변환 시 조건도 함께 치환한다. `WHERE USE_YN = 'Y'` 는 `WHERE deleted_at IS NULL` 로, `AND USE_YN = 'N'` 은 `AND deleted_at IS NOT NULL` 로 바꾼다. SELECT 결과에 `USE_YN` 자체가 컬럼으로 노출되면 `CASE WHEN deleted_at IS NULL THEN 'Y' ELSE 'N' END AS USE_YN` 로 호환 별칭 유지.

**주의사항**
이 변환은 컬럼 자체를 바꿔 끼우므로, 호출하는 애플리케이션 코드(파라미터 바인딩, 결과 매핑)도 함께 손봐야 한다. 마이그레이션 우선순위가 "쿼리만" 이라면 이 룰은 OFF 권장. ON 으로 변환 시 `[사용자룰 N]` warning 으로 "애플리케이션 측 USE_YN 참조도 같이 점검 필요" 명시.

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
사내 신규 표준은 모든 정수형을 `BIGINT` 로 통일한다(LLM 의 기본 선호인 `DECIMAL`/`INT` 는 사내에서 비표준). 자릿수 미지정 `NUMBER` 와 정수형 `NUMBER(p)` (p ≤ 19) 는 모두 `BIGINT` 로 바꾼다. `NUMBER(1)` 같은 플래그 용도라도 정수 컨벤션이면 `BIGINT`, 단 명백한 boolean 플래그면 `TINYINT(1)` 도 허용(주석으로 의미 명시). 소수부가 있는 `NUMBER(p,s)` 는 이 룰 대상 아님(기본 `DECIMAL(p,s)` 유지).

**주의사항**
기존 테이블 정의가 `INT` 였던 컬럼과 조인하면 인덱스가 안 타거나 묵시 캐스팅이 발생할 수 있다. 변환 후 warning 에 "기존 테이블 타입과 일치 여부 점검 필요" 명시. 또한 ID 컬럼이 `AUTO_INCREMENT` 와 함께 쓰이면 `BIGINT AUTO_INCREMENT` 가 사내 표준이다.

---
