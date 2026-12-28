import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { getConfiguredProvider, getConfiguredProviderName, getConfiguredProviderNames } from './providerRegistry.js';

beforeEach(() => {
  for (const key of ['OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY']) vi.stubEnv(key, '');
});

afterEach(() => vi.unstubAllEnvs());

test('returns no provider when credentials are missing or blank', () => {
  vi.stubEnv('OPENAI_API_KEY', '  ');
  expect(getConfiguredProviderName()).toBe('');
  expect(getConfiguredProvider()).toBeNull();
});

test.each(['GEMINI_API_KEY', 'GOOGLE_API_KEY'])('supports Gemini alone with %s', (key) => {
  vi.stubEnv(key, 'test-gemini');
  expect(getConfiguredProviderName()).toBe('gemini');
  expect(getConfiguredProvider()).toMatchObject({ id: 'gemini', model: 'gemini-3.1-flash-image' });
  expect(getConfiguredProvider('openai')).toBeNull();
});

test('OpenAI is primary and Gemini can be selected explicitly', () => {
  vi.stubEnv('OPENAI_API_KEY', 'test-openai');
  expect(getConfiguredProvider('gemini')).toBeNull();
  vi.stubEnv('GEMINI_API_KEY', 'test-gemini');
  expect(getConfiguredProviderNames()).toEqual(['openai', 'gemini']);
  expect(getConfiguredProvider()).toMatchObject({ id: 'openai', model: 'gpt-image-2.6-flare' });
  expect(getConfiguredProvider('gemini').id).toBe('gemini');
});
