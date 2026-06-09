# SQLShift 사용자 노하우 베이스

> 일반 Oracle → Aurora MySQL 변환 규칙(NVL → IFNULL 등) 외에,
> **Claude 가 기본적으로 모를 수 있는 사용자 컨벤션 · 특수 규칙**을 누적 관리합니다.
> 각 규칙은 변환 시점에 프롬프트로 주입되어, 사용자 데이터에 맞는 변환을 유도합니다.
> (현재 1단계: 읽기 전용 표시. 편집은 2단계, 변환 프롬프트 주입은 3단계에서.)

---

## NUMBER(1) 은 BOOLEAN 컬럼 컨벤션

**대상 패턴**
`NUMBER(1)` 컬럼 정의. 특히 컬럼명이 `IS_`, `USE_`, `YN_`, `FLAG_` 접두사이거나
`_YN`, `_FLAG` 접미사인 경우 100% BOOLEAN 으로 간주.

**변환 지침**
`TINYINT(1) NOT NULL DEFAULT 0` 으로 변환하고, 컬럼 주석에
`COMMENT 'BOOLEAN (legacy NUMBER(1))'` 추가.
가능하면 `CHECK (column IN (0, 1))` 제약도 함께 생성.

**주의사항**
일부 레거시 테이블에는 1/0 외 값(2, 9, NULL)이 들어 있을 수 있음.
마이그레이션 전 반드시 `SELECT DISTINCT col, COUNT(*) FROM t GROUP BY col`
로 값 분포 사전 검사할 것. 2 이상 값이 있으면 비즈니스 의미를 데이터팀과 확인.

---

## TB_LEGACY_ 접두사 테이블

**대상 패턴**
테이블명이 `TB_LEGACY_` 로 시작하는 모든 객체 (예: `TB_LEGACY_CUST_OLD`).

**변환 지침**
자동 변환 결과를 그대로 운영 적용 금지. 변환 결과에 `-- ⚠ REVIEW: legacy table`
주석을 상단에 삽입하고, 변환 후 DDL 을 데이터 모델링팀에 검토 요청.

**주의사항**
이 접두사가 붙은 테이블은 2018년 이전 데이터 모델로, 일부 컬럼이 무의미한
magic number (`STATUS = 99` = 삭제됨 등) 를 사용 중. 비즈니스 룰이 컬럼 메타데이터에
드러나지 않으므로 단순 변환만으로는 데이터 정합성을 보장할 수 없음.

---

## SQ_ 시퀀스 → AUTO_INCREMENT 매핑

**대상 패턴**
`SQ_` 접두사 Oracle 시퀀스 사용 (`SQ_CUST_ID.NEXTVAL`,
`<selectKey>` 안의 `SELECT SQ_*.NEXTVAL FROM DUAL`).

**변환 지침**
원칙은 `AUTO_INCREMENT` 컬럼으로 대체 후 `LAST_INSERT_ID()` 패턴.
MyBatis `<selectKey>` 는 `keyProperty` 그대로 두고 statement 만
`SELECT LAST_INSERT_ID()` 로 변경.

**주의사항**
사용자 표준 ID 발급 규칙(`yyyyMMdd + 6자리 일련번호`, 예: `20260608000123`) 을
따르는 컬럼은 `AUTO_INCREMENT` 로 대체 불가. 이 경우 별도 ID 발급 테이블
(`TB_ID_SEQUENCE`) + 트랜잭션 락 패턴으로 재설계 필요.
시퀀스가 다른 테이블 간 공유되는 경우(주문/배송 ID 공유 등)도 AUTO_INCREMENT 부적합.

---

## HISTORY 테이블 ENDDT 9999-12-31

**대상 패턴**
이름이 `_HIST`, `_HISTORY`, `_LOG` 로 끝나는 이력 테이블의 `ENDDT`, `END_DT`,
`EXPIRE_DT` 컬럼.

**변환 지침**
값 `TO_DATE('99991231','YYYYMMDD')` 또는 `DATE '9999-12-31'` 은 그대로
MySQL `'9999-12-31'` 로 변환 (현재 유효 row 의 sentinel value).
이력 조회 패턴 (`WHERE ENDDT >= SYSDATE`) 는 `WHERE ENDDT >= CURDATE()` 로.

**주의사항**
일부 마이그레이션 도구(특히 DMS 구버전) 가 9999년 DATETIME 을 거부하거나
'0000-00-00' 으로 변환하는 사례 있음. 마이그레이션 후 반드시
`SELECT COUNT(*) FROM t WHERE ENDDT = '9999-12-31'` 로 보존 확인.
`sql_mode` 에 `NO_ZERO_DATE` 가 설정되어 있으면 INSERT 시 에러 가능.

---

## 공통코드 컬럼 코멘트 자동 부착

**대상 패턴**
컬럼명이 `_CD` 또는 `_CODE` 로 끝나는 모든 컬럼. 사용자 환경에서는 공통코드 테이블 `TB_COM_CODE` 를 참조하는 코드성 컬럼 규칙임.

**변환 지침**
해당 컬럼 변환 시 COMMENT '공통코드(TB_COM_CODE 참조)' 를 컬럼 정의에 자동으로 추가한다. 데이터 타입은 기존 변환 규칙을 따르되, 코멘트만 덧붙인다.

**주의사항**
일부 레거시 컬럼은 `_CD` 로 끝나도 공통코드가 아닌 경우가 있음(예: PROD_CD 가 자체 채번). 변환 후 실제 TB_COM_CODE 매핑 존재 여부를 데이터팀과 확인할 것.

---
