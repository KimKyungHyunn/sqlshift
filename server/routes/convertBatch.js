const express = require('express');
const fsp = require('fs/promises');
const path = require('path');
const { convertSource } = require('./convert');

const router = express.Router();

const CONCURRENCY = 3; // §11-3 — Claude 호출 폭주/rate limit 방지 (고정)
const REPORT_NAME = '_review_report.md';

// 확장자 → 변환 type. 대상이 아니면 null.
function typeForFile(name) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.xml') return 'mybatis';
  if (ext === '.sql') return 'sql';
  return null;
}

// child 가 parent 내부(또는 동일)인지 — §11-4 경로 트래버설 방지.
function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// 표시/응답용으로 OS 구분자를 '/' 로 통일.
function toPosix(p) {
  return p.split(path.sep).join('/');
}

// root 이하 재귀 탐색 → .sql/.xml 상대경로 목록.
async function listTargets(root) {
  const out = [];
  async function walk(dir) {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        await walk(full);
      } else if (typeForFile(e.name)) {
        out.push(path.relative(root, full));
      }
    }
  }
  await walk(root);
  return out;
}

// 동시 실행 제한 풀 (limit 개씩). worker(item, index) → 결과.
async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function runner() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
    }
  }
  const runners = [];
  for (let k = 0; k < Math.min(limit, items.length); k++) runners.push(runner());
  await Promise.all(runners);
  return results;
}

// 파일 1건: 읽기 → 변환 → outputPath 에 동일 구조로 저장.
async function processFile(rel, folderRoot, outputRoot) {
  const display = toPosix(rel);
  const type = typeForFile(rel);
  const srcFull = path.join(folderRoot, rel);
  const outFull = path.join(outputRoot, rel);

  // 저장 경로가 outputRoot 를 벗어나면 차단 (§11-4)
  if (!isInside(outputRoot, outFull)) {
    return { file: display, status: 'failed', error: '출력 경로가 outputPath 를 벗어남' };
  }

  let source;
  try {
    source = await fsp.readFile(srcFull, 'utf8');
  } catch (e) {
    return { file: display, status: 'failed', error: `읽기 실패: ${e.message}` };
  }

  let result;
  try {
    result = await convertSource({ source, type });
  } catch (e) {
    return { file: display, status: 'failed', error: `변환 실패: ${e.message}` };
  }

  // 변환 결과가 비면(파싱 실패 폴백 포함) 실패 처리 — 파일은 쓰지 않음
  if (!result.converted) {
    return {
      file: display,
      status: 'failed',
      difficulty: result.difficulty,
      warnings: result.warnings,
      error: (result.warnings && result.warnings[0]) || '변환 결과 없음',
    };
  }

  try {
    await fsp.mkdir(path.dirname(outFull), { recursive: true });
    await fsp.writeFile(outFull, result.converted, 'utf8');
  } catch (e) {
    return {
      file: display,
      status: 'failed',
      difficulty: result.difficulty,
      warnings: result.warnings,
      error: `저장 실패: ${e.message}`,
    };
  }

  // Hard 는 결과가 달라질 수 있어 검토 권장 → review, 그 외 ok
  const status = result.difficulty === 'Hard' ? 'review' : 'ok';
  return { file: display, status, difficulty: result.difficulty, warnings: result.warnings || [] };
}

function buildSummary(files) {
  const summary = { total: files.length, easy: 0, medium: 0, hard: 0, failed: 0 };
  for (const f of files) {
    if (f.status === 'failed') {
      summary.failed++;
    } else if (f.difficulty === 'Easy') {
      summary.easy++;
    } else if (f.difficulty === 'Medium') {
      summary.medium++;
    } else if (f.difficulty === 'Hard') {
      summary.hard++;
    }
  }
  return summary;
}

function buildReport({ folderPath, outputPath, summary, files }) {
  const lines = [];
  lines.push('# SQLShift 변환 검토 리포트', '');
  lines.push(`- 원본 폴더: \`${folderPath}\``);
  lines.push(`- 출력 폴더: \`${outputPath}\``);
  lines.push(
    `- 총 ${summary.total}개 — Easy ${summary.easy} / Medium ${summary.medium} / ` +
      `Hard ${summary.hard} / 실패 ${summary.failed}`
  );
  lines.push('', '## 파일별 결과', '');
  lines.push('| 파일 | 상태 | 난이도 | 경고 수 |');
  lines.push('|------|------|--------|---------|');
  for (const f of files) {
    const warnCount = Array.isArray(f.warnings) ? f.warnings.length : 0;
    lines.push(`| ${f.file} | ${f.status} | ${f.difficulty || '-'} | ${warnCount} |`);
  }

  // 경고/실패 상세
  const detailed = files.filter(
    (f) => (Array.isArray(f.warnings) && f.warnings.length) || f.error
  );
  if (detailed.length) {
    lines.push('', '## 경고 · 실패 상세', '');
    for (const f of detailed) {
      lines.push(`### ${f.file} (${f.status}${f.difficulty ? `, ${f.difficulty}` : ''})`);
      if (f.error) lines.push(`- ❌ ${f.error}`);
      for (const w of f.warnings || []) lines.push(`- ⚠️ ${w}`);
      lines.push('');
    }
  }
  return lines.join('\n') + '\n';
}

