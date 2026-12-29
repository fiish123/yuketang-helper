import test from 'node:test';
import assert from 'node:assert/strict';
import { chatUrl, normalizeBase, isDeepSeekEndpoint, normalizeEffort, resolveEffort, DEFAULT_API_BASE } from '../src/solver.ts';

test('端点归一化：空值回落默认、去掉尾部斜杠', () => {
  assert.equal(normalizeBase(''), DEFAULT_API_BASE);
  assert.equal(normalizeBase('  '), DEFAULT_API_BASE);
  assert.equal(normalizeBase(' https://x.cn/v1/ '), 'https://x.cn/v1');
});

test('chatUrl 自动补 /chat/completions，且完整路径不重复拼接', () => {
  assert.equal(chatUrl('https://api.deepseek.com'), 'https://api.deepseek.com/chat/completions');
  assert.equal(chatUrl('https://api.deepseek.com/'), 'https://api.deepseek.com/chat/completions');
  assert.equal(chatUrl('https://x.cn/v1/'), 'https://x.cn/v1/chat/completions');
  assert.equal(chatUrl('https://x.cn/v1/chat/completions'), 'https://x.cn/v1/chat/completions');
  assert.equal(chatUrl('https://x.cn/v1/chat/completions/'), 'https://x.cn/v1/chat/completions');
});

test('推理强度归一化只接受 low/medium/high', () => {
  assert.equal(normalizeEffort('HIGH'), 'high');
  assert.equal(normalizeEffort(' medium '), 'medium');
  assert.equal(normalizeEffort('high '), 'high');
  assert.equal(normalizeEffort(''), '');
  assert.equal(normalizeEffort('ultra'), '');
  assert.equal(normalizeEffort(undefined), '');
});

test('未配置强度时：DeepSeek 默认 high，其他端点留空由服务商决定', () => {
  assert.equal(resolveEffort('https://api.deepseek.com/chat/completions', ''), 'high');
  assert.equal(resolveEffort('https://example.com/v1/chat/completions', ''), '');
  assert.equal(resolveEffort('https://example.com/v1/chat/completions', 'low'), 'low');
  assert.equal(resolveEffort('https://api.deepseek.com/chat/completions', 'medium'), 'medium');
  assert.equal(resolveEffort('https://example.com/v1/chat/completions', 'bogus'), '');
});

test('只有 DeepSeek 官方端点才发送 thinking/reasoning_effort', () => {
  assert.equal(isDeepSeekEndpoint('https://api.deepseek.com/chat/completions'), true);
  assert.equal(isDeepSeekEndpoint('https://deepseek.com/v1'), true);
  assert.equal(isDeepSeekEndpoint('https://api.deepseek.com.evil.cn/x'), false);
  assert.equal(isDeepSeekEndpoint('https://example.com/v1'), false);
  assert.equal(isDeepSeekEndpoint('not a url'), false);
});
