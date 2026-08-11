import { afterEach, describe, expect, test } from 'vitest';
import { getConfiguredProvider, getConfiguredProviderName } from './providerRegistry.js';

const originalGeminiApiKey = process.env.GEMINI_API_KEY;
const originalGoogleApiKey = process.env.GOOGLE_API_KEY;

function resetEnv() {
  if (typeof originalGeminiApiKey === 'undefined') {
    delete process.env.GEMINI_API_KEY;
  } else {
    process.env.GEMINI_API_KEY = originalGeminiApiKey;
  }

  if (typeof originalGoogleApiKey === 'undefined') {
    delete process.env.GOOGLE_API_KEY;
  } else {
    process.env.GOOGLE_API_KEY = originalGoogleApiKey;
  }
}

afterEach(() => {
  resetEnv();
});

describe('providerRegistry', () => {
  test('returns no provider when credentials are missing', () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    expect(getConfiguredProviderName()).toBe('');
    expect(getConfiguredProvider()).toBeNull();
  });

  test('selects Gemini provider when GEMINI_API_KEY is configured', () => {
    process.env.GEMINI_API_KEY = 'test-gemini-key';
    delete process.env.GOOGLE_API_KEY;

    const provider = getConfiguredProvider();

    expect(getConfiguredProviderName()).toBe('gemini');
    expect(provider).toBeTruthy();
    expect(provider.id).toBe('gemini');
    expect(provider.model).toBe('gemini-3.1-flash-image');
    expect(typeof provider.generate).toBe('function');
  });

  test('uses GOOGLE_API_KEY as fallback credential', () => {
    delete process.env.GEMINI_API_KEY;
    process.env.GOOGLE_API_KEY = 'fallback-key';

    const provider = getConfiguredProvider();

    expect(getConfiguredProviderName()).toBe('gemini');
    expect(provider).toBeTruthy();
    expect(provider.id).toBe('gemini');
  });
});
