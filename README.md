# AI Manga Creator

A browser editor for creating illustrated panels from reference images, written instructions and a composition sketch. React and Vite run the editor. A separate Node server sends generation requests to Gemini.

## Start in a private development environment

Use Node.js 22.12+ or 24 and run `npm ci`. In GitHub Codespaces, keep the forwarded ports private. The API has no user authentication or spending limits.

1. For live generation, set `GEMINI_API_KEY` as a server environment variable or Codespaces secret for this repository. The server also accepts `GOOGLE_API_KEY` as a fallback. Keep the key out of source files and browser variables. Restart the API after changing the key.
2. Run `npm run start:api` in one terminal. The default API port is 8787.
3. Run `npm start` in another terminal. Open port 3000 in your browser. Vite forwards requests under `/api` to the server.
4. Open `/api/health` on the editor's origin to check the connection. The `providerConfigured` flag only reports whether a key is present.

You can use the editor without a key. Generate, Retry and Regenerate send the prompt, selected references, instructions and composition to Gemini and may incur charges. The requested output count is a preference. The gallery shows the images actually returned.

## Create and reuse a panel

1. Open a project. In **References**, upload images and select **Use in generation** for the ones you want. Add instructions to explain which details matter.
2. Draw the layout in **Composition**. Check the preview in **Generation**, enter a prompt and choose **Generate**.
3. Click a thumbnail to open the full-screen preview. Press Escape or select **Close** to return. **Download** saves the original image.
4. **Use as reference** adds the image to Unfiled and selects it for the next generation. **Regenerate** and **Retry** use the original inputs and create a separate entry. To use edited inputs, select **Generate** instead.

Projects and images live in this browser's IndexedDB for the current site. Download important images before clearing storage or changing environments. Switching projects in one tab is supported. Keep that tab open during generation. Reloading interrupts the connection and the app never automatically resubmits a paid request.

## Verification

- `npm test -- --run` runs the automated suite with simulated provider responses.
- `npm run build` creates the production frontend in `dist/`. The frontend still needs a server routing `/api` to the Node API.
- For an optional live check, run `npm run check:gemini -- --live`. This sends one potentially billable request using a built-in test sketch and prompt. It verifies that the response decodes as a PNG and prints its dimensions. It does not read projects or store the generated image.
