const express = require('express');
const { getProvider } = require('../providers');
const { buildConversionPrompt } = require('../prompts/conversion');
const { loadSkillRules, buildSkillPromptSection } = require('./skill');

const router = express.Router();

/**
 * 응답 문자열에서 JSON 객체를 추출/파싱한다.
 * - ```json ... ``` 또는 ``` ... ``` 코드펜스 제거
 * - 앞뒤 잡텍스트가 있으면 첫 '{' ~ 마지막 '}' 구간만 시도
 * @returns {object|null} 파싱 성공 시 객체, 실패 시 null
 */
function parseConversionResponse(raw) {
  if (raw == null) return null;
  let text = String(raw).trim();

  // 코드펜스 제거
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) text = fence[1].trim();

  // 1차 시도: 통째로
  try {
    return JSON.parse(text);
  } catch {
    // 2차 시도: 첫 { ~ 마지막 } 구간만
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * 변환 결과 객체의 형태를 보정한다 (필수 필드 기본값 채움).
 */
function normalizeResult(obj) {
  return {
    converted: typeof obj.converted === 'string' ? obj.converted : '',
    mappings: Array.isArray(obj.mappings) ? obj.mappings : [],
    difficulty: obj.difficulty || 'Unknown',
    warnings: Array.isArray(obj.warnings) ? obj.warnings : [],
  };
}

const PARSE_FAIL_FALLBACK = {
  converted: '',
  mappings: [],
  difficulty: 'Unknown',
  warnings: ['LLM 응답 파싱 실패'],
};

/**
 * 단건 변환 핵심 로직 (호출 → 파싱 → 1회 재시도 → 정규화).
 * 라우트와 배치(convertBatch)에서 공유한다.
 * @returns {Promise<{converted,mappings,difficulty,warnings}>} 파싱 2회 실패 시 폴백 객체
 * @throws provider.send 가 실패하면 그대로 throw (호출 측에서 처리)
 */
async function convertSource({ source, type, applySkill = false }) {
  const inputType = type === 'mybatis' ? 'mybatis' : 'sql';
  const provider = getProvider();

  // 3단계: applySkill=true 일 때만 SKILL.md 룰을 프롬프트에 주입.
  // false (기본) 면 skillSection='' 가 buildConversionPrompt 로 전달되어 기존과 100% 동일.
  // 룰 로드 실패 시 loadSkillRules() 가 [] 반환 → buildSkillPromptSection 이 '' 반환 → 안전.
  let skillSection = '';
  if (applySkill) {
    const rules = await loadSkillRules();
    skillSection = buildSkillPromptSection(rules);
  }
  const prompt = await buildConversionPrompt({ source, type: inputType, skillSection });

  // 1차 호출
  let raw = await provider.send(prompt, { maxTokens: 4096 });
  let parsed = parseConversionResponse(raw);

  // 파싱 실패 시 1회 재시도
  if (!parsed) {
    const retryPrompt =
      prompt +
      '\n\n[재시도] 이전 응답이 JSON 파싱 실패. 반드시 단일 JSON 객체로만 다시 응답하세요.';
    raw = await provider.send(retryPrompt, { maxTokens: 4096 });
    parsed = parseConversionResponse(raw);
  }

  // 2회 실패 시 폴백
  if (!parsed) return { ...PARSE_FAIL_FALLBACK };
  return normalizeResult(parsed);
}

// POST /api/convert  (단건 변환)
router.post('/convert', async (req, res) => {
  const { source, type, applySkill } = req.body || {};

  if (typeof source !== 'string' || source.trim() === '') {
    return res.status(400).json({ error: 'source(문자열)는 필수입니다.' });
  }

  try {
    const result = await convertSource({ source, type, applySkill: !!applySkill });
    return res.json(result);
  } catch (e) {
    // 에러 응답은 항상 JSON (§11-5)
    return res.status(500).json({ error: `변환 실패: ${e.message}` });
  }
});

module.exports = router;
module.exports.convertSource = convertSource;
