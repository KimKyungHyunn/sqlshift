// SQLShift UI (Step 5) — Monaco Editor + mappings(srcText/dstText) 기반 양쪽 동시 색칠 + 호버 툴팁.
// 하이라이트 위치는 LLM의 offset 숫자가 아니라 모델 안에서 텍스트를 직접 indexOf로 찾아 계산한다.

const $ = (id) => document.getElementById(id);

const typeEl = $('type');
const convertBtn = $('convertBtn');
const copyBtn = $('copyBtn');
const statusEl = $('status');
const difficultyEl = $('difficulty');
const warningsBox = $('warningsBox');
const warningsEl = $('warnings');
const hlStyleEl = $('hl-styles');

const LINE_FALLBACK_THRESHOLD = 20; // mapping이 이보다 많으면 라인 단위 폴백

let sourceEditor = null;
let resultEditor = null;
let srcDecorations = []; // 이전 decoration id 보관
let dstDecorations = [];
let currentMappings = []; // 호버 provider가 참조
// 텍스트 매칭으로 해소된 실제 문자 범위. [{ mapping, start, end }] (호버가 참조)
let srcRanges = [];
let dstRanges = [];
const injectedColors = new Set();

function setStatus(msg) {
  statusEl.textContent = msg || '';
}

// "#A8D8EA" → "hl-a8d8ea" CSS 클래스명. 색상별 배경 규칙을 1회만 주입.
// 파스텔 색을 불투명하게 칠하고 외곽선을 추가해 흰 배경에서도 확실히 보이게 한다.
function colorClass(color) {
  const safe = String(color || '#ffe082').replace('#', '').toLowerCase();
  const cls = `hl-${safe}`;
  if (!injectedColors.has(cls)) {
    hlStyleEl.appendChild(
      document.createTextNode(
        `.${cls}{background:#${safe} !important;box-shadow:0 0 0 1px #${safe};` +
          `border-radius:3px;color:#1f2933 !important;}\n`
      )
    );
    injectedColors.add(cls);
  }
  return cls;
}

function langForType() {
  return typeEl.value === 'mybatis' ? 'xml' : 'sql';
}

function showDifficulty(level) {
  if (!level) {
    difficultyEl.hidden = true;
    return;
  }
  difficultyEl.hidden = false;
  difficultyEl.textContent = `난이도: ${level}`;
  difficultyEl.className = `badge ${level}`;
}

function showWarnings(warnings) {
  warningsEl.innerHTML = '';
  if (!warnings || warnings.length === 0) {
    warningsBox.hidden = true;
    return;
  }
  warningsBox.hidden = false;
  for (const w of warnings) {
    const li = document.createElement('li');
    li.textContent = w;
    warningsEl.appendChild(li);
  }
}

// mapping을 모델 안의 실제 문자 범위로 해소한다.
// LLM의 offset 숫자(부정확)를 믿지 않고, srcText/dstText 문자열을 모델에서 직접 찾는다.
//   - key: 'src' | 'dst'
//   - 같은 텍스트가 여러 번 나오면 등장 순서대로(중복 카운터) 매칭
//   - 텍스트를 못 찾으면 그 mapping은 skip
//   - {key}Text가 없으면 기존 offset 필드({key}Start/{key}End)로 폴백
// 반환: [{ mapping, start, end }] (문자 오프셋, half-open)
function resolveRanges(model, mappings, key) {
  const value = model.getValue();
  const max = value.length;
  const searchFrom = new Map(); // text → 다음 검색을 시작할 위치(중복 처리)
  const ranges = [];
  for (const m of mappings) {
    const text = m[`${key}Text`];
    if (typeof text === 'string' && text.length > 0) {
      const from = searchFrom.get(text) || 0;
      const idx = value.indexOf(text, from);
      if (idx === -1) continue; // 못 찾으면 이 mapping은 칠하지 않음
      searchFrom.set(text, idx + text.length);
      ranges.push({ mapping: m, start: idx, end: idx + text.length });
      continue;
    }
    // 폴백: 구식 offset 필드 (text가 없을 때만)
    const start = m[`${key}Start`];
    const end = m[`${key}End`];
    if (
      typeof start === 'number' &&
      typeof end === 'number' &&
      start >= 0 &&
      end <= max &&
      end > start
    ) {
      ranges.push({ mapping: m, start, end });
    }
  }
  return ranges;
}

