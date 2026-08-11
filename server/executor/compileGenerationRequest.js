import { rasterizeCompositionSnapshotToDataUrl } from './compositionRasterizer.js';

function toStringValue(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function toPositiveInt(value, fallback = 1) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(1, Math.floor(value));
}

function cloneJson(value, fallback) {
  try {
    return value == null ? fallback : JSON.parse(JSON.stringify(value));
  } catch {
    return fallback;
  }
}

function normalizeAnnotation(annotation) {
  if (!annotation || typeof annotation !== 'object') {
    return null;
  }

  return {
    id: toStringValue(annotation.id, ''),
    color: toStringValue(annotation.color || annotation.colour, ''),
    instruction: toStringValue(annotation.instruction, ''),
    strokes: cloneJson(Array.isArray(annotation.strokes) ? annotation.strokes : [], []),
  };
}

function normalizeReferenceRole(reference) {
  return {
    type: toStringValue(reference?.type, ''),
    purpose: toStringValue(reference?.purpose, ''),
  };
}

function normalizeReference(referenceSnapshot) {
  const annotations = Array.isArray(referenceSnapshot?.annotations)
    ? referenceSnapshot.annotations.map(normalizeAnnotation).filter(Boolean)
    : [];

  return {
    id: toStringValue(referenceSnapshot?.id, ''),
    name: toStringValue(referenceSnapshot?.name, ''),
    role: normalizeReferenceRole(referenceSnapshot),
    description: toStringValue(referenceSnapshot?.description, ''),
    instructions: {
      global: toStringValue(referenceSnapshot?.aiInstructions, ''),
      annotationInstructions: annotations
        .map((annotation) => ({ id: annotation.id, instruction: annotation.instruction }))
        .filter((entry) => entry.instruction),
    },
    images: {
      originalDataUrl: toStringValue(referenceSnapshot?.originalImageDataUrl, ''),
      annotatedDataUrl: toStringValue(referenceSnapshot?.annotatedImageDataUrl, ''),
    },
    annotations,
  };
}

export function compileGenerationRequest({ generationId, generation }) {
  if (typeof generationId !== 'string' || !generationId.trim()) {
    throw new Error('generationId is required to compile a provider request.');
  }

  if (!generation || typeof generation !== 'object') {
    throw new Error('generation is required to compile a provider request.');
  }

  const references = Array.isArray(generation.referenceSnapshots)
    ? generation.referenceSnapshots.map(normalizeReference)
    : [];

  const compositionSnapshot = cloneJson(generation.compositionSnapshot, {
    width: 1920,
    height: 1080,
    persistedState: {
      strokes: [],
      history: {
        undoStack: [],
        redoStack: [],
      },
    },
  });

  const compositionSketch = rasterizeCompositionSnapshotToDataUrl(compositionSnapshot);

  return {
    generationId,
    prompt: toStringValue(generation.prompt, ''),
    outputCount: toPositiveInt(generation.outputCount, 1),
    selectedReferenceIds: Array.isArray(generation.selectedReferenceIds)
      ? generation.selectedReferenceIds.filter((referenceId) => typeof referenceId === 'string')
      : [],
    references,
    composition: {
      width: compositionSketch.width,
      height: compositionSketch.height,
      sketch: compositionSketch,
      snapshot: compositionSnapshot,
    },
  };
}
