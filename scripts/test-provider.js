/**
 * Provider 동작 확인용 테스트 스크립트.
 *
 * 사용법:
 *   PROVIDER=code node scripts/test-provider.js
 *   PROVIDER=api  node scripts/test-provider.js   (ANTHROPIC_API_KEY 필요)
 *
 * Windows PowerShell:
 *   $env:PROVIDER="code"; node scripts/test-provider.js
 */
require('dotenv').config();
const { getProvider } = require('../server/providers');

async function main() {
  const mode = (process.env.PROVIDER || 'code').toLowerCase();
  console.log(`[test-provider] PROVIDER=${mode}`);

  const provider = getProvider();
  const prompt = '1+1은? 숫자만 한 줄로 답하세요.';

  console.log(`[test-provider] 프롬프트: "${prompt}"`);
  const t0 = Date.now();
  try {
    const res = await provider.send(prompt);
    const ms = Date.now() - t0;
    console.log(`[test-provider] 응답 (${ms}ms):`);
    console.log('---');
    console.log(res);
    console.log('---');
  } catch (e) {
    console.error('[test-provider] 실패:', e.message);
    process.exit(1);
  }
}

main();