// 해소된 문자 범위 → Monaco decoration.
function buildDecorations(model, ranges, lineFallback) {
  const decos = [];
  for (const r of ranges) {
    const from = model.getPositionAt(r.start);
    const to = model.getPositionAt(r.end);
    const cls = colorClass(r.mapping.color);
    decos.push({
      range: new monaco.Range(from.lineNumber, from.column, to.lineNumber, to.column),
      options: lineFallback
        ? { isWholeLine: true, className: cls }
        : { inlineClassName: cls },
    });
  }
  return decos;
}

function clearHighlights() {
  srcRanges = [];
  dstRanges = [];
  if (sourceEditor) srcDecorations = sourceEditor.deltaDecorations(srcDecorations, []);
  if (resultEditor) dstDecorations = resultEditor.deltaDecorations(dstDecorations, []);
}

function applyHighlights(mappings) {
  currentMappings = Array.isArray(mappings) ? mappings : [];
  const lineFallback = currentMappings.length > LINE_FALLBACK_THRESHOLD;
  const srcModel = sourceEditor.getModel();
  const dstModel = resultEditor.getModel();
  // 양쪽 모델에서 텍스트를 직접 찾아 실제 범위를 해소 → 호버도 같은 범위를 재사용
  srcRanges = resolveRanges(srcModel, currentMappings, 'src');
  dstRanges = resolveRanges(dstModel, currentMappings, 'dst');
  srcDecorations = sourceEditor.deltaDecorations(
    srcDecorations,
    buildDecorations(srcModel, srcRanges, lineFallback)
  );
  dstDecorations = resultEditor.deltaDecorations(
    dstDecorations,
    buildDecorations(dstModel, dstRanges, lineFallback)
  );
}

// 모델 + 위치에서 해당 mapping의 note를 찾는다 (호버 툴팁용).
// 데코레이션과 동일하게 해소된 범위(srcRanges/dstRanges)를 그대로 사용한다.
function mappingNoteAt(model, position) {
  const offset = model.getOffsetAt(position);
  const isSource = sourceEditor && model === sourceEditor.getModel();
  const ranges = isSource ? srcRanges : dstRanges;
  for (const r of ranges) {
    if (offset >= r.start && offset < r.end) {
      return r.mapping.note || '(설명 없음)';
    }
  }
  return null;
}

function registerHover(language) {
  monaco.languages.registerHoverProvider(language, {
    provideHover(model, position) {
      const note = mappingNoteAt(model, position);
      if (!note) return null;
      return { contents: [{ value: `**변환 노트**: ${note}` }] };
    },
  });
}

// ═══════════════════════════════════════════════════════════════
// 로딩 비주얼 헬퍼 — convert / runBatch / runExplain 의 라이프사이클 경계에서만 호출.
// 알고리즘/응답 처리에는 일절 개입하지 않음 (textContent / class 토글만).
// ═══════════════════════════════════════════════════════════════
function setBtnLoading(btn, on, loadingText) {
  if (!btn) return;
  if (on) {
    if (btn.dataset._origText === undefined) btn.dataset._origText = btn.textContent;
    btn.textContent = loadingText || '처리 중...';
    btn.classList.add('is-loading');
  } else {
    if (btn.dataset._origText !== undefined) {
      btn.textContent = btn.dataset._origText;
      delete btn.dataset._origText;
    }
    btn.classList.remove('is-loading');
  }
}

const resultSkeletonEl = document.getElementById('resultSkeleton');
const resultStageEl = resultSkeletonEl ? resultSkeletonEl.closest('.editor-stage') : null;
const RESULT_ENTER_MS = 700; // CSS animation 의 가장 긴 keyframe duration + delay 와 일치
function showResultSkeleton() { if (resultSkeletonEl) resultSkeletonEl.hidden = false; }
function hideResultSkeleton() {
  if (!resultSkeletonEl) return;
  resultSkeletonEl.hidden = true;
  // 결과/하이라이트 fade-in 트리거 (애니메이션만 — 색·위치 계산엔 일절 개입 안 함).
  // 클래스 제거 → reflow → 다시 부여 → 일정 시간 뒤 제거. 이 패턴이 있어야 두 번째 변환에서도 재발동.
  if (resultStageEl) resultStageEl.classList.remove('result-entering');
  document.body.classList.remove('results-entering');
  // 강제 reflow (브라우저가 두 클래스 토글을 한 프레임으로 합치는 걸 방지)
  void document.body.offsetWidth;
  if (resultStageEl) resultStageEl.classList.add('result-entering');
  document.body.classList.add('results-entering');
  setTimeout(() => {
    if (resultStageEl) resultStageEl.classList.remove('result-entering');
    document.body.classList.remove('results-entering');
  }, RESULT_ENTER_MS);
}

