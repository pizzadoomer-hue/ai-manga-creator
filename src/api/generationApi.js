function toStringValue(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function normalizeExecutionResponse(payload) {
  if (!payload || typeof payload !== 'object') {
    return {
      success: false,
      code: 'INVALID_API_RESPONSE',
      provider: null,
      model: null,
      outputs: [],
      error: 'Generation API returned an invalid response.',
    };
  }

  return {
    success: Boolean(payload.success),
    code: payload.code ?? null,
    provider: payload.provider ?? null,
    model: payload.model ?? null,
    outputs: Array.isArray(payload.outputs) ? payload.outputs : [],
    error: toStringValue(payload.error, ''),
  };
}

export async function executeGeneration({ generationId, generation }) {
  if (typeof generationId !== 'string' || !generationId.trim()) {
    return {
      success: false,
      code: 'INVALID_GENERATION_ID',
      provider: null,
      model: null,
      outputs: [],
      error: 'A valid generation ID is required.',
    };
  }

  try {
    const response = await fetch(`/api/generations/${encodeURIComponent(generationId)}/execute`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ generation }),
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const normalized = normalizeExecutionResponse(payload);
      return {
        ...normalized,
        success: false,
        code: response.status === 413 ? 'PAYLOAD_TOO_LARGE' : normalized.code || `HTTP_${response.status}`,
        error: normalized.error || `Generation API request failed with status ${response.status}.`,
      };
    }

    return normalizeExecutionResponse(payload);
  } catch {
    return {
      success: false,
      code: 'EXECUTION_UNAVAILABLE',
      provider: null,
      model: null,
      outputs: [],
      error: 'Generation API is unavailable.',
    };
  }
}
