// Public metadata only. Keys and all upstream requests stay on the Node server.
export const IMAGE_PROVIDERS = {
  openai: { label: 'OpenAI', model: 'gpt-image-2.6-flare', keyName: 'OPENAI_API_KEY' },
  gemini: { label: 'Gemini', model: 'gemini-3.1-flash-image', keyName: 'GEMINI_API_KEY' },
};

export function isImageProvider(value) {
  return typeof value === 'string' && Object.hasOwn(IMAGE_PROVIDERS, value);
}
