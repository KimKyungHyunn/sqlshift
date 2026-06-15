const express = require('express');
const { getProvider } = require('../providers');
const { buildExplainPrompt } = require('../prompts/explainPlan');

const router = express.Router();

// ─────────────────────────────────────────────────────────────
// JSON 파싱 / 재시도 / 폴백 로직.
// convert.js (단건 변환) 의 parseConversionResponse + convertSource 와 동일 패턴.
// 변환 라우트 코드는 안정성 회귀를 피하기 위해 손대지 않고, EXPLAIN 라우트에 같은 패턴을 적용.
// (추후 두 라우트가 모두 이 helper 를 공유하도록 server/lib/ 로 빼는 리팩토링은 별도 작업으로)
// ─────────────────────────────────────────────────────────────
function parseJsonResponse(raw) {
  if (raw == null) return null;
  let text = String(raw).trim();
  // 코드펜스 제거
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fence) text = fence[1].trim();
  try {
    return JSON.parse(text);
  } catch {
    // 첫 { ~ 마지막 } 구간만 다시 시도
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

const SEVERITY_SET = new Set(['high', 'medium', 'low']);

// LLM 응답을 응답 스키마로 강제 정규화 (필수 필드 채우기 + 잘못된 값 보정)
function normalizeExplain(obj) {
  const interpretation = typeof obj.interpretation === 'string' ? obj.interpretation : '';

  const rawIssues = Array.isArray(obj.issues) ? obj.issues : [];
  const issues = rawIssues
    .filter((it) => it && typeof it === 'object')
    .map((it) => ({
      type: typeof it.type === 'string' ? it.type : 'other',
      table: typeof it.table === 'string' ? it.table : '',
      severity: SEVERITY_SET.has(it.severity) ? it.severity : 'low',
      detail: typeof it.detail === 'string' ? it.detail : '',
    }));

  const rawSugs = Array.isArray(obj.suggestions) ? obj.suggestions : [];
  const suggestions = rawSugs
    .filter((s) => typeof s === 'string' && s.trim() !== '');

  return { interpretation, issues, suggestions };
}

const PARSE_FAIL_FALLBACK = {
  interpretation: '',
  issues: [],
  suggestions: ['LLM 응답 파싱 실패 — 다시 시도해 주세요.'],
};

// POST /api/explain
router.post('/explain', async (req, res) => {
  const { plan } = req.body || {};

  if (typeof plan !== 'string' || plan.trim() === '') {
    return res.status(400).json({ error: 'plan(문자열)은 필수입니다.' });
  }
  // 너무 큰 입력은 거부 (LLM 비용/시간 폭주 방지). EXPLAIN 결과는 보통 수십 KB 안쪽.
  if (plan.length > 100_000) {
    return res
      .status(400)
      .json({ error: 'plan 이 너무 큽니다 (10만 자 상한). 일부만 붙여넣으세요.' });
  }

  try {
    const provider = getProvider();
    const prompt = await buildExplainPrompt({ plan });

    // 1차 호출
    let raw = await provider.send(prompt, { maxTokens: 2048 });
    let parsed = parseJsonResponse(raw);

    // 파싱 실패 시 1회 재시도
    if (!parsed) {
      const retryPrompt =
        prompt +
        '\n\n[재시도] 이전 응답이 JSON 파싱 실패. 반드시 단일 JSON 객체로만 다시 응답하세요.';
      raw = await provider.send(retryPrompt, { maxTokens: 2048 });
      parsed = parseJsonResponse(raw);
    }

    if (!parsed) return res.json({ ...PARSE_FAIL_FALLBACK });
    return res.json(normalizeExplain(parsed));
  } catch (e) {
    // 에러 응답은 항상 JSON (§11-5)
    return res.status(500).json({ error: `EXPLAIN 해석 실패: ${e.message}` });
  }
});

module.exports = router;
