// Shared Netlify AI Gateway REST Client (Zero npm dependencies)
// Automatically uses Netlify-injected AI Gateway env vars:
//   GEMINI_API_KEY + GOOGLE_GEMINI_BASE_URL
//   ANTHROPIC_API_KEY + ANTHROPIC_BASE_URL
//   OPENAI_API_KEY + OPENAI_BASE_URL

const PROVIDER_CONFIG = {
  gemini: {
    label: 'Google Gemini',
    model: 'gemini-3.8-flash',
    fallbackModels: ['gemini-2.5-flash']
  },
  claude: {
    label: 'Anthropic Claude',
    model: 'claude-sonnet-5-5',
    fallbackModels: ['claude-sonnet-4-5']
  },
  openai: {
    label: 'OpenAI GPT',
    model: 'gpt-6.1-sol',
    fallbackModels: ['gpt-5-mini', 'gpt-4.1-mini']
  }
};

// Lightweight per-instance rate guard to protect free-plan credits
const rateBuckets = new Map();
export function checkRateLimit(ip = 'anon', maxPerMin = 15) {
  const now = Date.now();
  const win = 60_000;
  const arr = (rateBuckets.get(ip) || []).filter(ts => now - ts < win);
  if (arr.length >= maxPerMin) return false;
  arr.push(now);
  rateBuckets.set(ip, arr);
  return true;
}

export function getClientIp(req, context) {
  return context?.ip || req.headers.get('x-nf-client-connection-ip') || req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon';
}

async function callGemini(model, systemPrompt, userPrompt, maxTokens, jsonMode) {
  const apiKey = process.env.GEMINI_API_KEY;
  const baseUrl = process.env.GOOGLE_GEMINI_BASE_URL;
  if (!apiKey || !baseUrl) throw new Error('Gemini AI Gateway env vars not active yet');

  const url = `${baseUrl.replace(/\/$/, '')}/v1beta/models/${model}:generateContent`;
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    generationConfig: {
      temperature: jsonMode ? 0.45 : 0.65,
      maxOutputTokens: maxTokens,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {})
    }
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
  const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  if (!text.trim()) throw new Error('Empty Gemini response');
  return text.trim();
}

async function callClaude(model, systemPrompt, userPrompt, maxTokens) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const baseUrl = process.env.ANTHROPIC_BASE_URL;
  if (!apiKey || !baseUrl) throw new Error('Anthropic AI Gateway env vars not active yet');

  const url = `${baseUrl.replace(/\/$/, '')}/v1/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01'
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }]
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Claude HTTP ${res.status}`);
  const text = (data?.content || []).map(c => c.text || '').join('');
  if (!text.trim()) throw new Error('Empty Claude response');
  return text.trim();
}

async function callOpenAI(model, systemPrompt, userPrompt, maxTokens, jsonMode) {
  const apiKey = process.env.OPENAI_API_KEY;
  const baseUrl = process.env.OPENAI_BASE_URL;
  if (!apiKey || !baseUrl) throw new Error('OpenAI AI Gateway env vars not active yet');

  const url = `${baseUrl.replace(/\/$/, '')}/v1/chat/completions`;
  const body = {
    model,
    max_completion_tokens: maxTokens,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt }
    ],
    ...(jsonMode ? { response_format: { type: 'json_object' } } : {})
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `OpenAI HTTP ${res.status}`);
  const text = data?.choices?.[0]?.message?.content || '';
  if (!text.trim()) throw new Error('Empty OpenAI response');
  return text.trim();
}

export async function callGateway({ preferred = 'gemini', systemPrompt, userPrompt, maxTokens = 900, jsonMode = false }) {
  const started = Date.now();
  const validPref = PROVIDER_CONFIG[preferred] ? preferred : 'gemini';
  const order = [validPref, ...Object.keys(PROVIDER_CONFIG).filter(p => p !== validPref)];
  const errors = [];

  for (const prov of order) {
    const cfg = PROVIDER_CONFIG[prov];
    const models = [cfg.model, ...cfg.fallbackModels];
    for (const model of models) {
      try {
        let text = '';
        if (prov === 'gemini') text = await callGemini(model, systemPrompt, userPrompt, maxTokens, jsonMode);
        else if (prov === 'claude') text = await callClaude(model, systemPrompt, userPrompt, maxTokens);
        else text = await callOpenAI(model, systemPrompt, userPrompt, maxTokens, jsonMode);
        return {
          text,
          provider: prov,
          providerLabel: cfg.label,
          model,
          fallbackUsed: prov !== validPref,
          latencyMs: Date.now() - started
        };
      } catch (err) {
        errors.push(`${prov}/${model}: ${err.message}`);
      }
    }
  }
  throw new Error(`All AI Gateway providers failed (${errors.slice(0, 3).join('; ')})`);
}

export function extractJSON(text) {
  const cleaned = String(text || '').replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  const firstBrack = cleaned.indexOf('[');
  const lastBrack = cleaned.lastIndexOf(']');
  let slice = cleaned;
  if (firstBrace !== -1 && (firstBrack === -1 || firstBrace < firstBrack) && lastBrace > firstBrace) {
    slice = cleaned.slice(firstBrace, lastBrace + 1);
  } else if (firstBrack !== -1 && lastBrack > firstBrack) {
    slice = cleaned.slice(firstBrack, lastBrack + 1);
  }
  return JSON.parse(slice);
}

export function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
}
