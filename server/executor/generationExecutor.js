import { normalizeProviderExecutionResult } from '../providers/aiProvider.js';
import { getConfiguredProvider, getConfiguredProviderName } from '../providers/providerRegistry.js';
import { compileGenerationRequest } from './compileGenerationRequest.js';

export async function executeGenerationRequest({ generationId, generationRequest }) {
  if (typeof generationId !== 'string' || !generationId.trim()) {
    throw new Error('A valid generationId is required.');
  }

  if (!generationRequest || typeof generationRequest !== 'object') {
    throw new Error('A valid generationRequest is required.');
  }

  const providerRequest = compileGenerationRequest({
    generationId,
    generation: generationRequest,
  });

  const provider = getConfiguredProvider();
  if (!provider) {
    const configuredProviderName = getConfiguredProviderName();

    if (configuredProviderName) {
      return {
        success: false,
        code: 'PROVIDER_NOT_AVAILABLE',
        provider: configuredProviderName,
        model: null,
        outputs: [],
        error: `Configured provider "${configuredProviderName}" is not available.`,
      };
    }

    return {
      success: false,
      code: 'PROVIDER_NOT_CONFIGURED',
      provider: null,
      model: null,
      outputs: [],
      error: 'No AI provider is configured.',
    };
  }

  try {
    const providerResult = await provider.generate(providerRequest);
    return normalizeProviderExecutionResult({
      provider: provider.id ?? provider.name ?? null,
      model: provider.model ?? null,
      result: providerResult,
    });
  } catch (error) {
    return {
      success: false,
      code: 'PROVIDER_EXECUTION_FAILED',
      provider: provider.id ?? provider.name ?? null,
      model: provider.model ?? null,
      outputs: [],
      error: error instanceof Error ? error.message : 'Provider execution failed.',
    };
  }
}