// ─────────────────────────────────────────────────────────────
// 폴더 모드 도넛 차트 (Chart.js, 로컬 서빙).
// - typeof Chart 가드: 로드 실패 시 wrap 을 숨겨 기존 카드만 사용 (graceful fallback)
// - 재변환 시 이전 인스턴스 destroy → 메모리 누수 방지
// ─────────────────────────────────────────────────────────────
let batchChart = null;
let batchChartUnavailable = false; // 한 번 실패하면 다음 호출에서 재시도 안 함

function destroyBatchChart() {
  if (batchChart) {
    try { batchChart.destroy(); } catch (_) { /* ignore */ }
    batchChart = null;
  }
}

function renderBatchChart(summary) {
  const wrap = document.getElementById('batchChartWrap');
  const canvas = document.getElementById('batchChart');
  const centerNum = document.getElementById('chartTotalNum');

  // Chart.js 로드 실패 시 wrap 숨기고 카드만 표시 (폴백)
  if (typeof Chart !== 'function') {
    if (!batchChartUnavailable) {
      console.warn('[SQLShift] Chart.js 가 window.Chart 로 로드되지 않음 — 도넛 차트 생략, 카드만 표시');
      batchChartUnavailable = true;
    }
    if (wrap) wrap.style.display = 'none';
    return;
  }
  if (!wrap || !canvas) return;
  wrap.style.display = '';

  if (centerNum) centerNum.textContent = String(summary.total || 0);

  // 이전 인스턴스 제거 (재변환 누수 방지)
  destroyBatchChart();

  // 합계가 0 이면 도넛이 그려지지 않으므로 placeholder 한 조각만
  const allZero =
    !summary.easy && !summary.medium && !summary.hard && !summary.failed;
  const data = allZero
    ? { labels: ['데이터 없음'], values: [1], colors: ['#e4e7eb'] }
    : {
        labels: ['Easy', 'Medium', 'Hard', '실패'],
        values: [summary.easy, summary.medium, summary.hard, summary.failed],
        // 기존 .badge.Easy/.Medium/.Hard 색 + summary-card.failed 보더 색과 통일
        colors: ['#2bb673', '#f0a020', '#e0294a', '#6b7280'],
      };

  batchChart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: data.labels,
      datasets: [{
        data: data.values,
        backgroundColor: data.colors,
        borderColor: '#fff',
        borderWidth: 2,
        hoverOffset: 6,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: true,
      cutout: '68%',
      animation: { duration: 700, easing: 'easeOutCubic' },
      plugins: {
        legend: { display: false }, // 카드가 이미 라벨/숫자 역할
        tooltip: allZero
          ? { enabled: false }
          : {
              callbacks: {
                label: (ctx) => {
                  const v = ctx.parsed;
                  const total = summary.total || 1;
                  const pct = Math.round((v / total) * 100);
                  return `${ctx.label}: ${v} (${pct}%)`;
                },
              },
            },
      },
    },
  });
}

