import { describe, expect, test, vi } from 'vitest';
import { buildGeminiInteractionRequest, createGeminiProvider } from './geminiProvider.js';

function createProviderRequest(overrides = {}) {
  return {
    generationId: 'gen-1',
    prompt: 'Create a cinematic scene with Sid in the lab.',
    outputCount: 4,
    selectedReferenceIds: ['ref-char', 'ref-env', 'ref-prop'],
    references: [
      {
        id: 'ref-char',
        name: 'Sid',
        role: {
          type: 'Character',
          purpose: 'Character identity',
        },
        description: 'Main hero character sheet',
        instructions: {
          global: 'Preserve facial shape and jacket silhouette.',
          annotationInstructions: [
            { id: 'ann-1', instruction: 'Keep the scar above the left eyebrow.' },
          ],
        },
        images: {
          originalDataUrl: 'data:image/png;base64,T1JJR0lOQUwtQ0hBUg==',
          annotatedDataUrl: 'data:image/png;base64,QU5OT1RBVEVELUNIQVI=',
        },
      },
      {
        id: 'ref-env',
        name: 'Laboratory',
        role: {
          type: 'Environment',
          purpose: 'Setting and architecture',
        },
        description: 'Futuristic laboratory room.',
        instructions: {
          global: 'Use this as the background environment guide.',
          annotationInstructions: [],
        },
        images: {
          originalDataUrl: 'data:image/png;base64,T1JJR0lOQUwtRU5W',
          annotatedDataUrl: '',
        },
      },
      {
        id: 'ref-prop',
        name: 'Crystal',
        role: {
          type: 'Prop',
          purpose: 'Primary object of interest',
        },
        description: 'Glowing crystal prop.',
        instructions: {
          global: 'Keep the shape and glow pattern.',
          annotationInstructions: [],
        },
        images: {
          originalDataUrl: 'data:image/png;base64,T1JJR0lOQUwtUFJPUA==',
          annotatedDataUrl: '',
        },
      },
    ],
    composition: {
      sketch: {
        width: 1920,
        height: 1080,
        imageDataUrl: 'data:image/png;base64,Qk1QLVNLRVRDSA==',
      },
    },
    ...overrides,
  };
}

function getRequestBodyFromFetchMock(fetchMock) {
  const fetchCall = fetchMock.mock.calls[0];
  expect(fetchCall).toBeTruthy();
  const options = fetchCall[1] ?? {};
  return JSON.parse(options.body);
}

describe('buildGeminiInteractionRequest', () => {
  test('builds deterministic multimodal request with role-specific sections and composition guide', () => {
    const providerRequest = createProviderRequest();

    const interactionRequest = buildGeminiInteractionRequest(providerRequest);

    expect(interactionRequest.model).toBe('gemini-3.1-flash-image');
    expect(interactionRequest.response_format).toEqual({ type: 'image', mime_type: 'image/png' });

    const textBlocks = interactionRequest.input.filter((item) => item.type === 'text');
    const imageBlocks = interactionRequest.input.filter((item) => item.type === 'image');

    expect(textBlocks[0].text).toContain('GLOBAL GENERATION TASK');
    expect(textBlocks[0].text).toContain('Create a cinematic scene with Sid in the lab.');
    expect(textBlocks[0].text).toContain('Requested outputs: 4');

    const joinedText = textBlocks.map((block) => block.text).join('\n---\n');
    expect(joinedText).toContain('CHARACTER');
    expect(joinedText).toContain('ENVIRONMENT');
    expect(joinedText).toContain('PROP');
    expect(joinedText).toContain('Keep the scar above the left eyebrow.');
    expect(joinedText).toContain('highlighted region');
    expect(joinedText).toContain('COMPOSITION GUIDE');

    expect(imageBlocks).toHaveLength(4);
    expect(imageBlocks[0].data).toBe('QU5OT1RBVEVELUNIQVI=');
    expect(imageBlocks[1].data).toBe('T1JJR0lOQUwtRU5W');
    expect(imageBlocks[2].data).toBe('T1JJR0lOQUwtUFJPUA==');
    expect(imageBlocks[3].mime_type).toBe('image/png');
  });
});

