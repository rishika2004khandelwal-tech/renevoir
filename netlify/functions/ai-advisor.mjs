import { callGateway, extractJSON, jsonResponse, checkRateLimit, getClientIp } from './_ai-gateway.mjs';

export default async (req, context) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const ip = getClientIp(req, context);
  if (!checkRateLimit(ip, 20)) {
    return jsonResponse({ error: 'Rate limit reached. Please wait a minute.' }, 429);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  const provider = body?.provider || 'claude';
  const mode = body?.mode || 'chat';
  const contextData = body?.context || {};

  try {
    if (mode === 'decide') {
      const item = body?.item || {};
      const systemPrompt = `You are Renevoir's candid private-wealth advisor. Give a sharp, honest, empathetic second opinion on a proposed purchase using the user's exact balances, safe-to-spend buffer, debt APRs, and goals. Return ONLY valid JSON.`;
      const userPrompt = `Proposed Purchase: ${JSON.stringify(item)}
User Financial Snapshot: ${JSON.stringify(contextData).slice(0, 3000)}

Return STRICT JSON:
{
  "verdictTag": "Buy Calmly" | "Pause 72 Hours" | "Skip & Reallocate",
  "headline": "Sharp 6-10 word verdict",
  "reasoning": "2 concise sentences referencing their actual safe-to-spend, debt APR, or goal delay.",
  "smarterMove": "1 concrete alternative or timing suggestion."
}`;
      const result = await callGateway({ preferred: provider, systemPrompt, userPrompt, maxTokens: 450, jsonMode: true });
      const advice = extractJSON(result.text);
      return jsonResponse({
        ok: true,
        advice,
        meta: { provider: result.provider, providerLabel: result.providerLabel, model: result.model, fallbackUsed: result.fallbackUsed, latencyMs: result.latencyMs }
      });
    }

    const question = String(body?.question || '').trim().slice(0, 600);
    if (!question) return jsonResponse({ error: 'Please enter a question' }, 400);

    const systemPrompt = `You are Renevoir's private financial analyst. You have the user's live 2026 financial snapshot right in front of you. Answer directly, concretely, and concisely (under 140 words) using their exact numbers, categories, debt APRs, and goals. Use crisp bullet points when listing actions. Zero fluff, zero generic disclaimers.`;
    const userPrompt = `User Financial Snapshot:
${JSON.stringify(contextData).slice(0, 3800)}

User Question: ${question}`;

    const result = await callGateway({ preferred: provider, systemPrompt, userPrompt, maxTokens: 550, jsonMode: false });
    return jsonResponse({
      ok: true,
      answer: result.text,
      meta: { provider: result.provider, providerLabel: result.providerLabel, model: result.model, fallbackUsed: result.fallbackUsed, latencyMs: result.latencyMs }
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || 'AI Advisor request failed' }, 502);
  }
};

export const config = {
  path: '/api/ai-advisor'
};
