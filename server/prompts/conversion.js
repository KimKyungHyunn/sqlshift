const fsp = require('fs/promises');
const path = require('path');

/**
 * Oracle → Aurora MySQL 변환 프롬프트.
 *
 * 변환 규칙·출력 스키마·팔레트의 SSOT 는 `.claude/skills/sqlshift/SKILL.md` 의
 * <!-- ssot:conversion-rules:start --> ... <!-- ssot:conversion-rules:end --> 블록.
 * 여기서는 그 블록을 추출해 프롬프트에 임베드한다 (Skill 경로와 동일 규칙).
 */

const SKILL_PATH = path.join(
  __dirname,
  '..',
  '..',
  '.claude',
  'skills',
  'sqlshift',
  'SKILL.md'
);
const MARK_START = '<!-- ssot:conversion-rules:start -->';
const MARK_END = '<!-- ssot:conversion-rules:end -->';

// SKILL.md 는 런타임에 바뀌지 않으므로 최초 한 번만 읽고 캐시.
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

async function buildConversionPrompt({ source, type, skillSection = '' }) {
  const rules = await loadRules();
  const typeLabel = type === 'mybatis' ? 'MyBatis 매퍼 XML' : 'Oracle SQL';
  const skillBlock = skillSection ? `\n${skillSection}\n` : '';
  return `당신은 Oracle → Aurora MySQL 변환 전문가입니다.
아래 ${typeLabel}을 Aurora MySQL 호환 문법으로 변환하세요.

${rules}
${skillBlock}
[중요] 응답은 위 §B-스키마 의 단일 JSON 객체로만. 다른 텍스트·코드펜스 출력 금지.

[입력]
${source}
`;
}

module.exports = { buildConversionPrompt };