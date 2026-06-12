const { spawn } = require('child_process');
const ClaudeProvider = require('./ClaudeProvider');

/**
 * ClaudeCodeProvider — `claude -p` CLI를 자식 프로세스로 호출.
 *
 * 중요(§11-2): spawn 시 ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN 환경변수를
 * 명시적으로 제거해야 Max 구독 OAuth 토큰으로 동작한다.
 * (제거하지 않으면 API 키 쪽으로 청구됨)
 *
 * 프롬프트는 인자가 아닌 stdin으로 전달한다. Windows에서 shell:true로 spawn 시
 * 멀티라인/특수문자(공백, <, >, (, 줄바꿈 등) 프롬프트가 cmd 파싱에서 깨지므로,
 * stdin 파이프를 사용해 셸 인용 문제를 원천 차단한다.
 */
class ClaudeCodeProvider extends ClaudeProvider {
  async send(prompt, options = {}) {
    return new Promise((resolve, reject) => {
      const env = { ...process.env };
      delete env.ANTHROPIC_API_KEY; // 반드시 제거
      delete env.ANTHROPIC_AUTH_TOKEN;

      const args = ['-p', '--output-format', 'json'];
      const model = options.model || process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
      args.push('--model', model);

      const child = spawn('claude', args, {
        env,
        shell: process.platform === 'win32',
      });

      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d.toString()));
      child.stderr.on('data', (d) => (err += d.toString()));

      child.on('error', (e) => reject(new Error(`claude spawn 실패: ${e.message}`)));

      // 프롬프트를 stdin으로 전달
      child.stdin.write(prompt);
      child.stdin.end();

      child.on('close', (code) => {
        if (code !== 0) {
          return reject(new Error(`claude exited ${code}: ${err}`));
        }
        try {
          // Claude Code --output-format json 결과에서 result 필드 추출
          const parsed = JSON.parse(out);
          resolve(parsed.result || parsed.response || out);
        } catch {
          resolve(out);
        }
      });
    });
  }
}

module.exports = ClaudeCodeProvider;