// 숫자 0 → target 카운트업 (ease-out cubic, 약 700ms)
function animateCounter(el, target, duration = 700) {
  if (!el) return;
  const tgt = Number(target) || 0;
  if (tgt === 0) { el.textContent = '0'; return; }
  const startTime = performance.now();
  function tick(now) {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = String(Math.round(tgt * eased));
    if (t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

const batchProgressEl = document.getElementById('batchProgress');
const batchProgressFill = batchProgressEl ? batchProgressEl.querySelector('.progress-fill') : null;
function showBatchProgress() {
  if (batchProgressEl) batchProgressEl.hidden = false;
}
function hideBatchProgress() {
  if (!batchProgressEl) return;
  batchProgressEl.hidden = true;
  batchProgressEl.classList.remove('indeterminate');
  if (batchProgressFill) batchProgressFill.style.width = '0%';
}
function setBatchProgressPercent(pct) {
  if (!batchProgressEl || !batchProgressFill) return;
  batchProgressEl.classList.remove('indeterminate');
  const v = Math.max(0, Math.min(100, pct));
  batchProgressFill.style.width = `${v}%`;
}
function setBatchProgressIndeterminate() {
  if (!batchProgressEl || !batchProgressFill) return;
  batchProgressEl.classList.add('indeterminate');
  batchProgressFill.style.width = ''; // CSS 가 35% 로 잡고 슬라이딩 애니메이션
}

async function convert() {
  const source = sourceEditor.getValue();
  if (!source.trim()) {
    setStatus('변환할 내용을 입력하세요.');
    return;
  }

  convertBtn.disabled = true;
  copyBtn.disabled = true;
  setStatus('변환 중...');
  resultEditor.setValue('');
  clearHighlights();
  showDifficulty(null);
  showWarnings([]);
  // 비주얼 후크 (로직 변경 없음): 버튼 스피너 + 우측 패널 shimmer
  setBtnLoading(convertBtn, true, 'AI 변환 중...');
  showResultSkeleton();

  try {
    const resp = await fetch('/api/convert', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source, type: typeEl.value }),
    });
    const data = await resp.json();

    if (!resp.ok) {
      setStatus(`오류: ${data.error || resp.status}`);
      return;
    }

    resultEditor.setValue(data.converted || '');
    // 난이도/경고를 먼저 렌더 → 하이라이트에서 문제가 생겨도 영향 없도록 격리
    showDifficulty(data.difficulty);
    showWarnings(data.warnings);
    copyBtn.disabled = !data.converted;
    try {
      applyHighlights(data.mappings);
    } catch (e) {
      console.error('하이라이트 적용 실패:', e);
      currentMappings = Array.isArray(data.mappings) ? data.mappings : [];
    }
    setStatus(`완료 (변경 ${currentMappings.length}건)`);
  } catch (e) {
    setStatus(`요청 실패: ${e.message}`);
  } finally {
    convertBtn.disabled = false;
    // 비주얼 후크 해제
    setBtnLoading(convertBtn, false);
    hideResultSkeleton();
  }
}

// ---- Monaco 부트스트랩 ----
const MONACO_VS = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs';

// CDN에서 web worker를 cross-origin으로 직접 로드하면 실패(404/보안)하므로,
// 동일 출처 data: URL 프록시로 감싸 워커를 로드한다 (콘솔 에러 제거).
self.MonacoEnvironment = {
  getWorkerUrl() {
    const proxy = `self.MonacoEnvironment={baseUrl:'https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/'};importScripts('${MONACO_VS}/base/worker/workerMain.js');`;
    return `data:text/javascript;charset=utf-8,${encodeURIComponent(proxy)}`;
  },
};

require.config({
  paths: { vs: MONACO_VS },
});

require(['vs/editor/editor.main'], () => {
  const common = {
    automaticLayout: true,
    minimap: { enabled: false },
    fontSize: 13,
    scrollBeyondLastLine: false,
    wordWrap: 'on',
  };

  sourceEditor = monaco.editor.create($('source'), {
    ...common,
    value: '',
    language: langForType(),
  });

  resultEditor = monaco.editor.create($('result'), {
    ...common,
    value: '',
    language: langForType(),
    readOnly: true,
  });

  registerHover('sql');
  registerHover('xml');

  // 입력 유형 변경 시 양쪽 언어 전환
  typeEl.addEventListener('change', () => {
    const lang = langForType();
    monaco.editor.setModelLanguage(sourceEditor.getModel(), lang);
    monaco.editor.setModelLanguage(resultEditor.getModel(), lang);
  });

  convertBtn.disabled = false;
  setStatus('준비됨');
});

convertBtn.addEventListener('click', convert);

copyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(resultEditor.getValue());
    setStatus('복사됨');
  } catch {
    setStatus('복사 실패 (브라우저 권한 확인)');
  }
});

// ═══════════════════════════════════════════════════════════════
// 폴더 일괄 모드 (Step 7 UI) — 기존 단건 모드 코드/색칠과 완전 분리.
// 진입점: 헤더의 [단건] / [폴더 일괄] 토글.
// ═══════════════════════════════════════════════════════════════

const modeSingleBtn = $('modeSingle');
const modeBatchBtn = $('modeBatch');
const modeExplainBtn = $('modeExplain');
const singlePane = $('singleMode');
const batchPane = $('batchMode');
const explainPane = $('explainMode');

const folderInput = $('folderInput');
const batchFileCount = $('batchFileCount');
const batchConvertBtn = $('batchConvertBtn');
const batchDownloadBtn = $('batchDownloadBtn');
const batchStatusEl = $('batchStatus');
const batchSummaryEl = $('batchSummary');
const batchFilterEl = $('batchFilter');
const batchFilterSelect = $('batchFilterSelect');
const batchSortSelect = $('batchSortSelect');
const batchResultsBody = $('batchResultsBody');

let selectedFiles = []; // 변환 대상으로 필터된 File 객체 배열
let batchResults = null; // 서버 응답 { summary, files, report }

