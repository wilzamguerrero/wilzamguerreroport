interface Env {
  FREEPI_TOKEN?: string;
  AI_MODEL?: string;
  OPENROUTER_API_KEY?: string;
  GEMINI_API_KEY?: string;
  GITHUB_AI_TOKEN?: string;
  OPENAI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
}

interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

const FREEPI_ROOT = 'https://api.freepi.ai';
const DEFAULT_CLIENT_VERSION = '0.6.21';
const VERSION_TTL_MS = 30 * 60_000;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 20;

const sessionCache = new Map<string, string>();
const ipHits = new Map<string, number[]>();
let cachedClientVersion = DEFAULT_CLIENT_VERSION;
let versionFetchedAt = 0;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const prev = (ipHits.get(ip) || []).filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (prev.length >= RATE_LIMIT_MAX) {
    ipHits.set(ip, prev);
    return false;
  }
  prev.push(now);
  ipHits.set(ip, prev);
  if (ipHits.size > 500) {
    for (const [k, v] of ipHits) {
      if (v.length === 0 || now - v[v.length - 1]! >= RATE_LIMIT_WINDOW_MS) ipHits.delete(k);
    }
  }
  return true;
}

async function sessionIdFor(key: string): Promise<string> {
  const seed = key.trim();
  const cached = sessionCache.get(seed);
  if (cached) return cached;

  const digest = await crypto.subtle.digest(
    'SHA-1',
    new TextEncoder().encode(`freepi:${seed}`)
  );
  const bytes = new Uint8Array(digest);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  sessionCache.set(seed, id);
  return id;
}

async function getFreePiClientVersion(token: string): Promise<string> {
  if (versionFetchedAt > 0 && Date.now() - versionFetchedAt < VERSION_TTL_MS) {
    return cachedClientVersion;
  }
  try {
    const res = await fetch(`${FREEPI_ROOT}/client-version`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'x-client-version': cachedClientVersion,
      },
    });
    versionFetchedAt = Date.now();
    if (res.ok) {
      const data = (await res.json()) as { latest?: string; min?: string };
      const latest = (data.latest || data.min || '').trim();
      if (latest) cachedClientVersion = latest;
    }
  } catch {
    versionFetchedAt = Date.now();
  }
  return cachedClientVersion;
}

function extractReply(choiceMessage: Record<string, unknown> | undefined): string {
  if (!choiceMessage) return '';
  if (typeof choiceMessage.content === 'string' && choiceMessage.content.trim()) {
    return choiceMessage.content.trim();
  }
  if (typeof choiceMessage.reasoning_content === 'string' && choiceMessage.reasoning_content.trim()) {
    return choiceMessage.reasoning_content.trim();
  }
  return '';
}

