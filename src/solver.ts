import fs from 'node:fs';
import path from 'node:path';
import { getSettings, getSelectedLesson } from './config.ts';

export const DEFAULT_API_BASE = 'https://api.deepseek.com';
export const DEFAULT_MODEL = 'deepseek-flash';

export interface SolveResult {
  ok: boolean;
  answers: string[] | null;
  reason: string;
  raw: string;
  ms: number;
  usage?: unknown;
}

// 自定义端点：允许填服务根地址、以 / 结尾的地址，或完整的 .../chat/completions
export function normalizeBase(raw: unknown): string {
  const s = String(raw ?? '').trim().replace(/\/+$/, '');
  return s || DEFAULT_API_BASE;
}

export function getApiBase(): string {
  return normalizeBase(getSettings().apiBase || process.env.DS_API_BASE || DEFAULT_API_BASE);
}

export function chatUrl(base: string = getApiBase()): string {
  const b = normalizeBase(base);
  return /\/chat\/completions$/i.test(b) ? b : b + '/chat/completions';
}

export const EFFORT_VALUES = ['low', 'medium', 'high'] as const;

export function normalizeEffort(raw: unknown): string {
  const v = String(raw ?? '').trim().toLowerCase();
  return (EFFORT_VALUES as readonly string[]).includes(v) ? v : '';
}

// 未配置时：DeepSeek 官方维持原来的 high，其他端点交给上游默认（不发送该字段）
export function resolveEffort(endpoint: string, saved?: string): string {
  const v = normalizeEffort(saved !== undefined ? saved : getSettings().effort) || normalizeEffort(process.env.DS_EFFORT);
  if (v) return v;
  return isDeepSeekEndpoint(endpoint) ? 'high' : '';
}

// DeepSeek 官方端点才发送 thinking / reasoning_effort，其他 OpenAI 兼容端点保持最小字段
export function isDeepSeekEndpoint(url: string): boolean {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === 'deepseek.com' || h.endsWith('.deepseek.com');
  } catch { return false; }
}

export function getModel(): string {
  return String(getSettings().model || process.env.DS_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

export function getApiKey(): string {
  return String(getSettings().apiKey || process.env.DEEPSEEK_API_KEY || '').trim();
}

export function hasApiKey(): boolean {
  return !!getApiKey();
}

function loadKey(): string {
  const key = getApiKey();
  if (!key) throw new Error('未配置 API Key：请在 WebUI 右上角「设置」中填写，或设置 DEEPSEEK_API_KEY');
  return key;
}

function systemPrompt(): string {
  const course = String(getSelectedLesson().lessonName || '').trim();
  const hint = course ? '本课程是「' + course + '」。' : '';
  return hint + '看题图作答，只输出一个JSON对象，不要解释或markdown：{"answers":["A"]}。多选题输出全部正确选项。';
}

export function extractJSON(txt: string | null | undefined): any {
  if (!txt) return null;
  const s = String(txt).trim();
  try { const o = JSON.parse(s); if (o && typeof o === 'object') return o; } catch { /* ignore */ }
  const f = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (f) { try { const o = JSON.parse(f[1].trim()); if (o && typeof o === 'object') return o; } catch { /* ignore */ } }
  const start = s.indexOf('{');
  if (start >= 0) {
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < s.length; i++) {
      const c = s[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') { inStr = true; continue; }
      if (c === '{') depth++;
      else if (c === '}') { depth--; if (depth === 0) { try { const o = JSON.parse(s.slice(start, i + 1)); if (o && typeof o === 'object') return o; } catch { /* ignore */ } break; } }
    }
  }
  const m = s.match(/"answers"\s*:\s*\[([^\]]*)\]/);
  if (m) { const arr = [...m[1].matchAll(/[A-H]/gi)].map(x => x[0].toUpperCase()); if (arr.length) return { answers: arr, reason: '' }; }
  return null;
}

export function normalize(out: any): { answers: string[]; reason: string } | null {
  if (!out || !Array.isArray(out.answers)) return null;
  const answers: string[] = [...new Set<string>(out.answers.map((x: unknown) => String(x).trim().toUpperCase()).filter((x): x is string => /^[A-H]$/.test(x)))].sort();
  if (!answers.length) return null;
  return { answers, reason: String(out.reason || '').slice(0, 300) };
}

export async function solve(imagePath: string, opts: { effort?: string; temperature?: number; timeoutMs?: number; model?: string; signal?: AbortSignal } = {}): Promise<SolveResult> {
  const key = loadKey();
  const b64 = fs.readFileSync(imagePath).toString('base64');
  const ext = (path.extname(imagePath).replace('.', '') || 'webp').toLowerCase();
  const mime = ext === 'jpg' ? 'jpeg' : ext;
  const url = chatUrl();
  const body: Record<string, any> = {
    model: opts.model || getModel(),
    temperature: opts.temperature ?? 0,
    stream: false,
    messages: [
      { role: 'system', content: systemPrompt() },
      { role: 'user', content: [
        { type: 'image_url', image_url: { url: `data:image/${mime};base64,${b64}` } },
        { type: 'text', text: '输出答案JSON（只含 answers）' }
      ] }
    ]
  };
  const effort = normalizeEffort(opts.effort) || resolveEffort(url);
  if (isDeepSeekEndpoint(url)) {
    body.thinking = { type: 'enabled' };
    body.reasoning_effort = effort || 'high';
  } else if (effort) {
    body.reasoning_effort = effort;
  }
  const t0 = Date.now();
  const timeoutMs = Math.max(1000, Number(opts.timeoutMs) || 120000);
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal
    });
  } catch (e: any) {
    if (opts.signal?.aborted) throw e;
    if (timeout.aborted) throw new Error('解题超时（超过 ' + Math.round(timeoutMs / 1000) + ' 秒）');
    throw e;
  }
  let j: any;
  try {
    j = await res.json();
  } catch (e: any) {
    if (opts.signal?.aborted) throw e;
    if (timeout.aborted) throw new Error('解题超时（超过 ' + Math.round(timeoutMs / 1000) + ' 秒）');
    throw e;
  }
  const ms = Date.now() - t0;
  if (!res.ok || j.error) throw new Error('api ' + res.status + ' ' + JSON.stringify(j.error || j).slice(0, 200));
  const msg = j.choices?.[0]?.message || {};
  const out = normalize(extractJSON(msg.content));
  return { ok: !!out, answers: out ? out.answers : null, reason: out ? out.reason : '', raw: msg.content || '', ms, usage: j.usage };
}

