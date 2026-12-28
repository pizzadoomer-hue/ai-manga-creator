import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { handleGenerationExecuteRoute } from './routes/generations.js';
import { getConfiguredProviderNames } from './providers/providerRegistry.js';

const DEFAULT_PORT = 8787;
const MAX_BODY_BYTES = 10 * 1024 * 1024;

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(body);
}

function isBodyMethod(method) {
  return method === 'POST' || method === 'PUT' || method === 'PATCH';
}

async function readJsonBody(request) {
  if (!isBodyMethod(request.method ?? '')) {
    return null;
  }

  return new Promise((resolve, reject) => {
    let rawBody = '';

    request.on('data', (chunk) => {
      rawBody += chunk;
      if (rawBody.length > MAX_BODY_BYTES) {
        reject(new Error('Request body is too large.'));
      }
    });

    request.on('end', () => {
      if (!rawBody) {
        resolve(null);
        return;
      }

      try {
        resolve(JSON.parse(rawBody));
      } catch {
        reject(new Error('Request body must be valid JSON.'));
      }
    });

    request.on('error', (error) => {
      reject(error);
    });
  });
}

export function createApiServer() {
  return http.createServer(async (request, response) => {
    try {
      const host = request.headers.host ?? `localhost:${DEFAULT_PORT}`;
      const url = new URL(request.url ?? '/', `http://${host}`);

      if (request.method === 'GET' && (url.pathname === '/health' || url.pathname === '/api/health')) {
        const providers = getConfiguredProviderNames();
        sendJson(response, 200, {
          ok: true,
          service: 'generation-api',
          providerConfigured: providers.length > 0,
          providers,
          defaultProvider: providers[0] ?? 'openai',
        });
        return;
      }

      const body = await readJsonBody(request);
      const generationRouteResponse = await handleGenerationExecuteRoute({
        method: request.method ?? 'GET',
        pathname: url.pathname,
        body,
      });

      if (generationRouteResponse) {
        sendJson(response, generationRouteResponse.status, generationRouteResponse.body);
        return;
      }

      sendJson(response, 404, {
        success: false,
        code: 'NOT_FOUND',
        error: `No route found for ${request.method ?? 'GET'} ${url.pathname}.`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unexpected server error.';

      if (message === 'Request body is too large.') {
        sendJson(response, 413, {
          success: false,
          code: 'PAYLOAD_TOO_LARGE',
          error: message,
        });
        return;
      }

      if (message === 'Request body must be valid JSON.') {
        sendJson(response, 400, {
          success: false,
          code: 'INVALID_JSON',
          error: message,
        });
        return;
      }

      sendJson(response, 500, {
        success: false,
        code: 'INTERNAL_SERVER_ERROR',
        error: message,
      });
    }
  });
}

export function startApiServer({ port = Number(process.env.PORT || DEFAULT_PORT) } = {}) {
  const server = createApiServer();
  server.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`Generation API listening on port ${port}`);
  });
  return server;
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isDirectRun) {
  startApiServer();
}
