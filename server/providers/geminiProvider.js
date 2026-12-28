import { IMAGE_PROVIDERS } from '../../shared/imageProviders.js';

const DEFAULT_MODEL = IMAGE_PROVIDERS.gemini.model;
const DEFAULT_TIMEOUT_MS = 120000;
const GEMINI_INTERACTIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';

function toStringValue(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function toPositiveInt(value, fallback = 1) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }

  return Math.max(1, Math.floor(value));
}

function normalizeWhitespace(value) {
  return toStringValue(value)
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDataUrl(dataUrl) {
  const trimmed = toStringValue(dataUrl).trim();
  if (!trimmed) {
    return null;
  }

  const match = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(trimmed);
  if (!match) {
    return null;
  }

  const mimeType = match[1].toLowerCase();
  const data = match[2].replace(/\s+/g, '');

  if (!mimeType || !data) {
    return null;
  }

  return {
    mimeType,
    data,
  };
}

function referenceLabel(index) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (index < alphabet.length) {
    return `REFERENCE ${alphabet[index]}`;
  }

  return `REFERENCE ${index + 1}`;
}

function buildGlobalPromptInstruction(providerRequest) {
  const prompt = normalizeWhitespace(providerRequest?.prompt);
  const outputCount = toPositiveInt(providerRequest?.outputCount, 1);

  return [
    'GLOBAL GENERATION TASK',
    prompt || 'Generate an image based on the provided references and composition guidance.',
    `Requested outputs: ${outputCount}. Generate up to this many distinct image variations when possible.`,
    'Respect semantic roles in each reference block and use the composition guide for framing and spatial layout.',
  ].join('\n');
}

function buildReferenceInstruction(reference, index) {
  const label = referenceLabel(index);
  const roleType = normalizeWhitespace(reference?.role?.type) || 'Unspecified role';
  const rolePurpose = normalizeWhitespace(reference?.role?.purpose) || 'No explicit purpose provided';
  const name = normalizeWhitespace(reference?.name);
  const description = normalizeWhitespace(reference?.description);
  const globalInstruction = normalizeWhitespace(reference?.instructions?.global);

  const lines = [
    `${label} - ${roleType.toUpperCase()}`,
    `Reference id: ${normalizeWhitespace(reference?.id) || 'unknown-reference'}`,
    `Purpose: ${rolePurpose}`,
  ];

  if (name) {
    lines.push(`Name: ${name}`);
  }

  if (description) {
    lines.push(`Description: ${description}`);
  }

  if (globalInstruction) {
    lines.push(`Additional instructions: ${globalInstruction}`);
  }

  const annotationInstructions = Array.isArray(reference?.instructions?.annotationInstructions)
    ? reference.instructions.annotationInstructions
        .map((item) => ({
          id: normalizeWhitespace(item?.id),
          instruction: normalizeWhitespace(item?.instruction),
        }))
        .filter((item) => item.instruction)
    : [];

  if (annotationInstructions.length > 0) {
    lines.push('Annotations:');
    for (const instruction of annotationInstructions) {
      const annotationId = instruction.id || 'unknown-annotation';
      lines.push(
        `- Annotation ${annotationId}: ${instruction.instruction}. The highlighted region in this reference image is directly relevant to this instruction.`
      );
    }
  }

  lines.push('Use this reference according to the role and purpose above.');

  return lines.join('\n');
}

function chooseReferenceImageDataUrl(reference) {
  const annotationInstructions = Array.isArray(reference?.instructions?.annotationInstructions)
    ? reference.instructions.annotationInstructions.filter((item) => normalizeWhitespace(item?.instruction))
    : [];

  const annotatedDataUrl = toStringValue(reference?.images?.annotatedDataUrl, '').trim();
  const originalDataUrl = toStringValue(reference?.images?.originalDataUrl, '').trim();

  if (annotationInstructions.length > 0 && annotatedDataUrl) {
    return annotatedDataUrl;
  }

  if (originalDataUrl) {
    return originalDataUrl;
  }

  return annotatedDataUrl || '';
}