function setBatchStatus(msg) {
  batchStatusEl.textContent = msg || '';
}

function isTargetFile(name) {
  return /\.(sql|xml)$/i.test(name);
}

// 모드 토글. 단건으로 복귀 시 Monaco 가 hidden → visible 로 가면서
// layout 이 어긋날 수 있어 강제 재계산.
function setMode(mode) {
  const tabs = [
    { btn: modeSingleBtn,  pane: singlePane,  key: 'single'  },
    { btn: modeBatchBtn,   pane: batchPane,   key: 'batch'   },
    { btn: modeExplainBtn, pane: explainPane, key: 'explain' },
  ];
  for (const t of tabs) {
    const active = t.key === mode;
    t.btn.classList.toggle('active', active);
    t.btn.setAttribute('aria-selected', active ? 'true' : 'false');
    t.pane.hidden = !active;
  }
  // 단건 → Monaco layout 재계산 (display:none 해제 직후 사이즈 0 회피)
  if (mode === 'single') {
    requestAnimationFrame(() => {
      if (sourceEditor) sourceEditor.layout();
      if (resultEditor) resultEditor.layout();
    });
  }
}
modeSingleBtn.addEventListener('click', () => setMode('single'));
modeBatchBtn.addEventListener('click', () => setMode('batch'));
modeExplainBtn.addEventListener('click', () => setMode('explain'));

// 폴더 선택 → .sql/.xml 만 필터해서 카운트 표시. 본문은 변환 시점에 읽음.
folderInput.addEventListener('change', () => {
  const all = Array.from(folderInput.files || []);
  const targets = all.filter((f) => isTargetFile(f.webkitRelativePath || f.name));
  selectedFiles = targets;
  batchResults = null;
  batchDownloadBtn.disabled = true;
  batchSummaryEl.hidden = true;
  batchFilterEl.hidden = true;
  renderBatchResults();

  if (targets.length === 0) {
    batchFileCount.textContent =
      all.length === 0
        ? '폴더를 선택하세요 (.sql / .xml 만 처리)'
        : `폴더에 .sql/.xml 파일이 없습니다 (전체 ${all.length}개 중 0개 매칭)`;
    batchConvertBtn.disabled = true;
    return;
  }
  batchFileCount.textContent = `전체 ${all.length}개 중 변환 대상 ${targets.length}개 (.sql / .xml)`;
  batchConvertBtn.disabled = false;
  setBatchStatus('');
});

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('파일 읽기 실패'));
    reader.readAsText(file);
  });
}

async function runBatch() {
  if (selectedFiles.length === 0) return;
  batchConvertBtn.disabled = true;
  batchDownloadBtn.disabled = true;
  batchResults = null;
  batchSummaryEl.hidden = true;
  batchFilterEl.hidden = true;
  renderBatchResults();
  // 비주얼 후크: 버튼 스피너 + 진행 막대 (결정형 0%)
  setBtnLoading(batchConvertBtn, true, '변환 중...');
  showBatchProgress();
  setBatchProgressPercent(0);

  // 1) 클라이언트에서 파일 본문 읽기 (진행 표시)
  setBatchStatus(`파일 읽는 중... 0/${selectedFiles.length}`);
  const payloadFiles = [];
  for (let i = 0; i < selectedFiles.length; i++) {
    const f = selectedFiles[i];
    const filename = f.webkitRelativePath || f.name;
    try {
      const content = await readFileAsText(f);
      payloadFiles.push({ filename, content });
    } catch (e) {
      // 본문 읽기 실패는 빈 문자열로 보내 서버가 실패 처리하게 함 (결과 표에는 남음)
      payloadFiles.push({ filename, content: '' });
    }
    setBatchStatus(`파일 읽는 중... ${i + 1}/${selectedFiles.length}`);
    setBatchProgressPercent(((i + 1) / selectedFiles.length) * 100);
  }

  // 2) 서버 호출 (서버는 concurrency 3 으로 직렬화)
  setBatchStatus(`서버 변환 중... (${payloadFiles.length}개, 잠시 걸립니다)`);
  setBatchProgressIndeterminate(); // 서버 응답 시간은 알 수 없음 → 슬라이딩 띠
  try {
    const resp = await fetch('/api/convert-batch-upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ files: payloadFiles }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setBatchStatus(`오류: ${data.error || resp.status}`);
      batchConvertBtn.disabled = false;
      setBtnLoading(batchConvertBtn, false);
      hideBatchProgress();
      return;
    }
    batchResults = data;
    renderBatchResults();
    setBatchStatus(
      `완료 — 총 ${data.summary.total} · Easy ${data.summary.easy} · ` +
        `Medium ${data.summary.medium} · Hard ${data.summary.hard} · 실패 ${data.summary.failed}`
    );
    batchConvertBtn.disabled = false;
    batchDownloadBtn.disabled = false;
    setBtnLoading(batchConvertBtn, false);
    hideBatchProgress();
  } catch (e) {
    setBatchStatus(`요청 실패: ${e.message}`);
    batchConvertBtn.disabled = false;
    setBtnLoading(batchConvertBtn, false);
    hideBatchProgress();
  }
}

