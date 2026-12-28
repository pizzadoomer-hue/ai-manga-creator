// Explicit, opt-in live check. Never run from the ordinary test suite.
import { PNG } from 'pngjs';
import { handleGenerationExecuteRoute } from '../server/routes/generations.js';
import { getConfiguredProviderName } from '../server/providers/providerRegistry.js';

if (!getConfiguredProviderName()) {
  console.error('Set GEMINI_API_KEY on the server before running this check.');
  process.exitCode = 1;
} else if (!process.argv.includes('--live')) {
  console.error('This sends one potentially billable image request. Run npm run check:gemini -- --live to continue.');
  process.exitCode = 1;
} else {
  const generation = {
    id: 'check-gemini',
    prompt: 'Draw a small blue glass sphere on a table with a soft shadow in a simple ink illustration.',
    outputCount: 1,
    selectedReferenceIds: [],
    referenceSnapshots: [],
    compositionSnapshot: {
      width: 640,
      height: 360,
      persistedState: {
        strokes: [{ type: 'draw', brushSize: 2, points: [{ x: 0.1, y: 0.7 }, { x: 0.9, y: 0.7 }] }],
      },
    },
  };
  const { body } = await handleGenerationExecuteRoute({
    method: 'POST',
    pathname: `/api/generations/${generation.id}/execute`,
    body: { generation },
  });
  if (!body.success || !body.outputs.length) {
    console.error('Live check failed', body.code);
    process.exitCode = 1;
  } else {
    for (const output of body.outputs) {
      const png = PNG.sync.read(Buffer.from(output.imageDataUrl.split(',')[1], 'base64'));
      console.log(`Verified ${body.model} PNG (${png.width} × ${png.height})`);
    }
  }
}
