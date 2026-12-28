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

  // The default is only for clients without a provider selection. Never reroute
  // an explicit request to another service, even when its key is missing.
  const name = generationRequest.provider ?? getConfiguredProviderName();
  const provider = getConfiguredProvider(name);
  if (!provider) {
    return {
      success: false,
      code: 'PROVIDER_NOT_CONFIGURED',
      provider: name || null,
      model: null,
      outputs: [],
      error: 'The selected image provider is not configured.',
    };
  }

  try {
    const providerRequest = compileGenerationRequest({ generationId, generation: generationRequest });
    const providerResult = await provider.generate(providerRequest);
    return normalizeProviderExecutionResult({
      provider: provider.id ?? provider.name ?? null,
      model: provider.model ?? null,
      result: providerResult,
    });
  } catch {
    return {
      success: false,
      code: 'PROVIDER_EXECUTION_FAILED',
      provider: provider.id ?? provider.name ?? null,
      model: provider.model ?? null,
      outputs: [],
      error: 'Provider execution failed.',
    };
  }
}
