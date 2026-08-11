function toStringValue(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function normalizeOutputStatus(value) {
  const allowedStatuses = new Set(['pending', 'generating', 'completed', 'failed']);
  return allowedStatuses.has(value) ? value : 'completed';
}

function normalizeOutput(output, index, provider, model) {
  if (!output || typeof output !== 'object') {
    return null;
  }

  const createdAt = typeof output.createdAt === 'string' ? output.createdAt : new Date().toISOString();

  return {
    id: toStringValue(output.id, `output-${index + 1}-${Date.now()}`),
    createdAt,
    status: normalizeOutputStatus(toStringValue(output.status, 'completed')),
    imageDataUrl: toStringValue(output.imageDataUrl, ''),
    provider: toStringValue(output.provider, provider ?? ''),
    model: toStringValue(output.model, model ?? ''),
    error:
      output.error && typeof output.error === 'object'
        ? {
            code: toStringValue(output.error.code, ''),
            message: toStringValue(output.error.message, ''),
          }
        : null,
  };
}

export function normalizeProviderExecutionResult({ provider = null, model = null, result }) {
  if (!result || typeof result !== 'object') {
    return {
      success: false,
      code: 'PROVIDER_INVALID_RESPONSE',
      provider,
      model,
      outputs: [],
      error: 'Provider returned an invalid response.',
    };
  }

  const success = Boolean(result.success);
  const outputs = Array.isArray(result.outputs)
    ? result.outputs
        .map((output, index) => normalizeOutput(output, index, provider, model))
        .filter(Boolean)
    : [];

  if (!success) {
    return {
      success: false,
      code: toStringValue(result.code, 'PROVIDER_EXECUTION_FAILED'),
      provider,
      model,
      outputs,
      error: toStringValue(result.error, 'Provider execution failed.'),
    };
  }

  return {
    success: true,
    code: null,
    provider,
    model,
    outputs,
    error: null,
  };
}
