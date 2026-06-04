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