// POST /api/convert-batch  (폴더 일괄)
router.post('/convert-batch', async (req, res) => {
  const { folderPath, outputPath } = req.body || {};

  if (typeof folderPath !== 'string' || folderPath.trim() === '') {
    return res.status(400).json({ error: 'folderPath(문자열)는 필수입니다.' });
  }
  if (typeof outputPath !== 'string' || outputPath.trim() === '') {
    return res.status(400).json({ error: 'outputPath(문자열)는 필수입니다.' });
  }

  const folderRoot = path.resolve(folderPath);
  const outputRoot = path.resolve(outputPath);

  // outputRoot 가 folderRoot 내부면 변환 결과가 다시 입력으로 잡혀 무한/오염 → 차단 (§11-4)
  if (isInside(folderRoot, outputRoot)) {
    return res
      .status(400)
      .json({ error: 'outputPath 는 folderPath 내부에 둘 수 없습니다.' });
  }

  try {
    const stat = await fsp.stat(folderRoot);
    if (!stat.isDirectory()) {
      return res.status(400).json({ error: 'folderPath 는 폴더여야 합니다.' });
    }
  } catch {
    return res.status(400).json({ error: 'folderPath 가 존재하지 않습니다.' });
  }

  try {
    const targets = await listTargets(folderRoot);
    if (targets.length === 0) {
      return res.json({
        summary: { total: 0, easy: 0, medium: 0, hard: 0, failed: 0 },
        files: [],
        reportPath: null,
      });
    }

    const files = await runPool(targets, CONCURRENCY, (rel) =>
      processFile(rel, folderRoot, outputRoot)
    );

    const summary = buildSummary(files);
    const report = buildReport({ folderPath: folderRoot, outputPath: outputRoot, summary, files });

    await fsp.mkdir(outputRoot, { recursive: true });
    const reportFull = path.join(outputRoot, REPORT_NAME);
    await fsp.writeFile(reportFull, report, 'utf8');

    return res.json({ summary, files, reportPath: reportFull });
  } catch (e) {
    return res.status(500).json({ error: `일괄 변환 실패: ${e.message}` });
  }
});

// ─────────────────────────────────────────────────────────────
// 업로드 방식 (브라우저 webkitdirectory) — POST /api/convert-batch-upload
// 기존 folderPath 방식과 달리 디스크에 쓰지 않고 변환 결과를 응답에 포함,
// 프런트가 JSZip 으로 묶어 다운로드한다.
// ─────────────────────────────────────────────────────────────

const MAX_FILES = 200; // 한 번에 처리할 파일 상한 (rate limit 고려)
const MAX_FILE_BYTES = 1024 * 1024; // 파일 1개 1MB
const MAX_TOTAL_BYTES = 20 * 1024 * 1024; // 합계 20MB

// 업로드 파일명/상대경로 안전성 (§11-4).
// - 절대 경로 (/, C:) 차단
// - '..' 세그먼트 차단
// - 백슬래시는 슬래시로 통일해서 검사
function isSafeRelativePath(p) {
  if (typeof p !== 'string') return false;
  const norm = p.replace(/\\/g, '/').trim();
  if (norm === '' || norm === '.') return false;
  if (norm.startsWith('/')) return false;
  if (/^[a-zA-Z]:/.test(norm)) return false; // Windows 드라이브
  for (const seg of norm.split('/')) {
    if (seg === '..') return false;
  }
  return true;
}

// 업로드 1건 처리: 확장자 분기 → convertSource() 재사용 → 결과 반환.
// applySkill 옵션은 3단계(사용자 룰 주입). 기본 false → 기존 동작 그대로.
async function processUploadedFile({ filename, content }, applySkill = false) {
  const display = filename.replace(/\\/g, '/');
  const type = typeForFile(display);
  if (!type) {
    return {
      filename: display,
      status: 'failed',
      error: '지원하지 않는 확장자 (.sql / .xml 만 처리)',
    };
  }

  let result;
  try {
    result = await convertSource({ source: content, type, applySkill });
  } catch (e) {
    return { filename: display, status: 'failed', error: `변환 실패: ${e.message}` };
  }

  if (!result.converted) {
    // 파싱 폴백 등으로 변환 결과 없음 — 실패로 표시 (converted 비포함)
    return {
      filename: display,
      status: 'failed',
      difficulty: result.difficulty,
      warnings: result.warnings,
      error: (result.warnings && result.warnings[0]) || '변환 결과 없음',
    };
  }

  // Hard 는 결과가 달라질 수 있어 검토 권장 → review, 그 외 ok
  const status = result.difficulty === 'Hard' ? 'review' : 'ok';
  return {
    filename: display,
    status,
    difficulty: result.difficulty,
    warnings: result.warnings || [],
    mappings: result.mappings || [], // 폴더 모드 비교 모달의 좌우 동일 색 하이라이트용
    converted: result.converted,
  };
}