batchConvertBtn.addEventListener('click', runBatch);
batchFilterSelect.addEventListener('change', renderBatchResults);
batchSortSelect.addEventListener('change', renderBatchResults);

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

const DIFF_ORDER = { Easy: 1, Medium: 2, Hard: 3, Unknown: 4 };
const STATUS_ORDER = { ok: 1, review: 2, failed: 3 };

function sortFiles(files, key) {
  const arr = files.slice();
  arr.sort((a, b) => {
    if (key === 'name') return a.filename.localeCompare(b.filename);
    if (key === 'difficulty') {
      return (DIFF_ORDER[a.difficulty] || 99) - (DIFF_ORDER[b.difficulty] || 99);
    }
    if (key === 'status') {
      return (STATUS_ORDER[a.status] || 99) - (STATUS_ORDER[b.status] || 99);
    }
    if (key === 'warnings') {
      const aw = (a.warnings && a.warnings.length) || 0;
      const bw = (b.warnings && b.warnings.length) || 0;
      return bw - aw;
    }
    return 0;
  });
  return arr;
}

// 첫 렌더 감지용 — 새 batchResults 객체이면 카운터/행 stagger 애니메이션 발동,
// 같은 객체 재렌더(필터·정렬)면 즉시 표시.
let _lastAnimatedBatchResults = null;

function renderBatchResults() {
  // 결과 없으면 빈 상태 안내 + 차트 정리
  if (!batchResults) {
    batchResultsBody.innerHTML =
      '<tr class="empty-row"><td colspan="4">아직 변환 결과가 없습니다.</td></tr>';
    destroyBatchChart();
    _lastAnimatedBatchResults = null;
    return;
  }
  const { summary, files } = batchResults;
  batchSummaryEl.hidden = false;
  batchFilterEl.hidden = false;

  const isFirstRender = batchResults !== _lastAnimatedBatchResults;
  _lastAnimatedBatchResults = batchResults;

  // 첫 렌더에선 카운트업 + 도넛, 재렌더(필터·정렬)에선 즉시 표기 (차트 그대로 둠)
  if (isFirstRender) {
    animateCounter($('sumTotal'),  summary.total);
    animateCounter($('sumEasy'),   summary.easy);
    animateCounter($('sumMedium'), summary.medium);
    animateCounter($('sumHard'),   summary.hard);
    animateCounter($('sumFailed'), summary.failed);
    renderBatchChart(summary);
  } else {
    $('sumTotal').textContent  = summary.total;
    $('sumEasy').textContent   = summary.easy;
    $('sumMedium').textContent = summary.medium;
    $('sumHard').textContent   = summary.hard;
    $('sumFailed').textContent = summary.failed;
  }

  // 행 stagger fade-in 은 첫 렌더에만 (필터 클릭마다 깜빡거리지 않게)
  const resultsContainer = document.querySelector('.batch-results');
  if (resultsContainer) {
    resultsContainer.classList.toggle('first-render', isFirstRender);
    if (isFirstRender) {
      setTimeout(() => resultsContainer.classList.remove('first-render'), 900);
    }
  }

  const filter = batchFilterSelect.value;
  const sortKey = batchSortSelect.value;
  const filtered = filter === 'all' ? files : files.filter((f) => f.status === filter);
  const sorted = sortFiles(filtered, sortKey);

  if (sorted.length === 0) {
    batchResultsBody.innerHTML =
      '<tr class="empty-row"><td colspan="4">조건에 맞는 파일이 없습니다.</td></tr>';
    return;
  }

  // 행마다 inline animation-delay. 첫 렌더에서만 CSS animation 이 매칭되므로(.first-render),
  // 재렌더 시엔 이 style 이 있어도 무시됨.
  const stepMs = sorted.length > 0 ? Math.min(20, 500 / sorted.length) : 0;

  const rows = sorted.map((f, idx) => {
    const warnings = Array.isArray(f.warnings) ? f.warnings : [];
    const warnCount = warnings.length;
    const diff = f.difficulty || '-';
    const diffCell = diff === '-' ? '-' : `<span class="badge ${diff}">${diff}</span>`;
    const warnText = warnCount
      ? warnings.join('\n')
      : f.error
        ? `❌ ${f.error}`
        : '';
    const warnCellClass = warnCount || f.error ? 'warn-cell has-warn' : 'warn-cell';
    const warnDisplay = f.error ? `${warnCount} (err)` : `${warnCount}`;
    const delay = Math.round(stepMs * idx);
    return (
      `<tr class="row-${f.status}" style="animation-delay:${delay}ms">` +
      `<td class="cell-filename">${escapeHtml(f.filename)}</td>` +
      `<td>${diffCell}</td>` +
      `<td class="status-${f.status}">${f.status}</td>` +
      `<td class="${warnCellClass}" title="${escapeHtml(warnText)}">${warnDisplay}</td>` +
      `</tr>`
    );
  });
  batchResultsBody.innerHTML = rows.join('');
}

