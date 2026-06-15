const express = require('express');

const router = express.Router();

/**
 * Skill 검증 채널 — Skill(채팅측 Claude) 이 변환 결과를 푸시하면
 * SPA 가 polling 으로 받아 시각화한다.
 *
 * - 메모리에 "마지막 1건" 만 보관. 서버 재기동 시 휘발 — 데모/검증용으로 충분.
 * - 페이로드 스키마는 .claude/skills/sqlshift/SKILL.md §C-Step 6 과 동일.
 */
let lastRender = null;

function validatePayload(body) {
  if (!body || typeof body !== 'object') return '본문은 JSON 객체여야 합니다.';
  const { mode } = body;
  if (mode !== 'single' && mode !== 'batch' && mode !== 'explain') {
    return 'mode 는 "single", "batch", "explain" 중 하나여야 합니다.';
  }
  if (mode === 'single') {
    if (typeof body.source !== 'string') return 'single: source(문자열) 필수';
    if (!body.result || typeof body.result.converted !== 'string') {
      return 'single: result.converted(문자열) 필수';
    }
  } else if (mode === 'batch') {
    if (!body.summary || typeof body.summary !== 'object') return 'batch: summary 필수';
    if (!Array.isArray(body.files)) return 'batch: files(배열) 필수';
  } else {
    // explain
    if (typeof body.plan !== 'string') return 'explain: plan(문자열) 필수';
    if (!body.result || typeof body.result.interpretation !== 'string') {
      return 'explain: result.interpretation(문자열) 필수';
    }
  }
  return null;
}

router.post('/render', (req, res) => {
  const err = validatePayload(req.body);
  if (err) return res.status(400).json({ error: err });
  lastRender = {
    receivedAt: new Date().toISOString(),
    payload: req.body,
  };
  res.json({ ok: true, receivedAt: lastRender.receivedAt });
});

// SPA polling 용 — 아직 한 번도 푸시가 없으면 204.
router.get('/render/latest', (req, res) => {
  if (!lastRender) return res.status(204).end();
  res.json(lastRender);
});

module.exports = router;
