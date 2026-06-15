const fsp = require('fs/promises');
const path = require('path');

/**
 * MySQL EXPLAIN 해석 프롬프트.
 *
 * 해석 규칙·심각도 기준·튜닝 제안 원칙·출력 스키마의 SSOT 는
 * `.claude/skills/sqlexplain/SKILL.md` 의
 * <!-- ssot:explain-rules:start --> ... <!-- ssot:explain-rules:end --> 블록.
 * 여기서는 그 블록을 추출해 프롬프트에 임베드한다 (conversion.js 와 동일 패턴).
 */

const SKILL_PATH = path.join(
  __dirname,
  '..',
  '..',
  '.claude',
  'skills',
  'sqlexplain',
  'SKILL.md'
);
const MARK_START = '<!-- ssot:explain-rules:start -->';
const MARK_END = '<!-- ssot:explain-rules:end -->';

let rulesPromise = null;
function loadRules() {
  if (!rulesPromise) {
    rulesPromise = fsp.readFile(SKILL_PATH, 'utf8').then((text) => {
      const a = text.indexOf(MARK_START);
      const b = text.indexOf(MARK_END);
      if (a === -1 || b === -1 || b <= a) {
        throw new Error(
          `SKILL.md SSOT 마커를 찾지 못했습니다 (${MARK_START} ... ${MARK_END})`
        );
      }
      return text.slice(a + MARK_START.length, b).trim();
    });
  }
  return rulesPromise;
}

async function buildExplainPrompt({ plan }) {
  const rules = await loadRules();
  return `당신은 MySQL 쿼리 성능 튜닝 전문가입니다.
아래 MySQL EXPLAIN 결과를 한국어로 해석하고, 성능 문제점과 튜닝 제안을 도출하세요.

${rules}

[입력 EXPLAIN 결과]
${plan}

[중요] 응답은 위 §E-출력 스키마 의 단일 JSON 객체로만. 다른 텍스트·코드펜스 출력 금지.
`;
}

module.exports = { buildExplainPrompt };