function buildSummaryUpload(files) {
  const summary = { total: files.length, easy: 0, medium: 0, hard: 0, failed: 0 };
  for (const f of files) {
    if (f.status === 'failed') summary.failed++;
    else if (f.difficulty === 'Easy') summary.easy++;
    else if (f.difficulty === 'Medium') summary.medium++;
    else if (f.difficulty === 'Hard') summary.hard++;
  }
  return summary;
}

function buildReportUpload({ summary, files }) {
  const lines = [];
  lines.push('# SQLShift 변환 검토 리포트', '');
  lines.push(`- 모드: 폴더 업로드 (브라우저)`);
  lines.push(`- 생성 시각: ${new Date().toISOString()}`);
  lines.push(
    `- 총 ${summary.total}개 — Easy ${summary.easy} / Medium ${summary.medium} / ` +
      `Hard ${summary.hard} / 실패 ${summary.failed}`
  );
  lines.push('', '## 파일별 결과', '');
  lines.push('| 파일 | 상태 | 난이도 | 경고 수 |');
  lines.push('|------|------|--------|---------|');
  for (const f of files) {
    const warnCount = Array.isArray(f.warnings) ? f.warnings.length : 0;
    lines.push(`| ${f.filename} | ${f.status} | ${f.difficulty || '-'} | ${warnCount} |`);
  }

  const detailed = files.filter(
    (f) => (Array.isArray(f.warnings) && f.warnings.length) || f.error
  );
  if (detailed.length) {
    lines.push('', '## 경고 · 실패 상세', '');
    for (const f of detailed) {
      lines.push(`### ${f.filename} (${f.status}${f.difficulty ? `, ${f.difficulty}` : ''})`);
      if (f.error) lines.push(`- ❌ ${f.error}`);
      for (const w of f.warnings || []) lines.push(`- ⚠️ ${w}`);
      lines.push('');
    }
  }
  return lines.join('\n') + '\n';
}

router.post('/convert-batch-upload', async (req, res) => {
  const { files, applySkill } = req.body || {};
  const applyFlag = !!applySkill; // 3단계 사용자 룰 주입 (기본 false → 기존 동작 그대로)

  if (!Array.isArray(files)) {
    return res.status(400).json({ error: 'files(배열)는 필수입니다.' });
  }
  if (files.length === 0) {
    return res.status(400).json({ error: '업로드된 파일이 없습니다.' });
  }
  if (files.length > MAX_FILES) {
    return res
      .status(400)
      .json({ error: `파일 수 상한(${MAX_FILES}개)을 초과했습니다: ${files.length}개` });
  }

  // 검증 1패스 — 변환 시작 전에 모두 통과해야 진행 (전부 실패 후 일부만 OK 처리 회피)
  let totalBytes = 0;
  for (const f of files) {
    if (!f || typeof f.filename !== 'string' || typeof f.content !== 'string') {
      return res
        .status(400)
        .json({ error: '각 항목은 { filename: string, content: string } 형식이어야 합니다.' });
    }
    if (!isSafeRelativePath(f.filename)) {
      return res.status(400).json({ error: `안전하지 않은 파일 경로: ${f.filename}` });
    }
    if (!typeForFile(f.filename)) {
      return res
        .status(400)
        .json({ error: `지원하지 않는 확장자: ${f.filename} (.sql / .xml 만)` });
    }
    const bytes = Buffer.byteLength(f.content, 'utf8');
    if (bytes > MAX_FILE_BYTES) {
      return res.status(400).json({
        error: `파일 크기 상한(${Math.round(MAX_FILE_BYTES / 1024)}KB) 초과: ${f.filename}`,
      });
    }
    totalBytes += bytes;
    if (totalBytes > MAX_TOTAL_BYTES) {
      return res.status(400).json({
        error: `총 업로드 용량 상한(${Math.round(MAX_TOTAL_BYTES / 1024 / 1024)}MB)을 초과했습니다.`,
      });
    }
  }

  try {
    const processed = await runPool(files, CONCURRENCY, (f) => processUploadedFile(f, applyFlag));
    const summary = buildSummaryUpload(processed);
    const report = buildReportUpload({ summary, files: processed });
    return res.json({ summary, files: processed, report });
  } catch (e) {
    return res.status(500).json({ error: `일괄 변환 실패: ${e.message}` });
  }
});

module.exports = router;
