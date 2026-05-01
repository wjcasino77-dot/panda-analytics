const config = require('../config');

// 尝试使用 OpenAI API（ChatGPT）
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const AI_MODEL = process.env.AI_MODEL || 'gpt-4o-mini';

// 尝试使用 Claude API
const CLAUDE_API_KEY = config.ai?.claudeApiKey || process.env.CLAUDE_API_KEY || '';

async function generateCopy(activity, customPrompt, apiKey, provider, baseUrl) {
  const name = activity.name || '';
  const type = activity.type || '';
  const startTime = activity.startTime || '';
  const endTime = activity.endTime || '';
  const condition = activity.condition || '';

  const prompt = customPrompt || (
    `You are a marketing copywriter for an online gaming platform targeting Brazilian Portuguese (PT-BR) users. ` +
    `Generate a short, engaging promotional push notification copy for the following activity. ` +
    `Rules: ` +
    `1. Write ONLY in Brazilian Portuguese (PT-BR) ` +
    `2. Keep it under 200 characters ` +
    `3. Use emojis moderately ` +
    `4. Include a call to action ` +
    `5. Do NOT include the date, URL or "Regras" section ` +
    `6. Make it sound exciting and urgent ` +
    `\nActivity name: "${name}"` +
    `\nActivity type: ${type}` +
    `\nCondition data: ${condition}` +
    (startTime ? `\nStart: ${startTime}` : '') +
    (endTime ? `\nEnd: ${endTime}` : '')
  );

  // 优先使用传入的 key
  const activeKey = apiKey || OPENAI_API_KEY;
  if (!activeKey) {
    if (CLAUDE_API_KEY) return callClaude(prompt);
    throw new Error('未配置 API Key。请在系统管理中配置 API Key');
  }

  if (provider === 'claude') {
    return callClaude(prompt, activeKey);
  }

  // OpenAI 兼容 API（包括 DeepSeek、Groq、Kimi）
  const url = (baseUrl || OPENAI_BASE_URL).replace(/\/+$/, '');
  let model = AI_MODEL;
  if (provider === 'deepseek') model = 'deepseek-chat';
  else if (provider === 'groq') model = 'llama-3.3-70b-versatile';
  else if (provider === 'kimi') model = 'moonshot-v1-8k';
  return callOpenAI(prompt, activeKey, url, model);
}

async function callOpenAI(prompt, apiKey, baseUrl, model) {
  const key = apiKey || OPENAI_API_KEY;
  const url = (baseUrl || OPENAI_BASE_URL).replace(/\/+$/, '') + '/chat/completions';
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: model || AI_MODEL,
      messages: [
        { role: 'system', content: 'You are a marketing copywriter for an online gaming platform.' },
        { role: 'user', content: prompt },
      ],
      max_tokens: 300,
      temperature: 0.7,
    }),
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`AI API 错误: ${resp.status} ${err}`);
  }
  const data = await resp.json();
  return data.choices?.[0]?.message?.content?.trim() || '';
}

async function callClaude(prompt, apiKey) {
  const key = apiKey || CLAUDE_API_KEY;
  const resp = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-3-haiku-20240307',
      max_tokens: 300,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`Claude API 错误: ${resp.status} ${err}`);
  }
  const data = await resp.json();
  return data.content?.[0]?.text?.trim() || '';
}

async function generateImage(prompt, apiKey) {
  const key = apiKey || OPENAI_API_KEY;
  if (!key) throw new Error('未配置 API Key');
  const resp = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: 'dall-e-3',
      prompt: prompt,
      n: 1,
      size: '1024x1024',
      quality: 'standard',
    }),
  });
  if (!resp.ok) {
    const err = await resp.text();
    throw new Error(`AI 图片生成失败: ${resp.status} ${err}`);
  }
  const data = await resp.json();
  return data.data?.[0]?.url || '';
}

module.exports = { generateCopy, generateImage };
