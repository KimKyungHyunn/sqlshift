// SQLShift UI (Step 5) — Monaco Editor + mappings(srcText/dstText) 기반 양쪽 동시 색칠 + 호버 툴팁.
// 하이라이트 위치는 LLM의 offset 숫자가 아니라 모델 안에서 텍스트를 직접 indexOf로 찾아 계산한다.

const $ = (id) => document.getElementById(id);

const typeEl = $('type');
const convertBtn = $('convertBtn');
const copyBtn = $('copyBtn');
const statusEl = $('status');
const difficultyOffEl = $('difficultyOff');
const difficultyOnEl  = $('difficultyOn');
const warnCountOffEl  = $('warnCountOff');
const warnCountOnEl   = $('warnCountOn');
const warningsBoxOff  = $('warningsBoxOff');
const warningsBoxOn   = $('warningsBoxOn');
const warningsOffEl   = $('warningsOff');
const warningsOnEl    = $('warningsOn');
const hlStyleEl = $('hl-styles');
const batchSkillToggle  = $('batchSkillToggle');  // 3단계 사용자 룰 토글 (폴더 모드에서만 유효)

const LINE_FALLBACK_THRESHOLD = 20; // mapping이 이보다 많으면 라인 단위 폴백

let sourceEditor = null;
let resultEditorOff = null; // 룰 OFF 결과 — 하이라이트/매핑 없음
let resultEditorOn  = null; // 룰 ON 결과 — 하이라이트/매핑 적용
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

function showDifficulty(level, lane /* 'off' | 'on' */) {
  const el = lane === 'off' ? difficultyOffEl : difficultyOnEl;
  if (!el) return;
  if (!level) { el.hidden = true; return; }
  el.hidden = false;
  el.textContent = `난이도: ${level}`;
  el.className = `badge ${level}`;
}

