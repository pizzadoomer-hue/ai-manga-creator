import { PNG } from 'pngjs';
import { describe, expect, test } from 'vitest';
import { compileGenerationRequest } from './compileGenerationRequest.js';
import { executeGenerationRequest } from './generationExecutor.js';

function createSampleGeneration() {
  return {
    id: 'generation-123',
    prompt: 'Sid stands inside the laboratory while examining the strange crystal.',
    outputCount: 2,
    selectedReferenceIds: ['ref-char', 'ref-env'],
    referenceSnapshots: [
      {
        id: 'ref-char',
        name: 'Sid',
        type: 'Character',
        purpose: 'Character appearance',
        description: 'Main character design.',
        aiInstructions: 'Preserve silhouette and clothing shape.',
        originalImageDataUrl: 'data:image/png;base64,ORIGINAL1',
        annotatedImageDataUrl: 'data:image/png;base64,ANNOTATED1',
        annotations: [
          {
            id: 'ann-1',
            color: '#ef4444',
            instruction: 'Keep this face proportion.',
            strokes: [
              {
                color: '#ef4444',
                size: 3,
                points: [
                  { x: 10, y: 10 },
                  { x: 30, y: 30 },
                ],
              },
            ],
          },
        ],
      },
      {
        id: 'ref-env',
        name: 'Laboratory',
        type: 'Environment',
        purpose: 'Scene setting',
        description: 'Interior architecture and mood.',
        aiInstructions: 'Use as environment style guide.',
        originalImageDataUrl: 'data:image/png;base64,ORIGINAL2',
        annotatedImageDataUrl: '',
        annotations: [],
      },
    ],
    compositionSnapshot: {
      width: 64,
      height: 48,
      persistedState: {
        strokes: [
          {
            type: 'draw',
            color: '#000000',
            brushSize: 4,
            points: [
              { x: 0.1, y: 0.1 },
              { x: 0.5, y: 0.5 },
              { x: 0.75, y: 0.5 },
            ],
          },
        ],
        history: {
          undoStack: [],
          redoStack: [],
        },
      },
    },
  };
}

describe('compileGenerationRequest', () => {
  test('creates provider-neutral request from generation with semantic references', () => {
    const generation = createSampleGeneration();

    const providerRequest = compileGenerationRequest({
      generationId: generation.id,
      generation,
    });

    expect(providerRequest.generationId).toBe('generation-123');
    expect(providerRequest.prompt).toBe(generation.prompt);
    expect(providerRequest.outputCount).toBe(2);
    expect(providerRequest.selectedReferenceIds).toEqual(['ref-char', 'ref-env']);

    expect(providerRequest.references).toHaveLength(2);
    expect(providerRequest.references[0].role.type).toBe('Character');
    expect(providerRequest.references[0].role.purpose).toBe('Character appearance');
    expect(providerRequest.references[0].instructions.global).toBe(
      'Preserve silhouette and clothing shape.'
    );
    expect(providerRequest.references[0].instructions.annotationInstructions).toEqual([
      { id: 'ann-1', instruction: 'Keep this face proportion.' },
    ]);

    expect(providerRequest.references[0].images.originalDataUrl).toBe(
      'data:image/png;base64,ORIGINAL1'
    );
    expect(providerRequest.references[0].images.annotatedDataUrl).toBe(
      'data:image/png;base64,ANNOTATED1'
    );

    expect(providerRequest.references[0].annotations[0].instruction).toBe(
      'Keep this face proportion.'
    );
  });

  test('includes composition sketch image data with preserved dimensions and visible strokes', () => {
    const generation = createSampleGeneration();

    const providerRequest = compileGenerationRequest({
      generationId: generation.id,
      generation,
    });

    expect(providerRequest.composition.width).toBe(64);
    expect(providerRequest.composition.height).toBe(48);
    expect(providerRequest.composition.sketch.width).toBe(64);
    expect(providerRequest.composition.sketch.height).toBe(48);
    expect(providerRequest.composition.sketch.hasStrokes).toBe(true);
    expect(providerRequest.composition.sketch.imageDataUrl.startsWith('data:image/png;base64,'))
      .toBe(true);

    const png = PNG.sync.read(Buffer.from(providerRequest.composition.sketch.imageDataUrl.split(',')[1], 'base64'));
    expect([png.width, png.height]).toEqual([64, 48]);
    const pixel = (x, y) => [...png.data.subarray(4 * (y * png.width + x), 4 * (y * png.width + x) + 3)];
    expect(pixel(0, 0)).toEqual([255, 255, 255]);
    expect(pixel(40, 24)).toEqual([0, 0, 0]);
  });

  test('preserves colour and erasing in the rendered sketch', () => {
    const generation = createSampleGeneration();
    generation.compositionSnapshot.persistedState.strokes.push(
      { color: '#f00', brushSize: 5, points: [{ x: 0.5, y: 0.5 }] },
      { type: 'erase', brushSize: 1, points: [{ x: 0.5, y: 0.5 }] }
    );
    const { composition } = compileGenerationRequest({ generationId: generation.id, generation });
    const png = PNG.sync.read(Buffer.from(composition.sketch.imageDataUrl.split(',')[1], 'base64'));
    const offset = (24 * 64 + 32) * 4;
    expect([...png.data.subarray(offset, offset + 8)]).toEqual([255, 255, 255, 255, 255, 0, 0, 255]);
  });

  test('compresses the default blank composition to less than 50 KB', () => {
    const { composition } = compileGenerationRequest({ generationId: 'blank', generation: {} });
    expect(composition.sketch.imageDataUrl.length).toBeLessThan(50000);
  });

  test('provider-neutral request remains serializable and excludes runtime objects', () => {
    const generation = createSampleGeneration();

    const providerRequest = compileGenerationRequest({
      generationId: generation.id,
      generation,
    });

    const serialized = JSON.stringify(providerRequest);
    expect(typeof serialized).toBe('string');

    const parsed = JSON.parse(serialized);
    expect(parsed).not.toHaveProperty('image');
    expect(parsed).not.toHaveProperty('canvas');
    expect(parsed).not.toHaveProperty('context');
  });

  test('no-provider execution remains unchanged', async () => {
    const originalGeminiApiKey = process.env.GEMINI_API_KEY;
    const originalGoogleApiKey = process.env.GOOGLE_API_KEY;

    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    const generation = createSampleGeneration();

    try {
      const result = await executeGenerationRequest({
        generationId: generation.id,
        generationRequest: generation,
      });

      expect(result.success).toBe(false);
      expect(result.code).toBe('PROVIDER_NOT_CONFIGURED');
      expect(result.outputs).toEqual([]);
    } finally {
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
  });
});