describe('createGeminiProvider.generate', () => {
  test('returns one output per returned Gemini image and preserves provider metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        output: [
          {
            type: 'model_output',
            content: [
              { type: 'text', text: 'Done.' },
              { type: 'image', mime_type: 'image/png', data: 'SU1BR0UtMQ==' },
              { type: 'image', mime_type: 'image/png', data: 'SU1BR0UtMg==' },
            ],
          },
        ],
      }),
    });

    const provider = createGeminiProvider({
      apiKey: 'test-key',
      fetchImpl: fetchMock,
    });

    const result = await provider.generate(createProviderRequest());

    expect(result.success).toBe(true);
    expect(result.outputs).toHaveLength(2);
    expect(result.outputs[0].status).toBe('completed');
    expect(result.outputs[0].imageDataUrl).toBe('data:image/png;base64,SU1BR0UtMQ==');
    expect(result.outputs[0].provider).toBe('gemini');
    expect(result.outputs[0].model).toBe('gemini-3.1-flash-image');

    const requestBody = getRequestBodyFromFetchMock(fetchMock);
    expect(requestBody.model).toBe('gemini-3.1-flash-image');
    expect(requestBody.response_format).toEqual({ type: 'image', mime_type: 'image/png' });
  });

  test('handles fewer returned images without fabricating outputs', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        output: [
          {
            type: 'model_output',
            content: [{ type: 'image', mime_type: 'image/png', data: 'SU1BR0UtT05MWQ==' }],
          },
        ],
      }),
    });

    const provider = createGeminiProvider({
      apiKey: 'test-key',
      fetchImpl: fetchMock,
    });

    const result = await provider.generate(createProviderRequest({ outputCount: 4 }));

    expect(result.success).toBe(true);
    expect(result.outputs).toHaveLength(1);
  });

  test('returns normalized failure when Gemini response does not include images', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        output: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: 'No image generated.' }],
          },
        ],
      }),
    });

    const provider = createGeminiProvider({
      apiKey: 'test-key',
      fetchImpl: fetchMock,
    });

    const result = await provider.generate(createProviderRequest());

    expect(result.success).toBe(false);
    expect(result.code).toBe('PROVIDER_INVALID_RESPONSE');
  });

  test('normalizes provider authentication failures', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({
        error: { message: 'Invalid API key.' },
      }),
    });

    const provider = createGeminiProvider({
      apiKey: 'bad-key',
      fetchImpl: fetchMock,
    });

    const result = await provider.generate(createProviderRequest());

    expect(result.success).toBe(false);
    expect(result.code).toBe('PROVIDER_AUTH_FAILED');
    expect(result.error).toBe('Invalid API key.');
  });

  test('returns not-configured failure when api key is missing', async () => {
    const fetchMock = vi.fn();

    const provider = createGeminiProvider({
      apiKey: '',
      fetchImpl: fetchMock,
    });

    const result = await provider.generate(createProviderRequest());

    expect(result.success).toBe(false);
    expect(result.code).toBe('PROVIDER_NOT_CONFIGURED');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

test('extracts only model images from the Gemini REST steps envelope', async () => {
  const fetchImpl = vi.fn(async () => ({
    ok: true,
    json: async () => ({
      steps: [
        { type: 'user_input', content: [{ type: 'image', data: 'ignored' }] },
        { type: 'model_output', content: [{ type: 'image', mime_type: 'image/jpeg', data: 'YWJj' }] },
      ],
    }),
  }));
  const result = await createGeminiProvider({ apiKey: 'fixture', fetchImpl }).generate(createProviderRequest());
  expect(fetchImpl.mock.calls[0][1].headers['Api-Revision']).toBe('2026-05-20');
  expect(result.outputs).toHaveLength(1);
  expect(result.outputs[0].imageDataUrl).toBe('data:image/jpeg;base64,YWJj');
});

test('maps invalid-key responses without exposing credentials', async () => {
  const fetchImpl = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: { message: 'Rejected test-key', details: [{ reason: 'API_KEY_INVALID' }] } }),
  });
  const result = await createGeminiProvider({ apiKey: 'test-key', fetchImpl }).generate(createProviderRequest());
  expect(result.code).toBe('PROVIDER_AUTH_FAILED');
  expect(result.error).not.toContain('test-key');
});