function buildCompositionInstruction(providerRequest) {
  const sketch = providerRequest?.composition?.sketch;
  const width = Number.isFinite(sketch?.width) ? Math.floor(sketch.width) : null;
  const height = Number.isFinite(sketch?.height) ? Math.floor(sketch.height) : null;

  const dimensionText = width && height ? `${width}x${height}` : 'unknown dimensions';

  return [
    'COMPOSITION GUIDE',
    `The next image is a composition sketch (${dimensionText}).`,
    'Use it as a layout guide for composition, spatial arrangement, approximate positioning, and framing.',
    'Treat this sketch as structural guidance, not as a character identity or environment style reference.',
  ].join('\n');
}

export function buildGeminiInteractionRequest(providerRequest) {
  const input = [];

  input.push({
    type: 'text',
    text: buildGlobalPromptInstruction(providerRequest),
  });

  const references = Array.isArray(providerRequest?.references) ? providerRequest.references : [];

  references.forEach((reference, index) => {
    input.push({
      type: 'text',
      text: buildReferenceInstruction(reference, index),
    });

    const imageData = parseDataUrl(chooseReferenceImageDataUrl(reference));
    if (imageData) {
      input.push({
        type: 'image',
        mime_type: imageData.mimeType,
        data: imageData.data,
      });
    }
  });

  const compositionData = parseDataUrl(providerRequest?.composition?.sketch?.imageDataUrl);
  if (compositionData) {
    input.push({
      type: 'text',
      text: buildCompositionInstruction(providerRequest),
    });

    input.push({
      type: 'image',
      mime_type: compositionData.mimeType,
      data: compositionData.data,
    });
  }

  return {
    model: DEFAULT_MODEL,
    input,
    response_format: {
      type: 'image',
      mime_type: 'image/png',
    },
  };
}

function toImageDataUrl(mimeType, data) {
  const normalizedMimeType = normalizeWhitespace(mimeType) || 'image/png';
  const normalizedData = normalizeWhitespace(data);
  if (!normalizedData) {
    return '';
  }

  return `data:${normalizedMimeType};base64,${normalizedData}`;
}

function extractModelOutputSteps(responsePayload) {
  // The REST API returns steps. Keep support for older output envelopes.
  const steps = responsePayload?.steps ?? responsePayload?.output;
  if (!Array.isArray(steps)) return [];
  return steps.filter((step) => step && step.type === 'model_output');
}

function extractImageBlocks(responsePayload) {
  const extracted = [];

  const directImageData = responsePayload?.output_image?.data;
  if (typeof directImageData === 'string' && directImageData.trim()) {
    extracted.push({
      mimeType: toStringValue(responsePayload?.output_image?.mime_type, 'image/png'),
      data: directImageData,
    });
  }

  if (extracted.length) return extracted;

  const modelOutputSteps = extractModelOutputSteps(responsePayload);
  for (const step of modelOutputSteps) {
    const contentBlocks = Array.isArray(step.content) ? step.content : [];

    for (const contentBlock of contentBlocks) {
      if (!contentBlock || contentBlock.type !== 'image') {
        continue;
      }

      const data = toStringValue(contentBlock.data, '');
      if (!data.trim()) {
        continue;
      }

      extracted.push({
        mimeType: toStringValue(contentBlock.mime_type, 'image/png'),
        data,
      });
    }
  }

  if (extracted.length) return extracted;

  const candidateList = Array.isArray(responsePayload?.candidates) ? responsePayload.candidates : [];
  for (const candidate of candidateList) {
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    for (const part of parts) {
      const inlineData = part?.inlineData;
      if (!inlineData || typeof inlineData?.data !== 'string' || !inlineData.data.trim()) {
        continue;
      }

      extracted.push({
        mimeType: toStringValue(inlineData?.mimeType, 'image/png'),
        data: inlineData.data,
      });
    }
  }

  return extracted;
}