export interface ApiTestResult {
  ok: boolean;
  endpoint: string;
  model: string;
  effort: string;
  ms: number;
  reply?: string;
  error?: string;
  usage?: unknown;
}

// 「测试 API」：用当前（或传入的）端点/模型发一次纯文本短请求，验证 Key、模型名和连通性
export async function testApi(opts: { apiKey?: string; apiBase?: string; model?: string; effort?: string; timeoutMs?: number } = {}): Promise<ApiTestResult> {
  const url = chatUrl(opts.apiBase || getApiBase());
  const model = String(opts.model || getModel()).trim() || DEFAULT_MODEL;
  const effort = normalizeEffort(opts.effort) || resolveEffort(url);
  const key = String(opts.apiKey || getApiKey()).trim();
  const t0 = Date.now();
  if (!key) return { ok: false, endpoint: url, model, effort, ms: 0, error: '未配置 API Key' };
  // high 档在上游可能要几十秒，测试按钮的等待窗口放宽到 60 秒
  const timeoutMs = Math.max(3000, Number(opts.timeoutMs) || 60000);
  try {
    const body: Record<string, any> = {
      model,
      messages: [{ role: 'user', content: '只回复两个字：收到' }],
      max_tokens: 32,
      temperature: 0,
      stream: false
    };
    if (effort) body.reasoning_effort = effort;
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs)
    });
    const text = await res.text();
    const ms = Date.now() - t0;
    let j: any = null;
    try { j = JSON.parse(text); } catch { /* 非 JSON 响应也照样报错 */ }
    if (!res.ok || (j && j.error)) {
      const detail = j?.error?.message || j?.error || j?.msg || j?.message || text;
      return { ok: false, endpoint: url, model, effort, ms, error: 'HTTP ' + res.status + ' · ' + String(detail).slice(0, 300) };
    }
    const reply = String(j?.choices?.[0]?.message?.content ?? '').trim();
    if (!reply) return { ok: false, endpoint: url, model, effort, ms, error: '响应里没有 choices[0].message.content：' + text.slice(0, 200) };
    return { ok: true, endpoint: url, model, effort, ms, reply: reply.slice(0, 200), usage: j?.usage };
  } catch (e: any) {
    const ms = Date.now() - t0;
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') {
      return { ok: false, endpoint: url, model, effort, ms, error: '请求超时（超过 ' + Math.round(timeoutMs / 1000) + ' 秒）' };
    }
    const cause = e?.cause ? String(e.cause.code || e.cause.message || e.cause) : '';
    const msg = String(e?.message || e) + (cause ? '（' + cause + '）' : '');
    return { ok: false, endpoint: url, model, effort, ms, error: msg.slice(0, 300) };
  }
}