// 업로드된 파일들의 공통 최상위 폴더 — _review_report.md 를 같은 폴더에 두기 위함.
// 모든 경로가 'X/...' 로 시작하면 'X' 반환, 아니면 null.
function commonTopFolder(paths) {
  if (paths.length === 0) return null;
  let prefix = null;
  for (const p of paths) {
    const idx = p.indexOf('/');
    if (idx === -1) return null; // 루트 직속 파일이 있으면 공통 폴더 없음
    const top = p.slice(0, idx);
    if (prefix === null) prefix = top;
    else if (prefix !== top) return null;
  }
  return prefix;
}

batchDownloadBtn.addEventListener('click', async () => {
  if (!batchResults) return;
  if (typeof JSZip === 'undefined') {
    setBatchStatus('JSZip 로드 실패 (CDN 연결 확인)');
    return;
  }
  setBatchStatus('ZIP 패키징 중...');
  batchDownloadBtn.disabled = true;
  try {
    const zip = new JSZip();
    const successPaths = batchResults.files
      .filter((f) => typeof f.converted === 'string' && f.converted.length > 0)
      .map((f) => f.filename);
    const prefix = commonTopFolder(batchResults.files.map((f) => f.filename));

    // 변환된 파일 (실패 제외) — 원본 상대 경로 그대로 보존
    for (const f of batchResults.files) {
      if (f.status === 'failed') continue;
      if (typeof f.converted !== 'string' || f.converted.length === 0) continue;
      zip.file(f.filename, f.converted);
    }

    // 검토 리포트 — 공통 폴더가 있으면 그 안에, 없으면 루트
    const reportPath = prefix ? `${prefix}/_review_report.md` : '_review_report.md';
    zip.file(reportPath, batchResults.report || '');

    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const zipName = (prefix || 'sqlshift') + '-converted.zip';
    const a = document.createElement('a');
    a.href = url;
    a.download = zipName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    const skipped = batchResults.files.length - successPaths.length;
    setBatchStatus(
      `다운로드: ${zipName} (변환 파일 ${successPaths.length}개` +
        (skipped > 0 ? `, 실패 ${skipped}개 제외` : '') +
        ` + 리포트)`
    );
  } catch (e) {
    setBatchStatus(`ZIP 생성 실패: ${e.message}`);
  } finally {
    batchDownloadBtn.disabled = false;
  }
});

// ═══════════════════════════════════════════════════════════════
// EXPLAIN 해석 모드 (Step 8) — POST /api/explain 결과를 렌더링.
// 기존 단건/폴더 모드와 완전 분리.
// ═══════════════════════════════════════════════════════════════

const explainInput = $('explainInput');
const explainBtn = $('explainBtn');
const explainSampleBtn = $('explainSampleBtn');
const explainClearBtn = $('explainClearBtn');
const explainStatusEl = $('explainStatus');
const explainResultsEl = $('explainResults');
const explainInterpretationEl = $('explainInterpretation');
const explainIssuesEl = $('explainIssues');
const explainIssuesCountEl = $('explainIssuesCount');
const explainSuggestionsEl = $('explainSuggestions');
const explainSuggestionsCountEl = $('explainSuggestionsCount');

// 데모용 샘플 EXPLAIN (풀스캔 + filesort + 종속 서브쿼리 케이스)
const EXPLAIN_SAMPLE = `id | select_type | table | type | possible_keys | key  | rows   | Extra
 1 | SIMPLE      | emp   | ALL  | NULL          | NULL | 100000 | Using where`;