async function callFreePi(
  token: string,
  messages: ChatMessage[],
  model: string
): Promise<{ content: string; model: string }> {
  const sessionId = await sessionIdFor(token);
  const clientVersion = await getFreePiClientVersion(token);

  const doCall = () =>
    fetch(`${FREEPI_ROOT}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'x-session-id': sessionId,
        'x-client-version': clientVersion,
      },
      body: JSON.stringify({ model, messages, temperature: 0.4, max_tokens: 480 }),
    });

  let res = await doCall();
  if (res.status === 409) {
    await sleep(900);
    res = await doCall();
  }
  if (!res.ok) throw new Error(`free-pi HTTP ${res.status}`);
  const data = (await res.json()) as { choices?: Array<{ message?: Record<string, unknown> }> };
  const content = extractReply(data.choices?.[0]?.message);
  if (!content) throw new Error('Empty free-pi response');
  return { content, model };
}

async function callOpenAiCompat(
  url: string,
  token: string,
  messages: ChatMessage[],
  model: string,
  extraHeaders: Record<string, string> = {}
): Promise<{ content: string; model: string }> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...extraHeaders,
    },
    body: JSON.stringify({ model, messages, temperature: 0.4, max_tokens: 480 }),
  });
  if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
  const data = (await res.json()) as { choices?: Array<{ message?: Record<string, unknown> }> };
  const content = extractReply(data.choices?.[0]?.message);
  if (!content) throw new Error('Empty upstream response');
  return { content, model };
}

async function callGemini(
  apiKey: string,
  messages: ChatMessage[],
  systemPrompt: string,
  model: string
): Promise<{ content: string; model: string }> {
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(systemPrompt ? { systemInstruction: { parts: [{ text: systemPrompt }] } } : {}),
        contents,
        generationConfig: { temperature: 0.4, maxOutputTokens: 480 },
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const content = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text || '')
    .join('')
    .trim();
  if (!content) throw new Error('Empty Gemini response');
  return { content, model };
}

async function callAnthropic(
  apiKey: string,
  messages: ChatMessage[],
  systemPrompt: string,
  model: string
): Promise<{ content: string; model: string }> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 480,
      ...(systemPrompt ? { system: systemPrompt } : {}),
      messages: messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role, content: m.content })),
    }),
  });
  if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
  const data = (await res.json()) as { content?: Array<{ text?: string }> };
  const content = (data.content ?? [])
    .map((c) => c.text || '')
    .join('')
    .trim();
  if (!content) throw new Error('Empty Anthropic response');
  return { content, model };
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!checkRateLimit(ip)) {
    return json({ ok: false, fallback: true, error: 'Rate limit exceeded' }, 200);
  }

  let body: { messages?: ChatMessage[]; systemPrompt?: string; model?: string };
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, fallback: true, error: 'Invalid JSON body' }, 400);
  }

  const rawMessages = Array.isArray(body.messages) ? body.messages : [];
  const systemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt.trim() : '';
  const messages: ChatMessage[] = [
    ...(systemPrompt ? [{ role: 'system' as const, content: systemPrompt }] : []),
    ...rawMessages
      .filter((m) => m && typeof m.content === 'string' && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content.trim() })),
  ];

  if (messages.length === 0) {
    return json({ ok: false, fallback: true, error: 'No messages provided' }, 400);
  }

  const attempts: Array<{ name: string; run: () => Promise<{ content: string; model: string }> }> = [];

  if (env.FREEPI_TOKEN) {
    const m = body.model || env.AI_MODEL || 'deepseek-v4.1-flash';
    attempts.push({ name: 'freepi', run: () => callFreePi(env.FREEPI_TOKEN!, messages, m) });
  }
  if (env.OPENROUTER_API_KEY) {
    const m = body.model || env.AI_MODEL || 'deepseek/deepseek-chat-v3-0324:free';
    attempts.push({
      name: 'openrouter',
      run: () =>
        callOpenAiCompat('https://openrouter.ai/api/v1/chat/completions', env.OPENROUTER_API_KEY!, messages, m),
    });
  }
  if (env.GEMINI_API_KEY) {
    const m = body.model || env.AI_MODEL || 'gemini-2.5-flash';
    attempts.push({
      name: 'gemini',
      run: () => callGemini(env.GEMINI_API_KEY!, messages, systemPrompt, m),
    });
  }
  if (env.GITHUB_AI_TOKEN) {
    const m = body.model || env.AI_MODEL || 'gpt-4o-mini';
    attempts.push({
      name: 'github-models',
      run: () =>
        callOpenAiCompat('https://models.github.ai/inference/v1/chat/completions', env.GITHUB_AI_TOKEN!, messages, m),
    });
  }
  if (env.OPENAI_API_KEY) {
    const m = body.model || env.AI_MODEL || 'gpt-4o-mini';
    attempts.push({
      name: 'openai',
      run: () => callOpenAiCompat('https://api.openai.com/v1/chat/completions', env.OPENAI_API_KEY!, messages, m),
    });
  }
  if (env.ANTHROPIC_API_KEY) {
    const m = body.model || env.AI_MODEL || 'claude-3-5-haiku-latest';
    attempts.push({
      name: 'anthropic',
      run: () => callAnthropic(env.ANTHROPIC_API_KEY!, messages, systemPrompt, m),
    });
  }

  if (attempts.length === 0) {
    return json({ ok: false, fallback: true, error: 'No AI provider configured' }, 200);
  }

  let lastError = 'AI provider failed';
  for (const provider of attempts) {
    try {
      const result = await provider.run();
      return json({ ok: true, content: result.content, provider: provider.name, model: result.model });
    } catch (err: any) {
      lastError = err?.message || lastError;
    }
  }

  return json({ ok: false, fallback: true, error: lastError }, 200);
};
