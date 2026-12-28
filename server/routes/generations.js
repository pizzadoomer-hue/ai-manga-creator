import { isImageProvider } from '../../shared/imageProviders.js';
import { executeGenerationRequest } from '../executor/generationExecutor.js';

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toErrorResponse(code, error, details = null) {
  return {
    success: false,
    code,
    provider: null,
    model: null,
    outputs: [],
    error,
    details,
  };
}

function validateGenerationRequestShape(generationRequest) {
  const issues = [];

  if (!isPlainObject(generationRequest)) {
    return ['generation must be an object.'];
  }

  if (typeof generationRequest.prompt !== 'string') {
    issues.push('generation.prompt must be a string.');
  }

  if (generationRequest.provider !== undefined && !isImageProvider(generationRequest.provider)) {
    issues.push('Choose OpenAI or Gemini.');
  }

  if (!Number.isInteger(generationRequest.outputCount)
      || generationRequest.outputCount < 1 || generationRequest.outputCount > 8) {
    issues.push('generation.outputCount must be an integer from 1 to 8.');
  }

  if (!Array.isArray(generationRequest.selectedReferenceIds)) {
    issues.push('generation.selectedReferenceIds must be an array.');
  }

  if (!Array.isArray(generationRequest.referenceSnapshots)) {
    issues.push('generation.referenceSnapshots must be an array.');
  }

  if (!isPlainObject(generationRequest.compositionSnapshot)) {
    issues.push('generation.compositionSnapshot must be an object.');
  }

  return issues;
}

export function matchGenerationExecuteRoute(pathname) {
  const match = /^\/api\/generations\/([^/]+)\/execute$/.exec(pathname);
  if (!match) {
    return null;
  }

  return decodeURIComponent(match[1]);
}

export async function handleGenerationExecuteRoute({ method, pathname, body }) {
  if (method !== 'POST') {
    return null;
  }

  const generationId = matchGenerationExecuteRoute(pathname);
  if (!generationId) {
    return null;
  }

  if (!generationId.trim()) {
    return {
      status: 400,
      body: toErrorResponse('INVALID_GENERATION_ID', 'Generation ID is required.'),
    };
  }

  const generationRequest = body?.generation;
  const shapeIssues = validateGenerationRequestShape(generationRequest);
  if (shapeIssues.length > 0) {
    return {
      status: 400,
      body: toErrorResponse(
        'INVALID_GENERATION_REQUEST',
        'Generation request payload is invalid.',
        shapeIssues
      ),
    };
  }

  if (typeof generationRequest.id === 'string' && generationRequest.id !== generationId) {
    return {
      status: 400,
      body: toErrorResponse(
        'GENERATION_ID_MISMATCH',
        'Route generation ID does not match payload generation ID.'
      ),
    };
  }

  const executionResult = await executeGenerationRequest({
    generationId,
    generationRequest,
  });

  return {
    status: 200,
    body: executionResult,
  };
}
