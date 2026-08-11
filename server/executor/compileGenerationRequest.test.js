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
              { x: 5, y: 5 },
              { x: 30, y: 20 },
              { x: 50, y: 30 },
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

function countNonWhiteBmpPixels(dataUrl) {
  const base64 = dataUrl.split(',')[1] ?? '';
  const buffer = Buffer.from(base64, 'base64');
  const pixelOffset = buffer.readUInt32LE(10);
  const width = buffer.readInt32LE(18);
  const height = buffer.readInt32LE(22);
  const rowStride = Math.ceil((width * 3) / 4) * 4;

  let nonWhite = 0;
  for (let row = 0; row < height; row += 1) {
    const rowStart = pixelOffset + (row * rowStride);
    for (let col = 0; col < width; col += 1) {
      const pixelIndex = rowStart + (col * 3);
      const b = buffer[pixelIndex];
      const g = buffer[pixelIndex + 1];
      const r = buffer[pixelIndex + 2];
      if (!(r === 255 && g === 255 && b === 255)) {
        nonWhite += 1;
      }
    }
  }

  return nonWhite;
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
    expect(providerRequest.composition.sketch.imageDataUrl.startsWith('data:image/bmp;base64,'))
      .toBe(true);

    const nonWhitePixels = countNonWhiteBmpPixels(providerRequest.composition.sketch.imageDataUrl);
    expect(nonWhitePixels).toBeGreaterThan(0);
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
