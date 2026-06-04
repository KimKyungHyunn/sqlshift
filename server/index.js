require('dotenv').config();
const path = require('path');
const express = require('express');

const convertRoute = require('./routes/convert');
const convertBatchRoute = require('./routes/convertBatch');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: '5mb' }));

// 정적 UI (public/) — 다음 Step에서 채워짐
app.use(express.static(path.join(__dirname, '..', 'public')));

// 헬스체크
app.get('/api/health', (req, res) => {
  res.json({ ok: true, provider: (process.env.PROVIDER || 'code').toLowerCase() });
});

// API 라우트
app.use('/api', convertRoute);
app.use('/api', convertBatchRoute);

// 에러 응답은 항상 JSON (§11-5)
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || '서버 오류' });
});

app.listen(PORT, () => {
  console.log(`SQLShift 서버 기동: http://localhost:${PORT}  (PROVIDER=${(process.env.PROVIDER || 'code').toLowerCase()})`);
});
