/**
 * ClaudeProvider — 추상 베이스 클래스.
 * 모든 Provider는 send(prompt, options)를 구현해야 한다.
 */
class ClaudeProvider {
  /**
   * @param {string} prompt  Claude에 던질 프롬프트
   * @param {object} [options]  { model, maxTokens }
   * @returns {Promise<string>}  응답 plain text (JSON 문자열 포함 가능)
   */
  async send(prompt, options = {}) {
    throw new Error('subclass must implement');
  }
}

module.exports = ClaudeProvider;
