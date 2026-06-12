require('dotenv').config();
const path = require('path');
const express = require('express');

const convertRoute = require('./routes/convert');
const convertBatchRoute = require('./routes/convertBatch');
const explainRoute = require('./routes/explain');
const skillRoute = require('./routes/skill');
const renderRoute = require('./routes/render');

const app = express();
const PORT = process.env.PORT || 3000;

// 단건 변환은 작지만, /api/convert-batch-upload 가 폴더 통째(JSON)로 올라오므로 넉넉히 잡음.
// (로컬 단독 사용 + §11-4 파일/경로 안전성은 라우트 안에서 별도 검사)
app.use(express.json({ limit: '50mb' }));

// 정적 UI (public/) — 다음 Step에서 채워짐
app.use(express.static(path.join(__dirname, '..', 'public')));

// 벤더 자산 (npm 패키지의 dist) — 사내·폐쇄망에서도 동작하도록 CDN 대신 로컬 서빙.
// 현재는 JSZip 만. 새 패키지 추가하면 같은 방식으로 노출.
app.use(
  '/vendor/jszip',
  express.static(path.join(__dirname, '..', 'node_modules', 'jszip', 'dist'))
);
app.use(
  '/vendor/chartjs',
  express.static(path.join(__dirname, '..', 'node_modules', 'chart.js', 'dist'))
);
// Monaco Editor (min/vs) — CDN 차단망 대비 보험. node_modules 에서 직접 서빙
// (JSZip/Chart.js 와 동일 방식: git 에 안 들어가고 npm install 후 바로 동작).
// /vendor/monaco/vs/loader.js, /vendor/monaco/vs/base/worker/workerMain.js 등으로 노출.
app.use(
  '/vendor/monaco/vs',
  express.static(path.join(__dirname, '..', 'node_modules', 'monaco-editor', 'min', 'vs'))
);

// 헬스체크
app.get('/api/health', (req, res) => {
  res.json({ ok: true, provider: (process.env.PROVIDER || 'code').toLowerCase() });
});

// API 라우트
app.use('/api', convertRoute);
app.use('/api', convertBatchRoute);
app.use('/api', explainRoute);
app.use('/api', skillRoute);
app.use('/api', renderRoute);

// 에러 응답은 항상 JSON (§11-5)
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || '서버 오류' });
});

app.listen(PORT, () => {
  console.log(`SQLShift 서버 기동: http://localhost:${PORT}  (PROVIDER=${(process.env.PROVIDER || 'code').toLowerCase()})`);
});
