import { useEffect, useRef, useState } from 'react';
import { drawCanvasAction } from './DrawingCanvas';
import './GenerationGallery.css';

const errors = {
  PROVIDER_NOT_CONFIGURED: 'Gemini is not connected. Set GEMINI_API_KEY on the server and restart the API.',
  PROVIDER_AUTH_FAILED: 'Gemini rejected the API key. Check the key and its model permissions.',
  PROVIDER_RATE_LIMITED: 'Gemini reached a rate or quota limit. Check your quota or wait before retrying.',
  PROVIDER_TIMEOUT: 'Gemini timed out. Check usage before retrying, as the first request may still be billed.',
  PROVIDER_UNAVAILABLE: 'Gemini is temporarily unavailable. Try again later.',
  PROVIDER_INVALID_REQUEST: 'Gemini rejected the request. Check the reference formats, model access and prompt.',
  PROVIDER_INVALID_RESPONSE: 'Gemini returned no usable image. Try revising the prompt or references.',
  INVALID_GENERATION_REQUEST: 'The request is incomplete. Check your inputs and generate again.',
  PAYLOAD_TOO_LARGE: 'The request is too large. Select fewer references or use smaller images.',
  EXECUTION_UNAVAILABLE: 'Cannot reach the generation server. Check your connection and start the API.',
  INVALID_API_RESPONSE: 'The generation server did not respond correctly. Check that the API is running.',
  INTERRUPTED: 'This request was interrupted. Check usage before retrying, as it may have been billed.',
};

export function isDisplayableImage(src) {
  return typeof src === 'string' && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+={0,2}$/i.test(src);
}

export function CompositionPreview({ composition }) {
  const canvas = useRef(null);
  const { width, height, persistedState } = composition;
  const strokes = persistedState?.strokes;

  useEffect(() => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, width, height);
    for (const stroke of strokes) {
      drawCanvasAction(context, stroke, width, height, '#000', 4);
    }
  }, [strokes, width, height]);

  return strokes?.length ? (
    <canvas className="sketch-preview" ref={canvas} width={width} height={height} aria-label="Composition sketch" />
  ) : (
    <div className="sketch-empty">Sketch a layout in Composition to guide the framing.</div>
  );
}

function Download({ output, filename }) {
  const type = output.imageDataUrl.split(';', 1)[0].split('/')[1].toLowerCase();
  return (
    <a className="tool-button" href={output.imageDataUrl} download={`${filename}.${type === 'jpeg' ? 'jpg' : type}`}>
      Download
    </a>
  );
}

function Preview({ output, name, filename, onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      className="output-preview"
      aria-label={name}
      ref={dialog}
      onCancel={onClose}
      onClick={(event) => { if (event.target === dialog.current) onClose(); }}
    >
      <div className="gallery-row">
        <strong>{name}</strong>
        <Download output={output} filename={filename} />
        <button type="button" className="tool-button" onClick={onClose} autoFocus>Close</button>
      </div>
      <img src={output.imageDataUrl} alt={name} />
    </dialog>
  );
}

function Result({ output, name, filename, onUseReference }) {
  const [preview, setPreview] = useState(false);
  const [broken, setBroken] = useState(false);
  const [adding, setAdding] = useState(false);
  const loading = useRef(null);

  useEffect(() => () => {
    // Switching projects while an image decodes must cancel this selection.
    if (loading.current) loading.current.onload = loading.current.onerror = null;
  }, []);

  function addReference() {
    setAdding(true);
    const image = new Image();
    loading.current = image;
    image.onload = () => onUseReference(image, name);
    image.onerror = () => setBroken(true);
    image.src = output.imageDataUrl;
  }

  if (broken) return <p role="alert">This image could not be opened. Try regenerating it.</p>;

  return (
    <div className="gallery-result">
      <button
        type="button"
        className="gallery-thumbnail"
        aria-label={`Preview ${name}`}
        onClick={() => setPreview(true)}
      >
        <img loading="lazy" src={output.imageDataUrl} alt={name} onError={() => setBroken(true)} />
        <span>Full screen</span>
      </button>
      <div className="gallery-row">
        <Download output={output} filename={filename} />
        <button type="button" className="tool-button" onClick={addReference} disabled={adding}>
          Use as reference
        </button>
      </div>
      {preview && <Preview output={output} name={name} filename={filename} onClose={() => setPreview(false)} />}
    </div>
  );
}

function HistoryEntry({ generation, number, onRegenerate, onUseReference, busy }) {
  const { status, errorCode, outputCount, prompt, createdAt, outputs } = generation;
  const working = status === 'pending' || status === 'generating';
  const images = outputs.filter((item) => item.status === 'completed' && isDisplayableImage(item.imageDataUrl));
  const failed = status === 'failed' || (!working && !images.length);
  const date = new Date(createdAt);

  return (
    <article className="generation-history-card">
      <div className="gallery-row">
        <strong>Generation {number}</strong>
        <time dateTime={createdAt}>{Number.isNaN(date.getTime()) ? '' : date.toLocaleString()}</time>
        {!working && (
          <button type="button" className="tool-button" disabled={busy}
            title="Make a new request with the original prompt, references and sketch"
            onClick={() => onRegenerate(generation)}>
            {failed ? 'Retry' : 'Regenerate'}
          </button>
        )}
      </div>
      <p className="generation-history-prompt">{prompt || 'No prompt provided'}</p>
      <div role="status" className={`gallery-status ${failed ? 'failed' : status}`}>
        {working ? 'Generating… You can switch projects. Keep this tab open.' : failed ? (
          <>{outputCount} {outputCount === 1 ? 'output' : 'outputs'} requested - failed</>
        ) : (
          images.length === outputCount
            ? `${images.length} ${images.length === 1 ? 'image' : 'images'} ready`
            : `${images.length} returned · ${outputCount} requested`
        )}
      </div>
      {failed && (
        <p className="gallery-error" role="alert">
          {Object.hasOwn(errors, errorCode) ? errors[errorCode] : 'Generation failed. Check the server and try again.'}
        </p>
      )}
      {images.length > 0 && (
        <div className="gallery-grid">
          {images.map((output, index) => (
            <Result key={output.id} output={output} name={`Generation ${number} · Image ${index + 1}`}
              filename={`${generation.id}-${index + 1}`} onUseReference={onUseReference} />
          ))}
        </div>
      )}
    </article>
  );
}

export default function GenerationGallery({ generations, ...actions }) {
  return (
    <section className="generation-history" aria-label="Generation history">
      <h3 className="panel-title">Generation History</h3>
      {!generations.length ? (
        <p className="reference-placeholder">No generations yet.</p>
      ) : (
        <>
          <p className="generation-history-meta">
            Retry and Regenerate send the original inputs again and may incur a charge.
          </p>
          <div className="generation-history-list">
            {[...generations].reverse().map((generation, index) => (
              <HistoryEntry key={generation.id} generation={generation}
                number={generations.length - index} {...actions} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
