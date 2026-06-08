const express = require('express');
const fsp = require('fs/promises');
const path = require('path');

const router = express.Router();

const SKILL_PATH = path.join(__dirname, '..', 'skill', 'SKILL.md');

// ─────────────────────────────────────────────────────────────
// SKILL.md 파서
// 구조:
//   # 제목 (스킵)
//   > 인용 (스킵)
//   ---
//   ## 규칙명
//   **대상 패턴**
//   본문 ...
//   **변환 지침**
//   본문 ...
//   **주의사항**
//   본문 ...
//   ---
//   ## 다음 규칙
//   ...
//
// 정규식보다 라인 단위 파싱이 안정적 (본문에 ** 가 등장해도 안 깨짐).
// ─────────────────────────────────────────────────────────────

// 한 규칙 섹션 body 에서 "**라벨**" 줄로 묶인 필드들을 추출.
function extractFields(body) {
  const lines = body.split('\n');
  const fields = {};
  let currentLabel = null;
  let currentLines = [];

  const flush = () => {
    if (currentLabel !== null) {
      fields[currentLabel] = currentLines.join('\n').trim();
    }
    currentLabel = null;
    currentLines = [];
  };

  for (const line of lines) {
    // 라벨 줄: 줄 전체가 "**라벨**" 형태 (앞뒤 공백만 허용)
    const labelMatch = line.match(/^\s*\*\*([^*\n]+?)\*\*\s*$/);
    if (labelMatch) {
      flush();
      currentLabel = labelMatch[1].trim();
      continue;
    }
    // horizontal rule: 섹션 종료 신호 (다음 규칙과의 구분자)
    if (/^---+\s*$/.test(line)) {
      flush();
      continue;
    }
    if (currentLabel !== null) {
      currentLines.push(line);
    }
  }
  flush();
  return fields;
}

function parseSkillMd(text) {
  // BOM 제거
  text = text.replace(/^﻿/, '');

  // ## 로 시작하는 섹션들로 분할. 첫 청크(intro)는 자동으로 스킵됨 (## 로 안 시작).
  const sections = text.split(/\n(?=## )/);
  const rules = [];

  for (const section of sections) {
    if (!section.startsWith('## ')) continue; // intro 등 무시
    const lines = section.split('\n');
    const name = lines[0].replace(/^##\s+/, '').trim();
    if (!name) continue;

    const body = lines.slice(1).join('\n');
    const fields = extractFields(body);

    rules.push({
      name,
      pattern: fields['대상 패턴'] || '',
      guidance: fields['변환 지침'] || '',
      cautions: fields['주의사항'] || '',
    });
  }
  return rules;
}

// GET /api/skill — SKILL.md 읽어서 파싱된 규칙 목록 반환
router.get('/skill', async (req, res) => {
  try {
    const text = await fsp.readFile(SKILL_PATH, 'utf8');
    const rules = parseSkillMd(text);
    return res.json({
      rules,
      source: 'server/skill/SKILL.md',
      count: rules.length,
    });
  } catch (e) {
    if (e.code === 'ENOENT') {
      return res.status(404).json({ error: 'SKILL.md 파일을 찾을 수 없습니다.' });
    }
    return res.status(500).json({ error: `SKILL.md 읽기/파싱 실패: ${e.message}` });
  }
});

module.exports = router;
module.exports.parseSkillMd = parseSkillMd; // 향후 변환 프롬프트 주입(3단계)에서 재사용
