import { createGeminiProvider } from './geminiProvider.js';

function toConfiguredProviderName(value) {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
}

export function getConfiguredProviderName() {
  const geminiApiKey = toConfiguredProviderName(process.env.GEMINI_API_KEY)
    || toConfiguredProviderName(process.env.GOOGLE_API_KEY);

  if (geminiApiKey) {
    return 'gemini';
  }

  return '';
}

export function getConfiguredProvider() {
  const geminiApiKey = toConfiguredProviderName(process.env.GEMINI_API_KEY)
    || toConfiguredProviderName(process.env.GOOGLE_API_KEY);

  if (!geminiApiKey) {
    return null;
  }

  return createGeminiProvider({
    apiKey: geminiApiKey,
  });
}
