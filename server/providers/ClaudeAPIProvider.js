const Anthropic = require('@anthropic-ai/sdk');
const ClaudeProvider = require('./ClaudeProvider');

/**
 * ClaudeAPIProvider — @anthropic-ai/sdk로 Anthropic API 직접 호출.
 * ANTHROPIC_API_KEY 필요. 서버 사이드에서만 사용(§11-1).
 */
class ClaudeAPIProvider extends ClaudeProvider {
  constructor() {
    super();
    this.client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    this.model = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
  }

  async send(prompt, options = {}) {
    const msg = await this.client.messages.create({
      model: options.model || this.model,
      max_tokens: options.maxTokens || 4096,
      messages: [{ role: 'user', content: prompt }],
    });
    return msg.content.map((c) => c.text || '').join('');
  }
}

module.exports = ClaudeAPIProvider;
