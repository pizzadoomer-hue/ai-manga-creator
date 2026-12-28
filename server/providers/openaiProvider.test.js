// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { PNG } from 'pngjs';
import { handleGenerationExecuteRoute } from '../routes/generations.js';
import { createOpenAIProvider } from './openaiProvider.js';
import { compileGenerationRequest } from '../executor/compileGenerationRequest.js';

const png = PNG.sync.write(new PNG({ width: 2, height: 2 })).toString('base64');
const image = `data:image/png;base64,${png}`;
const base = {
  id: 'test',
  prompt: 'A lantern in a cavern',
  outputCount: 2,
  selectedReferenceIds: [],
  referenceSnapshots: [],
  compositionSnapshot: { width: 64, height: 48, persistedState: { strokes: [] } },
};
const execute = (changes = {}) => handleGenerationExecuteRoute({
  method: 'POST',
  pathname: '/api/generations/test/execute',
  body: { generation: { ...base, ...changes } },
});

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'openai-fixture');
  vi.stubEnv('GEMINI_API_KEY', 'gemini-fixture');
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({
    data: [{ b64_json: png }, { b64_json: png }],
  })));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test('defaults to OpenAI generations for text and returns distinct PNG results', async () => {
  const { body } = await execute();
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('https://api.openai.com/v1/images/generations');
  expect(options.headers.Authorization).toBe('Bearer openai-fixture');
  expect(JSON.parse(options.body)).toEqual({
    model: 'gpt-image-2.6-flare', prompt: base.prompt, n: 2,
    output_format: 'png', size: '1536x864', quality: 'medium',
  });
  expect(body).toMatchObject({ success: true, provider: 'openai', model: 'gpt-image-2.6-flare' });
  expect(body.outputs).toHaveLength(2);
  expect(body.outputs[0].id).not.toBe(body.outputs[1].id);
  expect(body.outputs[0].imageDataUrl).toBe(image);
});

test('sends the annotated reference, its instructions and the sketch in the stated order', async () => {
  await execute({
    provider: 'openai',
    selectedReferenceIds: ['sid'],
    referenceSnapshots: [{
      id: 'sid', name: 'Sid', type: 'Character', purpose: 'Appearance',
      aiInstructions: 'Keep silhouette', originalImageDataUrl: 'data:image/png;base64,AAAA',
      annotatedImageDataUrl: image, annotations: [{ color: '#ff0000', instruction: 'Keep the rune' }],
    }],
    compositionSnapshot: {
      width: 64, height: 48, persistedState: { strokes: [{ points: [{ x: 0.5, y: 0.5 }] }] },
    },
  });
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('https://api.openai.com/v1/images/edits');
  const body = JSON.parse(options.body);
  expect(body.store).toBe(false);
  expect(body.images).toHaveLength(2);
  expect(body.images[0].image_url).toBe(image);
  expect(body.images[1].image_url).toMatch(/^data:image\/png;base64,/);
  expect(body.prompt).toContain('Image 1 is a reference. Sid · Character · Appearance · Keep silhouette');
  expect(body.prompt).toContain('#ff0000: Keep the rune');
  expect(body.prompt).toContain('Image 2 is the layout sketch');
});

test('explicit Gemini sends the request only to Google', async () => {
  fetch.mockResolvedValueOnce(Response.json({ output_image: { data: png } }));
  const { body } = await execute({ provider: 'gemini' });
  expect(body).toMatchObject({ success: true, provider: 'gemini' });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toContain('generativelanguage.googleapis.com');
  expect(fetch.mock.calls[0][1].headers['x-goog-api-key']).toBe('gemini-fixture');
});

test('missing selected key never silently sends content to the alternative provider', async () => {
  vi.stubEnv('OPENAI_API_KEY', '');
  const { body } = await execute({ provider: 'openai' });
  expect(body.code).toBe('PROVIDER_NOT_CONFIGURED');
  expect(fetch).not.toHaveBeenCalled();
});

test.each([{ provider: '__proto__' }, { provider: null }, { outputCount: 9 }, { outputCount: 1.5 }])(
  'rejects invalid routing or count before billing %j', async (changes) => {
    expect((await execute(changes)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  }
);

test('rejects empty requests, remote inputs and excessive reference counts locally', async () => {
  expect((await execute({ prompt: '' })).body.code).toBe('EMPTY_PROMPT');
  const invalid = { originalImageDataUrl: 'https://example.invalid/image.png' };
  expect((await execute({ referenceSnapshots: [invalid] })).body.code).toBe('UNSUPPORTED_REFERENCE');
  const many = Array(17).fill({ originalImageDataUrl: image });
  expect((await execute({ referenceSnapshots: many })).body.code).toBe('TOO_MANY_IMAGES');
  expect(fetch).not.toHaveBeenCalled();
});

test.each([
  [401, 'invalid_api_key', 'PROVIDER_AUTH_FAILED'],
  [429, 'rate_limit_exceeded', 'PROVIDER_RATE_LIMITED'],
  [429, 'insufficient_quota', 'PROVIDER_QUOTA'],
  [400, 'content_policy_violation', 'PROVIDER_MODERATION'],
  [503, '', 'PROVIDER_UNAVAILABLE'],
  [200, '', 'PROVIDER_INVALID_RESPONSE'],
])('normalizes %s %s without echoing secrets or retrying', async (status, code, expected) => {
  fetch.mockResolvedValueOnce(Response.json({ error: { code, message: 'openai-fixture' } }, { status }));
  const { body } = await execute();
  expect(body.code).toBe(expected);
  expect(JSON.stringify(body)).not.toContain('openai-fixture');
  expect(fetch).toHaveBeenCalledTimes(1);
});

test('aborts on timeout without a second request', async () => {
  const fetchImpl = vi.fn((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  const provider = createOpenAIProvider({ apiKey: 'fixture', fetchImpl, timeoutMs: 5 });
  const result = await provider.generate(compileGenerationRequest({ generationId: 'test', generation: base }));
  expect(result.code).toBe('PROVIDER_TIMEOUT');
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});