function normalizeGeminiSuccessResponse({ responsePayload, providerId, model }) {
  const images = extractImageBlocks(responsePayload).filter(({ mimeType }) =>
    /^image\/(png|jpeg|webp)$/i.test(mimeType)
  );

  if (images.length < 1) {
    return {
      success: false,
      code: 'PROVIDER_INVALID_RESPONSE',
      outputs: [],
      error: 'Gemini response did not include any images.',
    };
  }

  const createdAt = new Date().toISOString();
  const outputs = images.map((image, index) => ({
    id: `${providerId}-output-${index + 1}-${Date.now()}`,
    createdAt,
    status: 'completed',
    imageDataUrl: toImageDataUrl(image.mimeType, image.data),
    provider: providerId,
    model,
    error: null,
  }));

  return {
    success: true,
    outputs,
  };
}

function errorCodeFromStatus(status) {
  if (status === 400 || status === 404 || status === 422) {
    return 'PROVIDER_INVALID_REQUEST';
  }

  if (status === 401 || status === 403) {
    return 'PROVIDER_AUTH_FAILED';
  }

  if (status === 429) {
    return 'PROVIDER_RATE_LIMITED';
  }

  if (status >= 500) {
    return 'PROVIDER_UNAVAILABLE';
  }

  return 'PROVIDER_EXECUTION_FAILED';
}

function sanitizeErrorMessage(message, fallback, apiKey) {
  const text = normalizeWhitespace(message).replaceAll(apiKey, '[redacted]');
  return text || fallback;
}

async function parseJsonSafely(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

export function createGeminiProvider({
  apiKey,
  model = DEFAULT_MODEL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
} = {}) {
  const providerId = 'gemini';
  const resolvedApiKey = toStringValue(apiKey, '').trim();

  return {
    id: providerId,
    model,
    async generate(providerRequest) {
      if (!resolvedApiKey) {
        return {
          success: false,
          code: 'PROVIDER_NOT_CONFIGURED',
          outputs: [],
          error: 'Gemini API key is not configured.',
        };
      }

      if (typeof fetchImpl !== 'function') {
        return {
          success: false,
          code: 'PROVIDER_EXECUTION_FAILED',
          outputs: [],
          error: 'Fetch API is not available in the server runtime.',
        };
      }

      const requestBody = buildGeminiInteractionRequest(providerRequest);
      requestBody.model = model;

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetchImpl(GEMINI_INTERACTIONS_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Api-Revision': '2026-05-20',
            'x-goog-api-key': resolvedApiKey,
          },
          body: JSON.stringify(requestBody),
          signal: controller.signal,
        });

        if (!response.ok) {
          const payload = await parseJsonSafely(response);
          const providerMessage = payload?.error?.message ?? payload?.message ?? '';
          const details = payload?.error?.details;
          const invalidKey = Array.isArray(details) && details.some((detail) => detail?.reason === 'API_KEY_INVALID');

          return {
            success: false,
            code: invalidKey
              ? 'PROVIDER_AUTH_FAILED'
              : errorCodeFromStatus(response.status),
            outputs: [],
            error: sanitizeErrorMessage(
              providerMessage,
              `Gemini request failed with status ${response.status}.`,
              resolvedApiKey
            ),
          };
        }

        const responsePayload = await parseJsonSafely(response);
        return normalizeGeminiSuccessResponse({
          responsePayload,
          providerId,
          model,
        });
      } catch (error) {
        if (error?.name === 'AbortError') {
          return {
            success: false,
            code: 'PROVIDER_TIMEOUT',
            outputs: [],
            error: 'Gemini request timed out.',
          };
        }

        return {
          success: false,
          code: 'PROVIDER_EXECUTION_FAILED',
          outputs: [],
          error: sanitizeErrorMessage(error?.message, 'Gemini request failed unexpectedly.', resolvedApiKey),
        };
      } finally {
        clearTimeout(timeoutHandle);
      }
    },
  };
}
