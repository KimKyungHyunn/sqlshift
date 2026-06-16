const express = require('express');

const router = express.Router();

/**
 * Skill 검증 채널 — Skill(채팅측 Claude) 이 변환 결과를 푸시하면
 * SPA 가 polling 으로 받아 시각화한다.
 *
 * - 세션별 서브슬롯("single:off","single:on","batch","explain") 로 분리 저장.
 *   single 듀얼 푸시(OFF·ON)가 last-write-wins 로 서로 덮어쓰지 않도록 분리.
 * - sessionId 미지정 시 'default' 세션.
 * - 여러 터미널이 각자 sessionId 를 지정하면 각 브라우저(?session=…) 가
 *   자기 슬롯만 폴링해 독립적으로 결과를 본다.
 * - 페이로드 스키마는 .claude/skills/sqlshift/SKILL.md §C-Step 6 과 동일.
 */
// key: `${sessionId}::${slot}` → { receivedAt, payload }
const renders = new Map();
const DEFAULT_SESSION = 'default';
const SESSION_RE = /^[A-Za-z0-9._-]{1,64}$/;
const SLOTS = ['single:off', 'single:on', 'batch', 'explain'];

function slotFor(body) {
  if (body.mode === 'single') return body.appliedRules ? 'single:on' : 'single:off';
  if (body.mode === 'batch') return 'batch';
  return 'explain';
}

// 정상이면 정규화된 키 반환, 비어 있으면 'default', 형식 위반이면 null.
function sessionKey(input) {
  if (input === undefined || input === null || input === '') return DEFAULT_SESSION;
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (!s) return DEFAULT_SESSION;
  return SESSION_RE.test(s) ? s : null;
}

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
  const key = sessionKey(req.body.sessionId);
  if (key === null) {
    return res.status(400).json({ error: 'sessionId 는 영숫자/._- 1~64자 만 허용' });
  }
  const slot = slotFor(req.body);
  const entry = {
    receivedAt: new Date().toISOString(),
    payload: req.body,
  };
  renders.set(`${key}::${slot}`, entry);
  res.json({ ok: true, sessionId: key, slot, receivedAt: entry.receivedAt });
});

// SPA polling 용 — 해당 session 의 모든 서브슬롯을 반환. 전부 비어 있으면 204.
router.get('/render/latest', (req, res) => {
  const key = sessionKey(req.query.session);
  if (key === null) {
    return res.status(400).json({ error: 'session 은 영숫자/._- 1~64자 만 허용' });
  }
  const slots = {};
  for (const slot of SLOTS) {
    const entry = renders.get(`${key}::${slot}`);
    if (entry) slots[slot] = entry;
  }
  if (Object.keys(slots).length === 0) return res.status(204).end();
  res.json({ sessionId: key, slots });
});

module.exports = router;
