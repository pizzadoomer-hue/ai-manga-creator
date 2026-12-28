# AI Manga Creator

A browser editor for creating illustrated panels from reference images, written instructions and a composition sketch. React and Vite run the editor. A separate Node server sends each generation request to the selected provider.

## Start in a private development environment

Use Node.js 22.12+ or 24 and run `npm ci`. In GitHub Codespaces, keep the forwarded ports private. The API has no user authentication or spending limits.

| Provider | Server secret | Image model |
| --- | --- | --- |
| OpenAI (primary) | `OPENAI_API_KEY` | `gpt-image-2.6-flare` |
| Gemini (alternative) | `GEMINI_API_KEY` or `GOOGLE_API_KEY` | `gemini-3.1-flash-image` |

1. For live generation, set a server environment variable or [Codespaces secret](https://github.com/settings/codespaces) for this repository. Only one key is needed. Create an [OpenAI API key](https://platform.openai.com/api-keys) in an API project with billing and model access. API use is billed separately from ChatGPT. Keep secrets out of the repository, prompts and browser variables. Restart the codespace or API process after changing secrets.
2. Run `npm run start:api` in one terminal. The default API port is 8787.
3. Run `npm start` in another terminal. Open port 3000 in your browser. Vite forwards requests under `/api` to the server.
4. Open `/api/health` on the editor's origin to check the connection. The `providers` list shows which keys are present. It does not check billing or model permissions.

The editor works without a key. OpenAI is selected by default when both keys are present. With only a Gemini key, Gemini is preselected. Use **Generation → Image provider** to choose. Generate, Retry and Regenerate may incur API charges. A failed request never switches providers or triggers an automatic retry.

OpenAI uses the Image API for text prompts and image edits for selected references or sketches. The editor sends up to 16 PNG, JPEG or WebP inputs including the sketch, with a 10 MB limit on the combined request to the local API. OpenAI requests medium-quality 1536 × 864 PNGs to match the 16:9 composition. The output count determines how many images OpenAI is asked to generate in a single request. Gemini treats the count as a preference. Start with one output.

## Create and reuse a panel

1. Open a project. In **References**, upload images and select **Use in generation** for the ones you want. Add instructions to explain which details matter.
2. Draw the layout in **Composition**. Check the preview in **Generation**, enter a prompt and choose **Generate**.
3. Click a thumbnail to open the full-screen preview. Press Escape or select **Close** to return. **Download** saves the original image.
4. **Use as reference** adds the image to Unfiled and selects it for the next generation. **Regenerate** and **Retry** reuse the original provider and saved inputs, even after changing the selector. Earlier unlabelled entries belong to Gemini. To use edited inputs, select **Generate** instead.

Projects and images live in this browser's IndexedDB for the current site. Download important images before clearing storage or changing environments. Switching projects in one tab is supported. Keep that tab open during generation. Reloading interrupts the connection and the app never automatically resubmits a paid request.

## Verification

- `npm test -- --run` runs the automated suite with simulated provider responses.
- `npm run build` creates the production frontend in `dist/`. The frontend still needs a server routing `/api` to the Node API.
- For an optional live check, run `npm run check:openai -- --live` or `npm run check:gemini -- --live`. This sends one potentially billable request using a built-in test sketch and prompt. It verifies that the response decodes as a PNG and prints its dimensions. It does not read projects or store the generated image.