function showWarnings(warnings, lane /* 'off' | 'on' */) {
  const box = lane === 'off' ? warningsBoxOff : warningsBoxOn;
  const list = lane === 'off' ? warningsOffEl : warningsOnEl;
  const count = lane === 'off' ? warnCountOffEl : warnCountOnEl;
  if (!box || !list) return;
  list.innerHTML = '';
  const n = (warnings && warnings.length) || 0;
  if (count) {
    if (n > 0) { count.hidden = false; count.textContent = `⚠ ${n}`; }
    else count.hidden = true;
  }
  if (n === 0) { box.hidden = true; return; }
  box.hidden = false;
  for (const w of warnings) {
    const li = document.createElement('li');
    li.textContent = w;
    list.appendChild(li);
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
  if (resultEditorOn) dstDecorations = resultEditorOn.deltaDecorations(dstDecorations, []);
}

function applyHighlights(mappings) {
  currentMappings = Array.isArray(mappings) ? mappings : [];
  const lineFallback = currentMappings.length > LINE_FALLBACK_THRESHOLD;
  const srcModel = sourceEditor.getModel();
  const dstModel = resultEditorOn.getModel();
  // 양쪽 모델에서 텍스트를 직접 찾아 실제 범위를 해소 → 호버도 같은 범위를 재사용
  srcRanges = resolveRanges(srcModel, currentMappings, 'src');
  dstRanges = resolveRanges(dstModel, currentMappings, 'dst');
  srcDecorations = sourceEditor.deltaDecorations(
    srcDecorations,
    buildDecorations(srcModel, srcRanges, lineFallback)
  );
  dstDecorations = resultEditorOn.deltaDecorations(
    dstDecorations,
    buildDecorations(dstModel, dstRanges, lineFallback)
  );
}

// 모델 + 위치에서 해당 mapping의 note를 찾는다 (호버 툴팁용).
// 데코레이션과 동일하게 해소된 범위(srcRanges/dstRanges)를 그대로 사용한다.
function mappingNoteAt(model, position) {
  // 단건 모드의 모델일 때만 응답. 폴더 비교 모달은 자체 hover provider 를 따로 등록함
  // (이 가드 없으면 모달 hover 시 단건 모드의 stale dstRanges 와 우연 매칭 가능).
  if (!sourceEditor || !resultEditorOn) return null;
  const srcModel = sourceEditor.getModel();
  const dstModel = resultEditorOn.getModel();
  if (model !== srcModel && model !== dstModel) return null;
  const offset = model.getOffsetAt(position);
  const isSource = model === srcModel;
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

// OFF/ON 각각의 skeleton + stage 를 함께 다루는 헬퍼.
const resultSkeletonElOff = document.getElementById('resultSkeletonOff');
const resultSkeletonElOn  = document.getElementById('resultSkeletonOn');
const resultStageElOff = resultSkeletonElOff ? resultSkeletonElOff.closest('.editor-stage') : null;
const resultStageElOn  = resultSkeletonElOn  ? resultSkeletonElOn.closest('.editor-stage')  : null;
const RESULT_ENTER_MS = 700;
function showResultSkeleton(lane) {
  if (!lane || lane === 'off') { if (resultSkeletonElOff) resultSkeletonElOff.hidden = false; }
  if (!lane || lane === 'on')  { if (resultSkeletonElOn)  resultSkeletonElOn.hidden  = false; }
}
function _hideOne(skelEl, stageEl) {
  if (!skelEl) return;
  if (skelEl.hidden) return;
  skelEl.hidden = true;
  if (stageEl) stageEl.classList.remove('result-entering');
  void document.body.offsetWidth;
  if (stageEl) stageEl.classList.add('result-entering');
  setTimeout(() => { if (stageEl) stageEl.classList.remove('result-entering'); }, RESULT_ENTER_MS);
}
function hideResultSkeleton(lane) {
  if (!lane || lane === 'off') _hideOne(resultSkeletonElOff, resultStageElOff);
  if (!lane || lane === 'on')  _hideOne(resultSkeletonElOn,  resultStageElOn);
  // 전역 body 클래스 (하이라이트 fade-in 트리거) — 한 번만
  if (!lane || lane === 'on') {
    document.body.classList.remove('results-entering');
    void document.body.offsetWidth;
    document.body.classList.add('results-entering');
    setTimeout(() => document.body.classList.remove('results-entering'), RESULT_ENTER_MS);
  }
}

// ─────────────────────────────────────────────────────────────
// 변환 결과 타이핑 연출 (단건 모드 · 비주얼 5단계)
// 받아온 converted 문자열을 점진적으로 setValue 하는 연출.
// 색칠/매핑 위치 로직(applyHighlights/resolveRanges/deltaDecorations)은 변경 없음.
// 타이핑 완료 후 평소처럼 호출 → resolveRanges 가 indexOf 로 찾는 텍스트가 완전 동일.
// prefers-reduced-motion 이면 즉시 표시.
// ─────────────────────────────────────────────────────────────
function prefersReducedMotion() {
  return !!(
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function typeOutTo(editor, fullText) {
  return new Promise((resolve) => {
    if (!fullText || prefersReducedMotion()) {
      editor.setValue(fullText || '');
      resolve();
      return;
    }

    const totalLen = fullText.length;
    // 600~1400ms 사이로 길이 적응 (짧은 SQL 도 의도성 있게, 긴 SQL 도 상한)
    const targetMs = Math.min(1400, Math.max(600, totalLen * 8));
    const tickMs = 30;
    const totalTicks = Math.ceil(targetMs / tickMs);
    const charsPerTick = Math.max(1, Math.ceil(totalLen / totalTicks));

    const startMs = performance.now();
    let pos = 0;

    function tick() {
      pos = Math.min(totalLen, pos + charsPerTick);
      if (pos < totalLen) {
        // 커서 ▌ ↔ ' '(공백) 토글 (250ms). 너비 유지로 텍스트 흔들림 방지.
        const elapsed = performance.now() - startMs;
        const cursorOn = Math.floor(elapsed / 250) % 2 === 0;
        editor.setValue(fullText.slice(0, pos) + (cursorOn ? '▌' : ' '));
        setTimeout(tick, tickMs);
      } else {
        // 최종: 깨끗한 텍스트 → applyHighlights 의 indexOf 가 정확히 매칭
        editor.setValue(fullText);
        resolve();
      }
    }
    tick();
  });
}

// 변환 중 우측 패널 외곽 네온 펄스 토글 (CSS 의 .editor-stage.processing::after)
function setEditorPulse(on) {
  if (resultStageElOff) resultStageElOff.classList.toggle('processing', !!on);
  if (resultStageElOn)  resultStageElOn.classList.toggle('processing', !!on);
}

// 새로 생긴 hl-* span 들의 fade-in 재발동.
// (typeOutTo 동안 1s+ 흘러 hideResultSkeleton 에서 켰던 results-entering 이미 해제됨)
function triggerHighlightFadeIn() {
  document.body.classList.remove('results-entering');
  void document.body.offsetWidth;
  document.body.classList.add('results-entering');
  setTimeout(() => document.body.classList.remove('results-entering'), 600);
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

// ═══════════════════════════════════════════════════════════════
// 변환 파이프라인 시각화 띠 (순수 표시 레이어 — 변환 로직/Provider/색칠과 무관).
// 입력 → 서버 → 프롬프트 빌드 → Claude AI → 파싱 → 결과 6단계를 toolbar 아래 한 줄로.
// 평소 idle(흐림). 변환 시 0→1→2 순차 점등 후 Claude AI(3)에서 "실제 응답 도착(gate)"
// 까지 머무름 → 응답 오면 파싱(4)→결과(5) 마저 점등하고 완료. 실시간이 아닌 연출.
// prefers-reduced-motion 이면 점등 없이 단계 표시만.
// ═══════════════════════════════════════════════════════════════
const PIPE_LABELS = ['입력', '서버', '프롬프트 빌드', 'Claude AI', '파싱', '결과'];
const PIPE_RULE_INDEX = 2; // '+사용자 룰' 뱃지가 붙는 단계 (프롬프트 빌드)
const PIPE_ICONS = [
  // 입력 (문서)
  '<svg viewBox="0 0 16 16"><path d="M4 2h6l3.5 3.5V13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"/><path d="M10 2v3.5h3.5"/></svg>',
  // 서버 (랙 2단)
  '<svg viewBox="0 0 16 16"><rect x="2.5" y="3" width="11" height="4.2" rx="1"/><rect x="2.5" y="8.8" width="11" height="4.2" rx="1"/><path d="M5 5.1h.01M5 10.9h.01"/></svg>',
  // 프롬프트 빌드 (코드 브래킷)
  '<svg viewBox="0 0 16 16"><path d="M6.2 3C4.7 3 5 5.3 4.5 6.6 4.2 7.5 3 8 3 8s1.2.5 1.5 1.4C5 10.7 4.7 13 6.2 13"/><path d="M9.8 3c1.5 0 1.2 2.3 1.7 3.6.3.9 1.5 1.4 1.5 1.4s-1.2.5-1.5 1.4C11 10.7 11.3 13 9.8 13"/></svg>',
  // Claude AI (스파클)
  '<svg viewBox="0 0 16 16"><path d="M8 1.6l1.5 4.3 4.3 1.5-4.3 1.5L8 13.2l-1.5-4.3L2.2 7.4l4.3-1.5z"/></svg>',
  // 파싱 (구조화 리스트)
  '<svg viewBox="0 0 16 16"><path d="M6 4.2h7.5M6 8h7.5M6 11.8h7.5"/><path d="M2.8 4.2h.01M2.8 8h.01M2.8 11.8h.01"/></svg>',
  // 결과 (체크 원)
  '<svg viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/><path d="M5.3 8.2l1.9 1.9 3.5-4"/></svg>',
];

// 완료 단계에 또렷하게 보일 체크 마크 (굵은 stroke — 빔프로젝터 가독성)
const PIPE_CHECK_SVG =
  '<svg viewBox="0 0 16 16" class="pipe-check-ico"><path d="M3.5 8.4l3 3 6-6.8"/></svg>';

// host 엘리먼트에 6단계 + 5개 화살표 DOM 을 만들어 채운다.
// { steps: <li>[], arrows: <li>[] } 반환 (arrows[j] = step j ↔ step j+1 사이).
function buildPipeline(host) {
  if (!host) return null;
  host.innerHTML = '';
  const ol = document.createElement('ol');
  ol.className = 'pipe-steps';
  const stepEls = [];
  const arrowEls = [];
  PIPE_LABELS.forEach((label, i) => {
    if (i > 0) {
      const arrow = document.createElement('li');
      arrow.className = 'pipe-arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.innerHTML =
        '<svg viewBox="0 0 28 16" class="pipe-arrow-ico"><path d="M2 8h20M18 4l5 4-5 4"/></svg>';
      ol.appendChild(arrow);
      arrowEls.push(arrow);
    }
    const li = document.createElement('li');
    li.className = 'pipe-step';
    li.dataset.step = String(i);
    li.innerHTML =
      `<span class="pipe-ico">${PIPE_ICONS[i]}</span>` +
      `<span class="pipe-label">${label}</span>` +
      (i === PIPE_RULE_INDEX ? '<span class="pipe-rule-badge">+사용자 룰</span>' : '') +
      `<span class="pipe-check" aria-hidden="true">${PIPE_CHECK_SVG}</span>`;
    ol.appendChild(li);
    stepEls.push(li);
  });
  host.appendChild(ol);
  return { steps: stepEls, arrows: arrowEls };
}

// 점등 연출 컨트롤러. begin() 시작, responded() 로 응답 도착 신호, abort() 로 즉시 idle.
function makePipeline(host) {
  const built = buildPipeline(host);
  const noop = { begin() {}, responded() {}, abort() {}, setRule() {} };
  if (!built) return noop;
  const { steps, arrows } = built;

  let runId = 0;        // 새 begin/abort 마다 증가 → 이전 비동기 시퀀스 무효화
  let gateResolve = null; // 응답 도착 시 resolve 되는 게이트

  const sleep = (ms, id) =>
    new Promise((r) => setTimeout(() => r(id === runId), ms)); // 유효한 run 이면 true
  const clearAll = () => {
    steps.forEach((s) => s.classList.remove('is-active', 'is-done'));
    arrows.forEach((a) => a.classList.remove('is-flow'));
  };
  // 현재 단계 i 까지 도달 → 그 앞의 화살표(0..i-1)를 네이비로 "흐르게"
  const flowArrowsTo = (i) =>
    arrows.forEach((a, j) => a.classList.toggle('is-flow', j < i));
  const mark = (i, cls) => {
    const s = steps[i];
    if (!s) return;
    s.classList.remove('is-active', 'is-done');
    if (cls) s.classList.add(cls);
    if (cls === 'is-active') flowArrowsTo(i);
  };

  async function begin() {
    const id = ++runId;
    clearAll();
    const gate = new Promise((res) => { gateResolve = res; });

    if (prefersReducedMotion()) return; // 점등 없이 단계 표시만

    // 0→1→2 순차 점등 (각 단계 done 으로 넘기며 진행)
    for (let i = 0; i <= 2; i++) {
      if (id !== runId) return;
      if (i > 0) mark(i - 1, 'is-done');
      mark(i, 'is-active');
      if (!(await sleep(i === 2 ? 480 : 400, id))) return;
    }
    if (id !== runId) return;
    mark(2, 'is-done');
    mark(3, 'is-active'); // Claude AI — 가장 오래 머무는 단계

    // 실제 응답 도착(gate) 또는 최소 체류 700ms 중 더 늦은 쪽까지 대기.
    // (응답이 빨라도 Claude 단계가 최소한 보이고, 늦으면 그만큼 더 머무름)
    await Promise.all([gate, sleep(700, id)]);
    if (id !== runId) return;

    mark(3, 'is-done');
    mark(4, 'is-active'); // 파싱
    if (!(await sleep(420, id))) return;
    mark(4, 'is-done');
    mark(5, 'is-active'); // 결과
    if (!(await sleep(420, id))) return;
    mark(5, 'is-done');
    // 완료 상태(전 단계 체크)를 그대로 유지 — idle 복귀 안 함.
    // 초기화는 다음 begin() 의 clearAll() 또는 실패 시 abort() 에서만.
  }

  function responded() {
    if (gateResolve) { gateResolve(); gateResolve = null; }
  }
  function abort() {
    runId++; // 진행 중 시퀀스 무효화
    if (gateResolve) { gateResolve(); gateResolve = null; }
    clearAll();
  }
  // '+사용자 룰' 뱃지 표시 토글 (host 에 rule-on 클래스)
  function setRule(on) { host.classList.toggle('rule-on', !!on); }

  return { begin, responded, abort, setRule };
}

const singlePipe = makePipeline(document.getElementById('pipeSingle'));
const batchPipe = makePipeline(document.getElementById('pipeBatch'));
const explainPipe = makePipeline(document.getElementById('pipeExplain')); // 사용자 룰 없음 → 뱃지 안 켬

// 폴더 모드만 사용자 룰 토글이 살아있음. 단건은 항상 OFF/ON 둘 다 호출.
function syncBatchPipeRule() {
  batchPipe.setRule(!!(batchSkillToggle && batchSkillToggle.checked));
}
if (batchSkillToggle) batchSkillToggle.addEventListener('change', syncBatchPipeRule);
syncBatchPipeRule();
singlePipe.setRule(true); // 단건은 항상 ON 결과를 포함 → 뱃지 상시 표시


async function fetchConvert(source, applySkill) {
  const resp = await fetch('/api/convert', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ source, type: typeEl.value, applySkill }),
  });
  const data = await resp.json();
  return { ok: resp.ok, status: resp.status, data };
}

async function convert() {
  const source = sourceEditor.getValue();
  if (!source.trim()) {
    setStatus('변환할 내용을 입력하세요.');
    return;
  }

  convertBtn.disabled = true;
  copyBtn.disabled = true;
  setStatus('OFF/ON 동시 변환 중...');
  resultEditorOff.setValue('');
  resultEditorOn.setValue('');
  clearHighlights();
  showDifficulty(null, 'off'); showDifficulty(null, 'on');
  showWarnings([], 'off');     showWarnings([], 'on');
  setBtnLoading(convertBtn, true, 'OFF/ON 동시 변환 중...');
  showResultSkeleton();
  setEditorPulse(true);
  singlePipe.begin();

  // OFF/ON 을 병렬 호출. allSettled 로 한쪽 실패해도 다른 쪽은 표시.
  const [offRes, onRes] = await Promise.allSettled([
    fetchConvert(source, false),
    fetchConvert(source, true),
  ]);

  // OFF 결과 렌더
  if (offRes.status === 'fulfilled' && offRes.value.ok) {
    const d = offRes.value.data;
    hideResultSkeleton('off');
    showDifficulty(d.difficulty, 'off');
    showWarnings(d.warnings || [], 'off');
    await typeOutTo(resultEditorOff, d.converted || '');
  } else {
    hideResultSkeleton('off');
    const errMsg = offRes.status === 'fulfilled'
      ? `[OFF 오류] ${offRes.value.data.error || offRes.value.status}`
      : `[OFF 요청 실패] ${offRes.reason.message}`;
    resultEditorOff.setValue(errMsg);
  }

  // ON 결과 렌더 (+ 하이라이트)
  let mappingCount = 0;
  if (onRes.status === 'fulfilled' && onRes.value.ok) {
    const d = onRes.value.data;
    singlePipe.responded();
    hideResultSkeleton('on');
    showDifficulty(d.difficulty, 'on');
    showWarnings(d.warnings || [], 'on');
    copyBtn.disabled = !d.converted;
    await typeOutTo(resultEditorOn, d.converted || '');
    try {
      applyHighlights(d.mappings);
    } catch (e) {
      console.error('하이라이트 적용 실패:', e);
      currentMappings = Array.isArray(d.mappings) ? d.mappings : [];
    }
    triggerHighlightFadeIn();
    mappingCount = currentMappings.length;
  } else {
    singlePipe.abort();
    hideResultSkeleton('on');
    const errMsg = onRes.status === 'fulfilled'
      ? `[ON 오류] ${onRes.value.data.error || onRes.value.status}`
      : `[ON 요청 실패] ${onRes.reason.message}`;
    resultEditorOn.setValue(errMsg);
  }

  // 상태 문구
  const offOk = offRes.status === 'fulfilled' && offRes.value.ok;
  const onOk  = onRes.status === 'fulfilled' && onRes.value.ok;
  if (offOk && onOk) setStatus(`완료 — OFF/ON 비교 (ON 매핑 ${mappingCount}건)`);
  else if (onOk)     setStatus(`ON 완료 · OFF 실패`);
  else if (offOk)    setStatus(`OFF 완료 · ON 실패`);
  else               setStatus(`OFF/ON 모두 실패`);

  convertBtn.disabled = false;
  setBtnLoading(convertBtn, false);
  setEditorPulse(false);
}

// ---- Monaco 부트스트랩 (로컬 서빙 — CDN 차단망 대비) ----
// CDN → /vendor/monaco/vs (server/index.js 가 node_modules/monaco-editor/min/vs 서빙).
const MONACO_VS = '/vendor/monaco/vs';

// 동일 출처(same-origin)라 CDN 우회용 data: 프록시가 더는 필요 없음 —
// worker(workerMain.js)를 로컬 경로로 직접 로드. 절대 경로(location.origin)로 지정해
// data:/blob 컨텍스트에서도 안전하게 해석되게 함.
self.MonacoEnvironment = {
  getWorkerUrl() {
    return `${location.origin}${MONACO_VS}/base/worker/workerMain.js`;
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

  resultEditorOff = monaco.editor.create($('resultOff'), {
    ...common,
    value: '',
    language: langForType(),
    readOnly: true,
  });
  resultEditorOn = monaco.editor.create($('resultOn'), {
    ...common,
    value: '',
    language: langForType(),
    readOnly: true,
  });

  registerHover('sql');
  registerHover('xml');

  // 입력 유형 변경 시 세 에디터 모두 언어 전환
  typeEl.addEventListener('change', () => {
    const lang = langForType();
    monaco.editor.setModelLanguage(sourceEditor.getModel(), lang);
    monaco.editor.setModelLanguage(resultEditorOff.getModel(), lang);
    monaco.editor.setModelLanguage(resultEditorOn.getModel(), lang);
  });

  convertBtn.disabled = false;
  setStatus('준비됨');
});

convertBtn.addEventListener('click', convert);

copyBtn.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(resultEditorOn.getValue());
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
const modeKnowhowBtn = $('modeKnowhow');
const singlePane = $('singleMode');
const batchPane = $('batchMode');
const explainPane = $('explainMode');
const knowhowPane = $('knowhowMode');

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
let lastUploadedSources = Object.create(null); // filename → 원본 문자열 (모달 좌측 패널용)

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
    { btn: modeKnowhowBtn, pane: knowhowPane, key: 'knowhow' },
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
      if (resultEditorOff) resultEditorOff.layout();
      if (resultEditorOn) resultEditorOn.layout();
    });
  }
}
modeSingleBtn.addEventListener('click', () => setMode('single'));
modeBatchBtn.addEventListener('click', () => setMode('batch'));
modeExplainBtn.addEventListener('click', () => setMode('explain'));
modeKnowhowBtn.addEventListener('click', () => {
  setMode('knowhow');
  // 첫 진입 시에만 fetch (캐시). 데모 중 KNOWHOW.md 수정 후 다시 보려면 새로고침.
  if (!knowhowLoaded) loadKnowhow();
});

