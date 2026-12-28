import { createGeminiProvider } from './geminiProvider.js';
import { createOpenAIProvider } from './openaiProvider.js';

function getKey(name) {
  if (name === 'openai') return process.env.OPENAI_API_KEY?.trim();
  if (name === 'gemini') return process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
}

export function getConfiguredProviderNames() {
  return ['openai', 'gemini'].filter((name) => getKey(name));
}

export function getConfiguredProviderName() {
  return getConfiguredProviderNames()[0] ?? '';
}

export function getConfiguredProvider(name = getConfiguredProviderName()) {
  const apiKey = getKey(name);
  if (!apiKey) return null;
  return name === 'openai' ? createOpenAIProvider({ apiKey }) : createGeminiProvider({ apiKey });
}
