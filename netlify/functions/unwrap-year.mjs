import { callGateway, extractJSON, jsonResponse, checkRateLimit, getClientIp } from './_ai-gateway.mjs';

export default async (req, context) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  const ip = getClientIp(req, context);
  if (!checkRateLimit(ip, 12)) {
    return jsonResponse({ error: 'Too many requests. Please wait a moment and try again.' }, 429);
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  const provider = body?.provider || 'gemini';
  const summary = body?.summary;
  if (!summary || typeof summary !== 'object') {
    return jsonResponse({ error: 'Missing financial summary' }, 400);
  }

  const systemPrompt = `You are Renevoir's private-wealth editorial director. You write crisp, memorable, deeply observant "Year in Review" financial dossiers — blending Spotify Wrapped wit with Financial Times private-bank polish. Never be generic, never preach, always weave the user's real numbers, months, and categories into sharp storytelling. Return ONLY valid JSON matching the exact schema requested.`;

  const userPrompt = `Create a 5-slide "${summary.year || 2026} Money Unwrapped" editorial dossier from this real financial summary:
${JSON.stringify(summary).slice(0, 4500)}

Return STRICT JSON with this exact shape:
{
  "archetype": {
    "title": "3-4 word luxury archetype title (e.g. The Quiet Compounder)",
    "tagline": "One sharp editorial sentence defining their year",
    "badge": "2-3 word badge (e.g. Top 15% Discipline)"
  },
  "slides": [
    {
      "kicker": "CHAPTER I • THE ARC",
      "headline": "Punchy 5-8 word headline",
      "heroStat": "One crisp formatted figure or percentage from their data",
      "heroLabel": "Short 3-5 word stat caption",
      "story": "2 vivid sentences weaving their actual 2026 numbers into a story.",
      "highlight": "1-line crisp takeaway"
    },
    {
      "kicker": "CHAPTER II • THE PLOT TWIST",
      "headline": "Headline about their highest-spend month or biggest category surprise",
      "heroStat": "Formatted peak figure or month",
      "heroLabel": "Short caption",
      "story": "2 sharp sentences about the specific month/category spike without shaming.",
      "highlight": "1-line crisp takeaway"
    },
    {
      "kicker": "CHAPTER III • SUBSCRIPTION X-RAY",
      "headline": "Witty headline about recurring subscriptions & silent drains",
      "heroStat": "Annualized subscription cost from their data",
      "heroLabel": "Annualized recurring drain",
      "story": "2 specific sentences naming their subscriptions and what cutting 1-2 would fund.",
      "highlight": "1-line crisp takeaway"
    },
    {
      "kicker": "CHAPTER IV • QUIET WINS",
      "headline": "Headline celebrating resisted impulses, net worth growth, or debt cleared",
      "heroStat": "Formatted net worth gain or resisted total",
      "heroLabel": "Short caption",
      "story": "2 rewarding sentences highlighting their strongest financial habit in 2026.",
      "highlight": "1-line crisp takeaway"
    },
    {
      "kicker": "CHAPTER V • 2027 VAULT BLUEPRINT",
      "headline": "Three bold, concrete moves for next year",
      "heroStat": "Projected 2027 savings or debt-free milestone",
      "heroLabel": "2027 Opportunity",
      "story": "1 crisp opening line setting the tone for 2027.",
      "moves": [
        "Specific number-backed move #1",
        "Specific number-backed move #2",
        "Specific number-backed move #3"
      ]
    }
  ],
  "shareQuote": "A punchy 10-14 word privacy-safe quote with NO exact dollar/rupee balances (percentages or habits only)."
}`;

  try {
    const result = await callGateway({
      preferred: provider,
      systemPrompt,
      userPrompt,
      maxTokens: 1200,
      jsonMode: true
    });
    const dossier = extractJSON(result.text);
    if (!dossier || !Array.isArray(dossier.slides) || dossier.slides.length < 3) {
      throw new Error('Malformed dossier JSON from model');
    }
    return jsonResponse({
      ok: true,
      dossier,
      meta: {
        provider: result.provider,
        providerLabel: result.providerLabel,
        model: result.model,
        fallbackUsed: result.fallbackUsed,
        latencyMs: result.latencyMs
      }
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || 'AI Gateway request failed' }, 502);
  }
};

export const config = {
  path: '/api/unwrap-year'
};