function setExplainStatus(msg) {
  explainStatusEl.textContent = msg || '';
}

function refreshExplainBtnState() {
  explainBtn.disabled = explainInput.value.trim() === '';
}

explainInput.addEventListener('input', refreshExplainBtnState);

explainSampleBtn.addEventListener('click', () => {
  explainInput.value = EXPLAIN_SAMPLE;
  refreshExplainBtnState();
  setExplainStatus('샘플 채움 — [해석] 클릭');
  explainInput.focus();
});

explainClearBtn.addEventListener('click', () => {
  explainInput.value = '';
  explainResultsEl.hidden = true;
  setExplainStatus('');
  refreshExplainBtnState();
});

const SEV_ORDER = { high: 1, medium: 2, low: 3 };
const SEV_LABEL = { high: 'HIGH', medium: 'MEDIUM', low: 'LOW' };

function renderExplain(data) {
  // 해석
  if (data.interpretation && data.interpretation.trim()) {
    explainInterpretationEl.textContent = data.interpretation;
    explainInterpretationEl.classList.remove('explain-empty');
  } else {
    explainInterpretationEl.textContent = '(해석 없음)';
    explainInterpretationEl.classList.add('explain-empty');
  }

  // 문제점 — high → medium → low 순으로 정렬
  const issues = Array.isArray(data.issues) ? data.issues.slice() : [];
  issues.sort((a, b) => (SEV_ORDER[a.severity] || 9) - (SEV_ORDER[b.severity] || 9));
  explainIssuesCountEl.textContent = issues.length ? `(${issues.length}건)` : '';
  if (issues.length === 0) {
    explainIssuesEl.innerHTML =
      '<li class="explain-empty" style="background:transparent;border-left:none;padding:6px 0;">감지된 문제점이 없습니다.</li>';
  } else {
    explainIssuesEl.innerHTML = issues
      .map((it) => {
        const sev = SEV_ORDER[it.severity] ? it.severity : 'low';
        const label = SEV_LABEL[sev];
        const typeStr = it.type ? `<span class="issue-table">${escapeHtml(it.type)}</span>` : '';
        const tableStr = it.table
          ? `<span class="issue-table">${escapeHtml(it.table)}</span>`
          : '';
        return (
          `<li class="sev-${sev}">` +
          `<span class="sev-badge ${sev}">${label}</span>` +
          `<span>${typeStr}${tableStr ? ' ' + tableStr : ''}</span>` +
          `<span class="issue-detail">${escapeHtml(it.detail || '')}</span>` +
          `</li>`
        );
      })
      .join('');
  }

  // 튜닝 제안
  const sugs = Array.isArray(data.suggestions) ? data.suggestions : [];
  explainSuggestionsCountEl.textContent = sugs.length ? `(${sugs.length}건)` : '';
  if (sugs.length === 0) {
    explainSuggestionsEl.innerHTML =
      '<li class="explain-empty" style="border-bottom:none;padding-left:10px;">제안 없음.</li>';
  } else {
    explainSuggestionsEl.innerHTML = sugs
      .map((s) => `<li>${escapeHtml(s)}</li>`)
      .join('');
  }

  explainResultsEl.hidden = false;
}

async function runExplain() {
  const plan = explainInput.value.trim();
  if (!plan) return;

  explainBtn.disabled = true;
  setExplainStatus('해석 중...');
  explainResultsEl.hidden = true;
  // 비주얼 후크: 버튼 스피너 + 텍스트 "분석 중..."
  setBtnLoading(explainBtn, true, '분석 중...');

  try {
    const resp = await fetch('/api/explain', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ plan }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setExplainStatus(`오류: ${data.error || resp.status}`);
      return;
    }
    renderExplain(data);
    const issueCount = Array.isArray(data.issues) ? data.issues.length : 0;
    const sugCount = Array.isArray(data.suggestions) ? data.suggestions.length : 0;
    setExplainStatus(`완료 — 문제점 ${issueCount}건 · 제안 ${sugCount}건`);
  } catch (e) {
    setExplainStatus(`요청 실패: ${e.message}`);
  } finally {
    setBtnLoading(explainBtn, false);
    refreshExplainBtnState();
  }
}

explainBtn.addEventListener('click', runExplain);
// Cmd/Ctrl + Enter 단축키
explainInput.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    if (!explainBtn.disabled) runExplain();
  }
});
