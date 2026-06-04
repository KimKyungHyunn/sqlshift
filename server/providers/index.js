const ClaudeCodeProvider = require('./ClaudeCodeProvider');
const ClaudeAPIProvider = require('./ClaudeAPIProvider');

/**
 * 팩토리(§3-4) — PROVIDER 환경변수로 Provider 선택.
 *   api  → ClaudeAPIProvider
 *   code → ClaudeCodeProvider (기본값)
 */
function getProvider() {
  const mode = (process.env.PROVIDER || 'code').toLowerCase();
  if (mode === 'api') return new ClaudeAPIProvider();
  return new ClaudeCodeProvider(); // 기본값: code
}

module.exports = { getProvider };
