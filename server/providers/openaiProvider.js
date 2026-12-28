import { IMAGE_PROVIDERS } from '../../shared/imageProviders.js';

const MODEL = IMAGE_PROVIDERS.openai.model;
const API_ROOT = 'https://api.openai.com/v1/images';
const INPUT_IMAGE = /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i;

function failure(code, error) {
  return { success: false, code, error, outputs: [] };
}

function buildRequest(request) {
  const images = [];
  const instructions = [request.prompt.trim() || 'Illustrate a manga panel using the supplied visual guidance.'];

  for (const reference of request.references) {
    const { originalDataUrl, annotatedDataUrl } = reference.images;
    const annotated = reference.annotations.filter((item) => item.instruction.trim());
    const useMarkup = Boolean(annotated.length && annotatedDataUrl);
    const image = useMarkup ? annotatedDataUrl : originalDataUrl || annotatedDataUrl;
    if (!INPUT_IMAGE.test(image)) {
      return failure('UNSUPPORTED_REFERENCE', 'Use PNG, JPEG or WebP references.');
    }
    images.push({ image_url: image });
    const details = [
      reference.name, reference.role.type, reference.role.purpose,
      reference.description, reference.instructions.global,
    ].filter(Boolean);
    instructions.push(`Image ${images.length} is a reference. ${details.join(' · ')}`);
    if (useMarkup) {
      instructions.push('Use the highlights as guides. Omit the markings from the finished artwork.');
      for (const annotation of annotated) {
        instructions.push(`${annotation.color || 'Highlighted area'}: ${annotation.instruction}`);
      }
    }
  }

  const { sketch } = request.composition;
  if (sketch.hasStrokes) {
    images.push({ image_url: sketch.imageDataUrl });
    instructions.push(`Image ${images.length} is the layout sketch. Follow its framing and placement, without copying its drawing style.`);
  }
  if (images.length > 16) {
    return failure('TOO_MANY_IMAGES', 'OpenAI accepts up to 16 input images including the sketch.');
  }
  if (!images.length && !request.prompt.trim()) {
    return failure('EMPTY_PROMPT', 'Add a prompt, a reference or a sketch.');
  }

  const body = {
    model: MODEL,
    prompt: instructions.join('\n\n'),
    n: request.outputCount,
    size: '1536x864',
    quality: 'medium',
    output_format: 'png',
  };
  if (images.length) {
    return { endpoint: 'edits', body: { ...body, images, store: false } };
  }
  return { endpoint: 'generations', body };
}

// Do not pass upstream messages through. They can include credentials or submitted text.
function providerError(status, code) {
  if (code === 'insufficient_quota' || code === 'billing_hard_limit_reached') {
    return failure('PROVIDER_QUOTA', 'Check API credits and spending limits.');
  }
  if (code === 'content_policy_violation' || code === 'moderation_blocked') {
    return failure('PROVIDER_MODERATION', 'The request was declined.');
  }
  if (status === 401 || status === 403) return failure('PROVIDER_AUTH_FAILED', 'Check OpenAI access.');
  if (status === 429) return failure('PROVIDER_RATE_LIMITED', 'OpenAI rate limit reached.');
  if (status === 413) return failure('PAYLOAD_TOO_LARGE', 'Request too large.');
  if (status >= 500) return failure('PROVIDER_UNAVAILABLE', 'OpenAI unavailable.');
  return failure('PROVIDER_INVALID_REQUEST', 'OpenAI rejected the request.');
}

export function createOpenAIProvider({ apiKey, fetchImpl = globalThis.fetch, timeoutMs = 180000 } = {}) {
  const key = apiKey?.trim();
  return {
    id: 'openai',
    model: MODEL,
    async generate(request) {
      if (!key) return failure('PROVIDER_NOT_CONFIGURED', 'OpenAI is not configured.');
      const prepared = buildRequest(request);
      if (prepared.success === false) return prepared;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(`${API_ROOT}/${prepared.endpoint}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(prepared.body),
          signal: controller.signal,
          redirect: 'error',
        });
        const payload = await response.json().catch(() => null);
        if (controller.signal.aborted) return failure('PROVIDER_TIMEOUT', 'OpenAI timed out.');
        if (!response.ok) return providerError(response.status, payload?.error?.code);

        const outputs = [];
        for (const item of Array.isArray(payload?.data) ? payload.data : []) {
          const data = item?.b64_json;
          if (typeof data !== 'string' || !/^iVBORw0KGgo[a-z0-9+/]+={0,2}$/i.test(data)) continue;
          outputs.push({
            id: `${request.generationId}-openai-${outputs.length + 1}`,
            status: 'completed',
            imageDataUrl: `data:image/png;base64,${data}`,
            provider: 'openai',
            model: MODEL,
          });
        }
        if (!outputs.length) return failure('PROVIDER_INVALID_RESPONSE', 'OpenAI returned no usable image.');
        return { success: true, outputs };
      } catch {
        return controller.signal.aborted
          ? failure('PROVIDER_TIMEOUT', 'OpenAI timed out.')
          : failure('PROVIDER_UNAVAILABLE', 'Cannot reach OpenAI.');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
