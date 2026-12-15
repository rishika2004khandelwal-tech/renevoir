import { callGateway, extractJSON, jsonResponse, checkRateLimit, getClientIp } from './_ai-gateway.mjs';

export default async (req, context) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const ip = getClientIp(req, context);
  if (!checkRateLimit(ip, 20)) {
    return jsonResponse({ error: 'Rate limit reached. Try again shortly.' }, 429);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const rawText = String(body?.text || '').trim().slice(0, 1200);
  if (!rawText) return jsonResponse({ error: 'Provide text to parse' }, 400);

  const categories = Array.isArray(body?.categories) ? body.categories : [];
  const accounts = Array.isArray(body?.accounts) ? body.accounts : [];
  const defaultAccountId = body?.defaultAccountId || accounts[0]?.id || '';
  const defaultDate = body?.defaultDate || new Date().toISOString().slice(0, 10);
  const provider = body?.provider || 'gemini';

  const systemPrompt = `You extract structured financial transactions from messy notes, receipts, or bank SMS lines. Return ONLY valid JSON.`;
  const userPrompt = `Parse these messy notes into structured transactions.
Default Date: ${defaultDate}
Default Account ID: ${defaultAccountId}
Available Categories: ${JSON.stringify(categories.map(c => ({ id: c.id, name: c.name, group: c.group })))}
Available Accounts: ${JSON.stringify(accounts.map(a => ({ id: a.id, name: a.name, type: a.type })))}

Messy Input:
<<<${rawText}>>>

Return STRICT JSON:
{
  "transactions": [
    {
      "name": "Clean merchant or item title",
      "amount": 12.50,
      "type": "expense" | "income",
      "isRefund": false,
      "categoryId": "matching category id from list (empty string for regular income)",
      "accountId": "matching account id from list (or defaultAccountId)",
      "date": "YYYY-MM-DD",
      "tags": "#optional"
    }
  ]
}`;

  try {
    const result = await callGateway({ preferred: provider, systemPrompt, userPrompt, maxTokens: 650, jsonMode: true });
    const parsed = extractJSON(result.text);
    const items = Array.isArray(parsed?.transactions) ? parsed.transactions : [];
    return jsonResponse({
      ok: true,
      transactions: items,
      meta: { provider: result.provider, providerLabel: result.providerLabel, model: result.model, fallbackUsed: result.fallbackUsed, latencyMs: result.latencyMs }
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || 'AI Parse failed' }, 502);
  }
};

export const config = {
  path: '/api/ai-parse'
};