// 폴더 선택 → .sql/.xml 만 필터해서 카운트 표시. 본문은 변환 시점에 읽음.
folderInput.addEventListener('change', () => {
  const all = Array.from(folderInput.files || []);
  const targets = all.filter((f) => isTargetFile(f.webkitRelativePath || f.name));
  selectedFiles = targets;
  batchResults = null;
  batchDownloadBtn.disabled = true;
  batchSummaryEl.hidden = true;
  batchFilterEl.hidden = true;
  setBatchStatus(''); // 이전 "완료 — 총 N…" 상태 텍스트 리셋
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
  setBatchStatus(''); // 재변환 시작 시 이전 결과 요약 텍스트 리셋
  renderBatchResults();
  // 비주얼 후크: 버튼 스피너 + 진행 막대 (결정형 0% → 무결정형 슬라이딩)
  setBtnLoading(batchConvertBtn, true, '변환 중...');
  showBatchProgress();
  setBatchProgressPercent(0);
  // 파이프라인 띠 점등 연출 시작 (진행 막대와 별개의 표시 레이어)
  syncBatchPipeRule();
  batchPipe.begin();

  // 1) 클라이언트에서 파일 본문 읽기 (진행 표시) + 모달 비교용으로 원본 보관
  setBatchStatus(`파일 읽는 중... 0/${selectedFiles.length}`);
  const payloadFiles = [];
  lastUploadedSources = Object.create(null);
  for (let i = 0; i < selectedFiles.length; i++) {
    const f = selectedFiles[i];
    const filename = f.webkitRelativePath || f.name;
    try {
      const content = await readFileAsText(f);
      payloadFiles.push({ filename, content });
      lastUploadedSources[filename] = content;
    } catch (e) {
      // 본문 읽기 실패는 빈 문자열로 보내 서버가 실패 처리하게 함 (결과 표에는 남음)
      payloadFiles.push({ filename, content: '' });
      lastUploadedSources[filename] = '';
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
      body: JSON.stringify({
        files: payloadFiles,
        applySkill: !!(batchSkillToggle && batchSkillToggle.checked), // 3단계 사용자 룰 토글
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      batchPipe.abort(); // 실패 → 띠 idle 복귀
      setBatchStatus(`오류: ${data.error || resp.status}`);
      batchConvertBtn.disabled = false;
      setBtnLoading(batchConvertBtn, false);
      hideBatchProgress();
      return;
    }
    // 실제 응답 도착 → 남은 단계(파싱→결과) 마저 점등
    batchPipe.responded();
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
    batchPipe.abort(); // 네트워크/예외 → 띠 idle 복귀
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
  // 결과 없으면 빈 상태 안내 + 차트 정리 + 요약 숫자 리셋
  // (폴더 재선택·재변환 시 batchResults=null 로 이 경로를 타므로 이전 결과 잔상이 여기서 제거됨)
  if (!batchResults) {
    batchResultsBody.innerHTML =
      '<tr class="empty-row"><td colspan="4">아직 변환 결과가 없습니다.</td></tr>';
    destroyBatchChart();
    // 요약 카드 숫자 + 도넛 중앙 숫자 → 0 (이전 총/Easy/Medium/Hard/실패 잔상 제거)
    ['sumTotal', 'sumEasy', 'sumMedium', 'sumHard', 'sumFailed'].forEach((id) => {
      const el = $(id);
      if (el) el.textContent = '0';
    });
    const centerNum = document.getElementById('chartTotalNum');
    if (centerNum) centerNum.textContent = '0';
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
      `<tr class="row-${f.status}" data-filename="${escapeHtml(f.filename)}" style="animation-delay:${delay}ms">` +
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
const explainSkeletonEl = $('explainSkeleton'); // 해석 중 shimmer 스켈레톤
const explainOutputEl = document.querySelector('.explain-output'); // 외곽 네온 펄스 대상 (단건 .editor-stage 와 동일 처리)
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
  // 비주얼 후크 (단건/폴더와 일관): 버튼 스피너 + 결과 칸 스켈레톤 + 파이프라인 띠 점등.
  // EXPLAIN 은 사용자 룰 주입이 없어 explainPipe 에 setRule 을 호출하지 않음 → '+사용자 룰' 뱃지 미표시.
  setBtnLoading(explainBtn, true, '해석 중...');
  if (explainSkeletonEl) explainSkeletonEl.hidden = false;
  if (explainOutputEl) explainOutputEl.classList.add('processing'); // 우측 영역 외곽 네온 펄스 ON
  explainPipe.begin();

  try {
    const resp = await fetch('/api/explain', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ plan }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      explainPipe.abort(); // 실패 → 띠 idle 복귀
      setExplainStatus(`오류: ${data.error || resp.status}`);
      return;
    }
    // 응답 도착 → 파이프라인 마무리 단계 점등 + 펄스 OFF + 스켈레톤 내리고 결과 렌더 (등장 애니메이션 재사용)
    explainPipe.responded();
    if (explainOutputEl) explainOutputEl.classList.remove('processing');
    if (explainSkeletonEl) explainSkeletonEl.hidden = true;
    renderExplain(data);
    const issueCount = Array.isArray(data.issues) ? data.issues.length : 0;
    const sugCount = Array.isArray(data.suggestions) ? data.suggestions.length : 0;
    setExplainStatus(`완료 — 문제점 ${issueCount}건 · 제안 ${sugCount}건`);
  } catch (e) {
    explainPipe.abort(); // 네트워크/예외 → 띠 idle 복귀
    setExplainStatus(`요청 실패: ${e.message}`);
  } finally {
    if (explainSkeletonEl) explainSkeletonEl.hidden = true; // 가드 (성공 경로에선 이미 숨김)
    if (explainOutputEl) explainOutputEl.classList.remove('processing'); // 펄스 OFF (실패/예외 포함 모든 경로)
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

// ═══════════════════════════════════════════════════════════════
// 폴더 모드: 행 클릭 → 좌우 비교 모달
// 색칠 위치 계산은 단건 모드와 동일한 resolveRanges / buildDecorations 를 그대로 재사용.
// 모달 전용 hover provider 만 별도로 등록·dispose 해서 단건 모드와 충돌 없음.
// ═══════════════════════════════════════════════════════════════

const compareModalEl            = document.getElementById('compareModal');
const compareModalCloseBtn      = document.getElementById('compareModalClose');
const compareModalOverlayEl     = compareModalEl ? compareModalEl.querySelector('.modal-overlay') : null;
const compareModalFilenameEl    = document.getElementById('compareModalFilename');
const compareModalDifficultyEl  = document.getElementById('compareModalDifficulty');
const compareModalStatusEl      = document.getElementById('compareModalStatus');
const compareSrcEditorEl        = document.getElementById('compareSrcEditor');
const compareDstEditorEl        = document.getElementById('compareDstEditor');
const compareModalWarningsEl    = document.getElementById('compareModalWarnings');
const compareModalWarningsListEl= document.getElementById('compareModalWarningsList');

// Monaco 인스턴스는 처음 열 때 1회 생성, 이후 재사용 (DOM 컨테이너 유지로 layout 비용 절약).
let compareSrcEditor = null;
let compareDstEditor = null;
let compareSrcDecorations = [];
let compareDstDecorations = [];
let compareHoverDisposables = [];

function disposeCompareHovers() {
  for (const d of compareHoverDisposables) {
    try { d.dispose(); } catch (_) { /* ignore */ }
  }
  compareHoverDisposables = [];
}

function openCompareModal(file, sourceText) {
  if (!compareModalEl) return;
  if (typeof monaco === 'undefined') {
    console.warn('[SQLShift] Monaco 미로드 — 비교 모달 표시 불가');
    return;
  }

  // 제목 / 난이도 뱃지 / 상태
  compareModalFilenameEl.textContent = file.filename;
  if (file.difficulty) {
    compareModalDifficultyEl.textContent = `난이도: ${file.difficulty}`;
    compareModalDifficultyEl.className = `badge ${file.difficulty}`;
    compareModalDifficultyEl.hidden = false;
  } else {
    compareModalDifficultyEl.hidden = true;
  }
  compareModalStatusEl.textContent = file.status || '-';
  compareModalStatusEl.className = `modal-status status-${file.status || 'failed'}`;

  // 경고 + 에러
  const warnings = Array.isArray(file.warnings) ? file.warnings : [];
  if (warnings.length === 0 && !file.error) {
    compareModalWarningsEl.hidden = true;
  } else {
    compareModalWarningsListEl.innerHTML = '';
    if (file.error) {
      const li = document.createElement('li');
      li.textContent = `❌ ${file.error}`;
      compareModalWarningsListEl.appendChild(li);
    }
    for (const w of warnings) {
      const li = document.createElement('li');
      li.textContent = w;
      compareModalWarningsListEl.appendChild(li);
    }
    compareModalWarningsEl.hidden = false;
  }

  // 모달 표시 (Monaco layout 이 컨테이너 크기 측정 가능하도록 먼저 보여줌)
  compareModalEl.hidden = false;

  const lang = /\.xml$/i.test(file.filename) ? 'xml' : 'sql';
  const srcText = sourceText || '';
  const dstText = file.converted || '';

  // Monaco 에디터 생성/재사용
  if (!compareSrcEditor) {
    compareSrcEditor = monaco.editor.create(compareSrcEditorEl, {
      value: srcText,
      language: lang,
      readOnly: true,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      scrollBeyondLastLine: false,
      wordWrap: 'on',
    });
  } else {
    monaco.editor.setModelLanguage(compareSrcEditor.getModel(), lang);
    compareSrcEditor.setValue(srcText);
  }
  if (!compareDstEditor) {
    compareDstEditor = monaco.editor.create(compareDstEditorEl, {
      value: dstText,
      language: lang,
      readOnly: true,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      scrollBeyondLastLine: false,
      wordWrap: 'on',
    });
  } else {
    monaco.editor.setModelLanguage(compareDstEditor.getModel(), lang);
    compareDstEditor.setValue(dstText);
  }

  // 색칠 — 단건 모드의 resolveRanges + buildDecorations 그대로 재사용 (변형 없음)
  const mappings = Array.isArray(file.mappings) ? file.mappings : [];
  const lineFallback = mappings.length > LINE_FALLBACK_THRESHOLD;
  const srcModel = compareSrcEditor.getModel();
  const dstModel = compareDstEditor.getModel();
  const cmpSrcRanges = resolveRanges(srcModel, mappings, 'src');
  const cmpDstRanges = resolveRanges(dstModel, mappings, 'dst');
  // 이전 decoration ID 를 넘겨야 누적되지 않음 (재사용 시 stale 제거 보장)
  compareSrcDecorations = compareSrcEditor.deltaDecorations(
    compareSrcDecorations,
    buildDecorations(srcModel, cmpSrcRanges, lineFallback)
  );
  compareDstDecorations = compareDstEditor.deltaDecorations(
    compareDstDecorations,
    buildDecorations(dstModel, cmpDstRanges, lineFallback)
  );

  // 모달 전용 hover provider — 클로저로 srcModel/dstModel/ranges 캡쳐. 닫을 때 dispose.
  disposeCompareHovers();
  const hoverProvider = {
    provideHover(model, position) {
      let ranges = null;
      if (model === srcModel) ranges = cmpSrcRanges;
      else if (model === dstModel) ranges = cmpDstRanges;
      else return null;
      const offset = model.getOffsetAt(position);
      for (const r of ranges) {
        if (offset >= r.start && offset < r.end) {
          return { contents: [{ value: `**변환 노트**: ${r.mapping.note || '(설명 없음)'}` }] };
        }
      }
      return null;
    },
  };
  compareHoverDisposables.push(
    monaco.languages.registerHoverProvider('sql', hoverProvider),
    monaco.languages.registerHoverProvider('xml', hoverProvider)
  );

  // 모달 처음 열 때 컨테이너가 막 visible 이 돼서 0 사이즈일 수 있음 — 한 프레임 뒤 layout
  requestAnimationFrame(() => {
    if (compareSrcEditor) compareSrcEditor.layout();
    if (compareDstEditor) compareDstEditor.layout();
  });
}

function closeCompareModal() {
  if (!compareModalEl || compareModalEl.hidden) return;
  compareModalEl.hidden = true;
  disposeCompareHovers();
  // Monaco 인스턴스는 유지하고 내용만 비움 (다음 오픈 시 setValue 로 재활용 → 누수·재생성 비용 회피)
  if (compareSrcEditor) {
    compareSrcDecorations = compareSrcEditor.deltaDecorations(compareSrcDecorations, []);
    compareSrcEditor.setValue('');
  }
  if (compareDstEditor) {
    compareDstDecorations = compareDstEditor.deltaDecorations(compareDstDecorations, []);
    compareDstEditor.setValue('');
  }
}

if (compareModalCloseBtn) compareModalCloseBtn.addEventListener('click', closeCompareModal);
if (compareModalOverlayEl) compareModalOverlayEl.addEventListener('click', closeCompareModal);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && compareModalEl && !compareModalEl.hidden) {
    closeCompareModal();
  }
});

// 결과 표 행 클릭 → 모달 오픈 (이벤트 위임)
if (batchResultsBody) {
  batchResultsBody.addEventListener('click', (e) => {
    if (!batchResults) return;
    const tr = e.target && e.target.closest ? e.target.closest('tr') : null;
    if (!tr || tr.classList.contains('empty-row')) return;
    const filename = tr.dataset.filename;
    if (!filename) return;
    const file = batchResults.files.find((f) => f.filename === filename);
    if (!file) return;
    openCompareModal(file, lastUploadedSources[filename]);
  });
}

// ═══════════════════════════════════════════════════════════════
// 노하우 베이스 모드 (1단계: 읽기 전용 표시)
// GET /api/skill 호출 → KNOWHOW.md 파싱 결과 카드로 렌더.
// 2단계에서 편집/추가/삭제, 3단계에서 변환 프롬프트 주입.
// ═══════════════════════════════════════════════════════════════

const knowhowBodyEl     = document.getElementById('knowhowBody');
const knowhowCardsEl    = document.getElementById('knowhowCards');
const knowhowStatusEl   = document.getElementById('knowhowStatus');
const knowhowAddBtn     = document.getElementById('knowhowAddBtn');
const knowhowDownloadBtn= document.getElementById('knowhowDownloadBtn');
// Form refs (2단계)
const knowhowFormEl     = document.getElementById('knowhowForm');
const knowhowFormTitle  = document.getElementById('knowhowFormTitle');
const knowhowFormName   = document.getElementById('knowhowFormName');
const knowhowFormPattern= document.getElementById('knowhowFormPattern');
const knowhowFormGuidance=document.getElementById('knowhowFormGuidance');
const knowhowFormCautions=document.getElementById('knowhowFormCautions');
const knowhowFormStatus = document.getElementById('knowhowFormStatus');
const knowhowFormSaveBtn= document.getElementById('knowhowFormSave');
const knowhowFormCancelBtn=document.getElementById('knowhowFormCancel');
const knowhowFormCloseBtn=document.getElementById('knowhowFormClose');

let knowhowLoaded = false;
let knowhowRules = [];          // 마지막으로 받은 규칙 목록 (수정 시 폼에 채우기 위해)
let knowhowFormMode = null;     // null | 'add' | { mode: 'edit', index: N }

async function loadKnowhow() {
  if (!knowhowBodyEl) return;
  knowhowStatusEl.textContent = '불러오는 중…';
  knowhowCardsEl.innerHTML = '<div class="knowhow-empty">노하우 베이스 불러오는 중…</div>';
  try {
    const resp = await fetch('/api/skill');
    const data = await resp.json();
    if (!resp.ok) {
      knowhowStatusEl.textContent = `오류: ${data.error || resp.status}`;
      knowhowCardsEl.innerHTML = `<div class="knowhow-error">${escapeHtml(data.error || '응답 오류')}</div>`;
      return;
    }
    applyKnowhowData(data);
    knowhowLoaded = true;
  } catch (e) {
    knowhowStatusEl.textContent = `요청 실패: ${e.message}`;
    knowhowCardsEl.innerHTML = `<div class="knowhow-error">요청 실패: ${escapeHtml(e.message)}</div>`;
  }
}

function applyKnowhowData(data) {
  knowhowRules = Array.isArray(data.rules) ? data.rules : [];
  renderKnowhow(knowhowRules);
  knowhowStatusEl.textContent = `${knowhowRules.length}개 규칙 · ${data.source || ''}`;
}

// 인라인 백틱 코드(`text`) → <code>text</code>. escapeHtml 이후에 적용해야 안전.
function renderInlineCode(plainText) {
  return escapeHtml(plainText).replace(/`([^`\n]+)`/g, '<code>$1</code>');
}

function knowhowField(label, body, kind) {
  if (!body) return '';
  return (
    `<div class="knowhow-field ${kind}">` +
    `<div class="knowhow-field-label">${escapeHtml(label)}</div>` +
    `<div class="knowhow-field-body">${renderInlineCode(body)}</div>` +
    `</div>`
  );
}

function renderKnowhow(rules) {
  if (rules.length === 0) {
    knowhowCardsEl.innerHTML =
      '<div class="knowhow-empty">등록된 규칙이 없습니다. 상단 "+ 규칙 추가" 로 첫 규칙을 만들어 보세요.</div>';
    return;
  }
  knowhowCardsEl.innerHTML = rules
    .map((r, i) =>
      `<div class="knowhow-card" data-index="${i}">` +
      `<div class="knowhow-card-head">` +
      `<span class="knowhow-card-num">#${i + 1}</span>` +
      `<span class="knowhow-card-name">${escapeHtml(r.name || '(이름 없음)')}</span>` +
      `<div class="knowhow-card-actions">` +
      `<button type="button" class="knowhow-edit-btn"   data-index="${i}">수정</button>` +
      `<button type="button" class="knowhow-delete-btn" data-index="${i}">삭제</button>` +
      `</div>` +
      `</div>` +
      knowhowField('대상 패턴', r.pattern, 'pattern') +
      knowhowField('변환 지침', r.guidance, 'guidance') +
      knowhowField('주의사항', r.cautions, 'cautions') +
      `</div>`
    )
    .join('');
}

// ───────── 폼 열기/닫기/저장 ─────────

function openKnowhowForm(mode, prefill) {
  knowhowFormMode = mode;
  if (mode === 'add') {
    knowhowFormTitle.textContent = '새 규칙 추가';
    knowhowFormName.value     = '';
    knowhowFormPattern.value  = '';
    knowhowFormGuidance.value = '';
    knowhowFormCautions.value = '';
  } else {
    knowhowFormTitle.textContent = `규칙 수정: ${prefill.name}`;
    knowhowFormName.value     = prefill.name || '';
    knowhowFormPattern.value  = prefill.pattern || '';
    knowhowFormGuidance.value = prefill.guidance || '';
    knowhowFormCautions.value = prefill.cautions || '';
  }
  knowhowFormStatus.textContent = '';
  knowhowFormStatus.className = 'knowhow-form-status';
  knowhowFormSaveBtn.disabled = false;
  knowhowFormEl.hidden = false;
  // 폼이 시야에 들어오도록 (body 가 스크롤될 때)
  knowhowFormEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  knowhowFormName.focus();
}

function closeKnowhowForm() {
  knowhowFormMode = null;
  knowhowFormEl.hidden = true;
}

function setFormStatus(msg, kind) {
  knowhowFormStatus.textContent = msg || '';
  knowhowFormStatus.className = 'knowhow-form-status' + (kind ? ' ' + kind : '');
}

async function submitKnowhowForm() {
  if (!knowhowFormMode) return;
  const rule = {
    name:     knowhowFormName.value.trim(),
    pattern:  knowhowFormPattern.value.trim(),
    guidance: knowhowFormGuidance.value.trim(),
    cautions: knowhowFormCautions.value.trim(),
  };
  if (!rule.name) {
    setFormStatus('규칙명은 필수입니다.', 'error');
    knowhowFormName.focus();
    return;
  }

  knowhowFormSaveBtn.disabled = true;
  setFormStatus('저장 중…');
  try {
    let resp;
    if (knowhowFormMode === 'add') {
      resp = await fetch('/api/skill', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(rule),
      });
    } else {
      resp = await fetch(`/api/skill/${knowhowFormMode.index}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(rule),
      });
    }
    const data = await resp.json();
    if (!resp.ok) {
      setFormStatus(`서버 오류: ${data.error || resp.status}`, 'error');
      knowhowFormSaveBtn.disabled = false;
      return;
    }
    const wasAdd = knowhowFormMode === 'add';
    applyKnowhowData(data);
    closeKnowhowForm();
    knowhowStatusEl.textContent =
      `${data.count}개 규칙 · 방금 ${wasAdd ? '추가' : '수정'}됨`;
  } catch (e) {
    setFormStatus(`요청 실패: ${e.message}`, 'error');
    knowhowFormSaveBtn.disabled = false;
  }
}

async function deleteKnowhow(idx, ruleName) {
  if (!window.confirm(`"${ruleName}" 규칙을 삭제하시겠습니까?\n이 작업은 KNOWHOW.md 에 즉시 반영됩니다.`)) {
    return;
  }
  knowhowStatusEl.textContent = '삭제 중…';
  try {
    const resp = await fetch(`/api/skill/${idx}`, { method: 'DELETE' });
    const data = await resp.json();
    if (!resp.ok) {
      knowhowStatusEl.textContent = `삭제 오류: ${data.error || resp.status}`;
      return;
    }
    // 삭제로 index 가 밀려 — 폼이 열려 있었으면 그냥 닫음 (안전)
    if (knowhowFormMode && knowhowFormMode.mode === 'edit') closeKnowhowForm();
    applyKnowhowData(data);
    knowhowStatusEl.textContent = `${data.count}개 규칙 · 방금 삭제됨`;
  } catch (e) {
    knowhowStatusEl.textContent = `삭제 실패: ${e.message}`;
  }
}

// ───────── Event wiring ─────────
if (knowhowAddBtn) {
  knowhowAddBtn.addEventListener('click', () => openKnowhowForm('add'));
}
// 다운로드 — GET /api/skill/download 를 fetch → Blob 으로 받아 저장 (KNOWHOW.md).
// 검증 포함: 응답이 OK 가 아니거나 HTML(라우트 404 폴백 등)이면 저장하지 않고 에러만 표시
// → 이전처럼 "download.html"(서버 HTML 응답)을 그대로 저장하는 사고 방지.
if (knowhowDownloadBtn) {
  knowhowDownloadBtn.addEventListener('click', async () => {
    knowhowDownloadBtn.disabled = true;
    knowhowStatusEl.textContent = 'KNOWHOW.md 다운로드 중…';
    try {
      const resp = await fetch('/api/skill/download');
      const ct = resp.headers.get('content-type') || '';

      if (!resp.ok) {
        let msg = `HTTP ${resp.status}`;
        try { const j = await resp.json(); if (j && j.error) msg = j.error; } catch (_) {}
        knowhowStatusEl.textContent = `다운로드 실패: ${msg}`;
        return;
      }
      // 마크다운이 아니라 HTML 이 오면(라우트 미등록·폴백) 저장하지 않음
      if (/text\/html/i.test(ct)) {
        knowhowStatusEl.textContent =
          '다운로드 실패: 서버가 파일 대신 HTML 을 반환했습니다. 서버를 재시작하세요.';
        return;
      }

      const blob = await resp.blob();
      // 파일명: 서버 Content-Disposition 우선, 없으면 기본값
      let filename = 'sqlshift-knowhow.md';
      const cd = resp.headers.get('content-disposition') || '';
      const m = cd.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
      if (m) { try { filename = decodeURIComponent(m[1]); } catch (_) { filename = m[1]; } }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      knowhowStatusEl.textContent = `다운로드 완료 — ${filename}`;
    } catch (e) {
      knowhowStatusEl.textContent = `다운로드 실패: ${e.message}`;
    } finally {
      knowhowDownloadBtn.disabled = false;
    }
  });
}
if (knowhowFormSaveBtn)   knowhowFormSaveBtn.addEventListener('click', submitKnowhowForm);
if (knowhowFormCancelBtn) knowhowFormCancelBtn.addEventListener('click', closeKnowhowForm);
if (knowhowFormCloseBtn)  knowhowFormCloseBtn.addEventListener('click', closeKnowhowForm);

// 카드 영역의 [수정]/[삭제] 버튼 — 이벤트 위임 (재렌더에 영향 없음)
if (knowhowCardsEl) {
  knowhowCardsEl.addEventListener('click', (e) => {
    const editBtn = e.target.closest('.knowhow-edit-btn');
    if (editBtn) {
      const idx = Number.parseInt(editBtn.dataset.index, 10);
      const rule = knowhowRules[idx];
      if (rule) openKnowhowForm({ mode: 'edit', index: idx }, rule);
      return;
    }
    const delBtn = e.target.closest('.knowhow-delete-btn');
    if (delBtn) {
      const idx = Number.parseInt(delBtn.dataset.index, 10);
      const rule = knowhowRules[idx];
      if (rule) deleteKnowhow(idx, rule.name);
      return;
    }
  });
}

// ═══════════════════════════════════════════════════════════════
// /api/render polling — 터미널의 Skill 푸시를 UI 가 자동 반영.
// 2초 주기로 GET /api/render/latest?session=… 를 폴링.
// URL 의 ?session=… 으로 슬롯을 분리해 여러 터미널이 동시 시연 가능.
// 미지정 시 'default' 슬롯 (기존 동작과 동일).
// 204 면 패스, 새 receivedAt 만 처리.
// ═══════════════════════════════════════════════════════════════

const RENDER_POLL_MS = 2000;
// 슬롯별 마지막 receivedAt — 서버가 single 듀얼을 OFF/ON 서브슬롯으로 분리 저장하므로
// SPA 도 슬롯별로 신선도를 추적해 각각 독립 반영한다.
const RENDER_SLOTS = ['single:off', 'single:on', 'batch', 'explain'];
const lastRenderReceivedAt = Object.fromEntries(RENDER_SLOTS.map((s) => [s, null]));

const RENDER_SESSION_ID = (() => {
  const raw = new URLSearchParams(window.location.search).get('session') || '';
  const cleaned = raw.replace(/[^A-Za-z0-9._-]/g, '').slice(0, 64);
  return cleaned || 'default';
})();

// 헤더 뱃지로 현재 세션을 표시 (여러 시연 창이 떠도 어떤 슬롯인지 한눈에).
(function showSessionBadge() {
  const badge = document.getElementById('sessionBadge');
  if (!badge) return;
  badge.textContent = `session: ${RENDER_SESSION_ID}`;
  badge.title = `현재 폴링 슬롯 — URL 에 ?session=ID 로 변경 가능 (영숫자/._-, 최대 64자)`;
})();

function normalizeBatchFile(f) {
  // CLI 푸시(`file`, `result.*`) vs 업로드 라우트(`filename`, top-level) 양쪽 모두 수용.
  const r = f.result || {};
  return {
    filename: f.filename || f.file || '',
    status: f.status || 'ok',
    difficulty: f.difficulty || r.difficulty,
    warnings: f.warnings || r.warnings || [],
    mappings: f.mappings || r.mappings || [],
    source: f.source ?? '',
    converted: f.converted ?? r.converted ?? '',
    error: f.error,
  };
}

function applySinglePayload(payload) {
  // 단건 폴링: payload.appliedRules 에 따라 OFF 또는 ON 패널 하나만 갱신.
  // 반대편 패널은 기존 값 유지 (사용자가 두 번 푸시하면 OFF/ON 양쪽이 채워짐).
  if (!sourceEditor || !resultEditorOff || !resultEditorOn) return;
  setMode('single');
  if (payload.type && (payload.type === 'sql' || payload.type === 'xml')) {
    typeEl.value = payload.type;
    const lang = langForType();
    monaco.editor.setModelLanguage(sourceEditor.getModel(), lang);
    monaco.editor.setModelLanguage(resultEditorOff.getModel(), lang);
    monaco.editor.setModelLanguage(resultEditorOn.getModel(), lang);
  }
  sourceEditor.setValue(payload.source || '');
  const r = payload.result || {};
  const lane = payload.appliedRules ? 'on' : 'off';
  showDifficulty(r.difficulty, lane);
  showWarnings(r.warnings || [], lane);
  if (lane === 'on') {
    clearHighlights();
    resultEditorOn.setValue(r.converted || '');
    try {
      applyHighlights(r.mappings || []);
    } catch (e) {
      console.error('하이라이트 적용 실패(polling):', e);
      currentMappings = Array.isArray(r.mappings) ? r.mappings : [];
    }
    copyBtn.disabled = !r.converted;
    setStatus(`Skill 푸시 반영 (ON · 매핑 ${currentMappings.length}건)`);
  } else {
    resultEditorOff.setValue(r.converted || '');
    setStatus(`Skill 푸시 반영 (OFF)`);
  }
}

function applyBatchPayload(payload) {
  setMode('batch');
  if (batchSkillToggle && typeof payload.appliedRules === 'boolean') {
    batchSkillToggle.checked = payload.appliedRules;
    syncBatchPipeRule();
  }
  const files = Array.isArray(payload.files) ? payload.files.map(normalizeBatchFile) : [];
  // Skill 푸시 경로: 비교 모달 좌측 원본 패널을 위해 lastUploadedSources 를 채운다.
  // (SPA 자체 업로드 경로는 파일 읽을 때 채워두므로 여기서 덮어쓸 필요 없음.)
  lastUploadedSources = Object.create(null);
  for (const f of files) {
    if (f.filename) lastUploadedSources[f.filename] = f.source || '';
  }
  batchResults = {
    summary: payload.summary || { total: files.length, easy: 0, medium: 0, hard: 0, failed: 0 },
    files,
    report: payload.report || '',
  };
  renderBatchResults();
  batchDownloadBtn.disabled = files.length === 0;
  const s = batchResults.summary;
  setBatchStatus(
    `Skill 푸시 반영 — 총 ${s.total} · Easy ${s.easy || 0} · Medium ${s.medium || 0} · Hard ${s.hard || 0} · 실패 ${s.failed || 0}`
  );
}

function applyExplainPayload(payload) {
  // Skill 채팅에서 EXPLAIN 해석 결과를 푸시한 경우. EXPLAIN 탭으로 전환하고 결과 렌더.
  if (!explainInput || !explainResultsEl) return;
  setMode('explain');
  explainInput.value = payload.plan || '';
  const r = payload.result || {};
  renderExplain({
    interpretation: r.interpretation || '',
    issues: Array.isArray(r.issues) ? r.issues : [],
    suggestions: Array.isArray(r.suggestions) ? r.suggestions : [],
  });
  const issueCount = Array.isArray(r.issues) ? r.issues.length : 0;
  const sugCount = Array.isArray(r.suggestions) ? r.suggestions.length : 0;
  setExplainStatus(`Skill 푸시 반영 — 문제점 ${issueCount}건 · 제안 ${sugCount}건`);
}

async function pollRenderLatest() {
  try {
    const resp = await fetch(`/api/render/latest?session=${encodeURIComponent(RENDER_SESSION_ID)}`, { cache: 'no-store' });
    if (resp.status === 204) return;
    if (!resp.ok) return;
    const data = await resp.json();
    const slots = (data && data.slots) || {};
    // OFF → ON 순서로 처리해, 같은 tick 에 둘 다 새거면 ON 적용 후 상태 메시지가 마지막에 남도록 한다.
    for (const slot of RENDER_SLOTS) {
      const entry = slots[slot];
      if (!entry || !entry.receivedAt || entry.receivedAt === lastRenderReceivedAt[slot]) continue;
      lastRenderReceivedAt[slot] = entry.receivedAt;
      const payload = entry.payload || {};
      if (payload.mode === 'single') applySinglePayload(payload);
      else if (payload.mode === 'batch') applyBatchPayload(payload);
      else if (payload.mode === 'explain') applyExplainPayload(payload);
    }
  } catch {
    // 네트워크 일시 오류는 조용히 무시 (다음 tick 재시도)
  }
}

setInterval(pollRenderLatest, RENDER_POLL_MS);
