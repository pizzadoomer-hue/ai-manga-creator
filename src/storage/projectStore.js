import { isImageProvider } from '../../shared/imageProviders';
const STORAGE_DB_NAME = 'codespaces-react-projects';
const STORAGE_DB_VERSION = 1;
const STORAGE_STORE_NAME = 'state';
const STORAGE_RECORD_KEY = 'project-manager-state';
const STORAGE_SCHEMA_VERSION = 1;

let memorySnapshot = null;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function toStringValue(value, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function toFiniteNumber(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function cloneJson(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function createDefaultFolders() {
  return [
    { id: 'folder-characters', name: 'Characters' },
    { id: 'folder-environments', name: 'Environments' },
    { id: 'folder-art-styles', name: 'Art Styles' },
    { id: 'folder-props', name: 'Props' },
    { id: 'folder-composition', name: 'Composition' },
    { id: 'folder-unfiled', name: 'Unfiled' },
  ];
}

function sanitizePoints(points) {
  if (!Array.isArray(points)) {
    return [];
  }

  return points
    .map((point) => {
      if (!isPlainObject(point)) {
        return null;
      }

      return {
        x: toFiniteNumber(point.x, 0),
        y: toFiniteNumber(point.y, 0),
      };
    })
    .filter(Boolean);
}

function sanitizeStroke(stroke) {
  if (!isPlainObject(stroke)) {
    return null;
  }

  const points = sanitizePoints(stroke.points);
  return {
    type: toStringValue(stroke.type, 'draw'),
    color: toStringValue(stroke.color, '#000000'),
    brushSize: toFiniteNumber(stroke.brushSize, 4),
    points,
  };
}

function sanitizeStrokeHistory(history) {
  if (!isPlainObject(history)) {
    return {
      undoStack: [],
      redoStack: [],
    };
  }

  const sanitizeEntry = (entry) => {
    if (!isPlainObject(entry)) {
      return null;
    }

    return {
      before: Array.isArray(entry.before) ? entry.before.map(sanitizeStroke).filter(Boolean) : [],
      after: Array.isArray(entry.after) ? entry.after.map(sanitizeStroke).filter(Boolean) : [],
    };
  };

  return {
    undoStack: Array.isArray(history.undoStack) ? history.undoStack.map(sanitizeEntry).filter(Boolean) : [],
    redoStack: Array.isArray(history.redoStack) ? history.redoStack.map(sanitizeEntry).filter(Boolean) : [],
  };
}

function sanitizeCompositionState(composition) {
  if (!isPlainObject(composition)) {
    return null;
  }

  const persistedState = isPlainObject(composition.persistedState) ? composition.persistedState : {};

  return {
    width: toFiniteNumber(composition.width, 1920),
    height: toFiniteNumber(composition.height, 1080),
    persistedState: {
      strokes: Array.isArray(persistedState.strokes)
        ? persistedState.strokes.map(sanitizeStroke).filter(Boolean)
        : [],
      history: sanitizeStrokeHistory(persistedState.history),
    },
  };
}

function serializeReferenceImageSource(reference) {
  if (!isPlainObject(reference)) {
    return '';
  }

  if (isNonEmptyString(reference.sourceImageDataUrl)) {
    return reference.sourceImageDataUrl;
  }

  if (isNonEmptyString(reference.originalImage?.src)) {
    return reference.originalImage.src;
  }

  if (isNonEmptyString(reference.image?.src)) {
    return reference.image.src;
  }

  return '';
}

function serializeAnnotation(annotation) {
  if (!isPlainObject(annotation)) {
    return null;
  }

  return {
    id: toStringValue(annotation.id, ''),
    colour: toStringValue(annotation.colour ?? annotation.color, ''),
    color: toStringValue(annotation.color ?? annotation.colour, ''),
    instruction: toStringValue(annotation.instruction, ''),
    strokes: Array.isArray(annotation.strokes) ? annotation.strokes.map(sanitizeStroke).filter(Boolean) : [],
  };
}

function serializeReference(reference) {
  if (!isPlainObject(reference) || !isNonEmptyString(reference.id)) {
    return null;
  }

  return {
    id: reference.id,
    folderId: toStringValue(reference.folderId, 'folder-unfiled'),
    name: toStringValue(reference.name, ''),
    type: toStringValue(reference.type, ''),
    purpose: toStringValue(reference.purpose, ''),
    description: toStringValue(reference.description, ''),
    aiInstructions: toStringValue(reference.aiInstructions, ''),
    annotations: Array.isArray(reference.annotations)
      ? reference.annotations.map(serializeAnnotation).filter(Boolean)
      : [],
    kind: toStringValue(reference.kind, 'image'),
    preview: toStringValue(reference.preview, ''),
    annotatedImage: toStringValue(reference.annotatedImage, ''),
    zoom: toFiniteNumber(reference.zoom, 1),
    panX: toFiniteNumber(reference.panX, 0),
    panY: toFiniteNumber(reference.panY, 0),
    imageDataUrl: serializeReferenceImageSource(reference),
  };
}

function sanitizeGenerationStatus(status) {
  const allowed = new Set(['pending', 'generating', 'completed', 'failed']);
  return allowed.has(status) ? status : 'pending';
}

function sanitizeGenerationOutput(output) {
  if (!isPlainObject(output) || !isNonEmptyString(output.id)) {
    return null;
  }

  return {
    id: output.id,
    createdAt: toStringValue(output.createdAt, new Date().toISOString()),
    status: sanitizeGenerationStatus(toStringValue(output.status, 'pending')),
    imageDataUrl: toStringValue(output.imageDataUrl, ''),
    provider: toStringValue(output.provider, ''),
    model: toStringValue(output.model, ''),
    error: isPlainObject(output.error)
      ? {
          code: toStringValue(output.error.code, ''),
          message: toStringValue(output.error.message, ''),
        }
      : null,
  };
}

function sanitizeGenerationReferenceSnapshot(snapshot) {
  if (!isPlainObject(snapshot) || !isNonEmptyString(snapshot.id)) {
    return null;
  }

  const annotations = Array.isArray(snapshot.annotations)
    ? snapshot.annotations.map(serializeAnnotation).filter(Boolean)
    : [];

  return {
    id: snapshot.id,
    name: toStringValue(snapshot.name, ''),
    type: toStringValue(snapshot.type, ''),
    purpose: toStringValue(snapshot.purpose, ''),
    description: toStringValue(snapshot.description, ''),
    aiInstructions: toStringValue(snapshot.aiInstructions, ''),
    originalImageDataUrl: toStringValue(snapshot.originalImageDataUrl, ''),
    annotatedImageDataUrl: toStringValue(snapshot.annotatedImageDataUrl, ''),
    annotations,
  };
}

function sanitizeGenerationRecord(generation) {
  if (!isPlainObject(generation) || !isNonEmptyString(generation.id)) {
    return null;
  }

  // Unlabelled history predates OpenAI. Keep those retries on Gemini.
  const provider = generation.provider ?? generation.outputs?.[0]?.provider;
  const compositionSnapshot = sanitizeCompositionState(generation.compositionSnapshot) ?? {
    width: 1920,
    height: 1080,
    persistedState: {
      strokes: [],
      history: {
        undoStack: [],
        redoStack: [],
      },
    },
  };

  return {
    id: generation.id,
    provider: isImageProvider(provider) ? provider : 'gemini',
    model: toStringValue(generation.model ?? generation.outputs?.[0]?.model, ''),
    createdAt: toStringValue(generation.createdAt, new Date().toISOString()),
    updatedAt: toStringValue(generation.updatedAt, new Date().toISOString()),
    prompt: toStringValue(generation.prompt, ''),
    outputCount: Math.max(1, Math.floor(toFiniteNumber(generation.outputCount, 1))),
    selectedReferenceIds: Array.isArray(generation.selectedReferenceIds)
      ? generation.selectedReferenceIds.filter((referenceId) => typeof referenceId === 'string')
      : [],
    compositionSnapshot,
    referenceSnapshots: Array.isArray(generation.referenceSnapshots)
      ? generation.referenceSnapshots.map(sanitizeGenerationReferenceSnapshot).filter(Boolean)
      : [],
    status: sanitizeGenerationStatus(toStringValue(generation.status, 'pending')),
    errorCode: toStringValue(generation.errorCode, '') || null,
    outputs: Array.isArray(generation.outputs)
      ? generation.outputs.map(sanitizeGenerationOutput).filter(Boolean)
      : [],
  };
}

function serializeFolder(folder) {
  if (!isPlainObject(folder) || !isNonEmptyString(folder.id)) {
    return null;
  }

  return {
    id: folder.id,
    name: toStringValue(folder.name, ''),
    parentId: folder.parentId ?? null,
  };
}

function serializeProject(project) {
  if (!isPlainObject(project) || !isNonEmptyString(project.id) || !isNonEmptyString(project.name)) {
    return null;
  }

  const folders = Array.isArray(project.folders)
    ? project.folders.map(serializeFolder).filter(Boolean)
    : createDefaultFolders();

  const references = Array.isArray(project.references)
    ? project.references.map(serializeReference).filter(Boolean)
    : [];

  const selectedFolderId =
    typeof project.selectedFolderId === 'string' && folders.some((folder) => folder.id === project.selectedFolderId)
      ? project.selectedFolderId
      : folders[0]?.id ?? 'folder-unfiled';

  const referenceIds = new Set(references.map((reference) => reference.id));
  const selectedReferenceIds = Array.isArray(project.selectedReferenceIds)
    ? project.selectedReferenceIds.filter((referenceId) => referenceIds.has(referenceId))
    : [];

  const selectedReferenceId =
    typeof project.selectedReferenceId === 'string' && referenceIds.has(project.selectedReferenceId)
      ? project.selectedReferenceId
      : null;

  const composition = sanitizeCompositionState(project.composition) ?? {
    width: 1920,
    height: 1080,
    persistedState: {
      strokes: [],
      history: {
        undoStack: [],
        redoStack: [],
      },
    },
  };

  const generations = Array.isArray(project.generations)
    ? project.generations.map(sanitizeGenerationRecord).filter(Boolean)
    : [];

  return {
    id: project.id,
    name: project.name,
    createdAt: toStringValue(project.createdAt, new Date().toISOString()),
    updatedAt: toStringValue(project.updatedAt, new Date().toISOString()),
    folders,
    references,
    selectedFolderId,
    selectedReferenceId,
    selectedReferenceIds,
    composition,
    generations,
    canvasFormat: toStringValue(project.canvasFormat, '16:9'),
    scenes: Array.isArray(project.scenes) ? cloneJson(project.scenes) : [],
  };
}

export function serializeProjectManagerState(state) {
  if (!isPlainObject(state) || !Array.isArray(state.projects)) {
    return null;
  }

  const projects = state.projects.map(serializeProject).filter(Boolean);
  const projectIds = new Set(projects.map((project) => project.id));
  const currentProjectId =
    typeof state.currentProjectId === 'string' && projectIds.has(state.currentProjectId)
      ? state.currentProjectId
      : null;

  return {
    version: STORAGE_SCHEMA_VERSION,
    currentProjectId,
    projects,
  };
}

function deserializeAnnotation(annotation) {
  if (!isPlainObject(annotation) || !isNonEmptyString(annotation.id)) {
    return null;
  }

  return {
    id: annotation.id,
    colour: toStringValue(annotation.colour ?? annotation.color, ''),
    color: toStringValue(annotation.color ?? annotation.colour, ''),
    instruction: toStringValue(annotation.instruction, ''),
    strokes: Array.isArray(annotation.strokes) ? annotation.strokes.map(sanitizeStroke).filter(Boolean) : [],
  };
}

function getImageSourceFromStoredReference(reference) {
  if (!isPlainObject(reference)) {
    return '';
  }

  if (isNonEmptyString(reference.imageDataUrl)) {
    return reference.imageDataUrl;
  }

  if (isNonEmptyString(reference.annotatedImage)) {
    return reference.annotatedImage;
  }

  if (isNonEmptyString(reference.preview)) {
    return reference.preview;
  }

  return '';
}

function loadImageFromDataUrl(dataUrl) {
  if (!isNonEmptyString(dataUrl) || typeof Image === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

async function hydrateReference(reference) {
  if (!isPlainObject(reference) || !isNonEmptyString(reference.id)) {
    return null;
  }

  const imageSource = getImageSourceFromStoredReference(reference);
  const image = await loadImageFromDataUrl(imageSource);
  const annotations = Array.isArray(reference.annotations)
    ? reference.annotations.map(deserializeAnnotation).filter(Boolean)
    : [];

  return {
    id: reference.id,
    folderId: toStringValue(reference.folderId, 'folder-unfiled'),
    image,
    originalImage: image,
    name: toStringValue(reference.name, ''),
    type: toStringValue(reference.type, ''),
    purpose: toStringValue(reference.purpose, ''),
    description: toStringValue(reference.description, ''),
    aiInstructions: toStringValue(reference.aiInstructions, ''),
    annotations,
    kind: toStringValue(reference.kind, 'image'),
    preview: toStringValue(reference.preview, ''),
    annotatedImage: toStringValue(reference.annotatedImage, ''),
    zoom: toFiniteNumber(reference.zoom, 1),
    panX: toFiniteNumber(reference.panX, 0),
    panY: toFiniteNumber(reference.panY, 0),
  };
}

async function hydrateProject(project) {
  if (!isPlainObject(project) || !isNonEmptyString(project.id) || !isNonEmptyString(project.name)) {
    return null;
  }

  const folders = Array.isArray(project.folders)
    ? project.folders.map(serializeFolder).filter(Boolean)
    : createDefaultFolders();
  const references = Array.isArray(project.references)
    ? (await Promise.all(project.references.map(hydrateReference))).filter(Boolean)
    : [];
  const referenceIds = new Set(references.map((reference) => reference.id));
  const selectedFolderId =
    typeof project.selectedFolderId === 'string' && folders.some((folder) => folder.id === project.selectedFolderId)
      ? project.selectedFolderId
      : folders[0]?.id ?? 'folder-unfiled';
  const generations = Array.isArray(project.generations)
    ? project.generations.map(sanitizeGenerationRecord).filter(Boolean)
    : [];

  // Requests run in this tab only. Never automatically repeat a paid call.
  for (const generation of generations) {
    if (generation.status === 'generating' || generation.status === 'pending') {
      generation.status = 'failed';
      generation.errorCode = 'INTERRUPTED';
    }
  }

  return {
    id: project.id,
    name: project.name,
    createdAt: toStringValue(project.createdAt, new Date().toISOString()),
    updatedAt: toStringValue(project.updatedAt, new Date().toISOString()),
    folders,
    references,
    selectedFolderId,
    selectedReferenceId:
      typeof project.selectedReferenceId === 'string' && referenceIds.has(project.selectedReferenceId)
        ? project.selectedReferenceId
        : null,
    selectedReferenceIds: Array.isArray(project.selectedReferenceIds)
      ? project.selectedReferenceIds.filter((referenceId) => referenceIds.has(referenceId))
      : [],
    composition: sanitizeCompositionState(project.composition) ?? {
      width: 1920,
      height: 1080,
      persistedState: {
        strokes: [],
        history: {
          undoStack: [],
          redoStack: [],
        },
      },
    },
    generations,
    canvasFormat: toStringValue(project.canvasFormat, '16:9'),
    scenes: Array.isArray(project.scenes) ? cloneJson(project.scenes) : [],
  };
}

async function hydrateStoredState(rawState) {
  if (!isPlainObject(rawState) || rawState.version !== STORAGE_SCHEMA_VERSION || !Array.isArray(rawState.projects)) {
    return null;
  }

  const projects = (await Promise.all(rawState.projects.map(hydrateProject))).filter(Boolean);
  const projectIds = new Set(projects.map((project) => project.id));

  return {
    version: STORAGE_SCHEMA_VERSION,
    currentProjectId:
      typeof rawState.currentProjectId === 'string' && projectIds.has(rawState.currentProjectId)
        ? rawState.currentProjectId
        : null,
    projects,
  };
}

function openDatabase() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(STORAGE_DB_NAME, STORAGE_DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORAGE_STORE_NAME)) {
        database.createObjectStore(STORAGE_STORE_NAME);
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error ?? new Error('Unable to open project store database.'));
    };
  });
}

function readFromDatabase(database) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORAGE_STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORAGE_STORE_NAME);
    const request = store.get(STORAGE_RECORD_KEY);

    request.onsuccess = () => {
      resolve(request.result ?? null);
    };

    request.onerror = () => {
      reject(request.error ?? new Error('Unable to read project store state.'));
    };

    transaction.onabort = transaction.onerror = () => {
      reject(transaction.error ?? new Error('Unable to complete project store read.'));
    };
  });
}

function writeToDatabase(database, value) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(STORAGE_STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORAGE_STORE_NAME);
    store.put(value, STORAGE_RECORD_KEY);

    transaction.oncomplete = () => {
      resolve(true);
    };

    transaction.onabort = transaction.onerror = () => {
      reject(transaction.error ?? new Error('Unable to write project store state.'));
    };
  });
}

async function readRawStoredState() {
  const database = await openDatabase();
  if (!database) {
    return cloneJson(memorySnapshot);
  }

  try {
    const storedState = await readFromDatabase(database);
    database.close();
    return cloneJson(storedState);
  } catch (error) {
    database.close();
    throw error;
  }
}

async function writeRawStoredState(value) {
  const clonedValue = cloneJson(value);
  const database = await openDatabase();
  if (!database) {
    memorySnapshot = clonedValue;
    return true;
  }

  try {
    await writeToDatabase(database, clonedValue);
    database.close();
    return true;
  } catch (error) {
    database.close();
    throw error;
  }
}

export async function loadProjectManagerState() {
  try {
    const storedState = await readRawStoredState();
    if (!storedState) {
      return null;
    }

    return hydrateStoredState(storedState);
  } catch {
    return null;
  }
}

export async function saveProjectManagerState(state) {
  const serializedState = serializeProjectManagerState(state);
  if (!serializedState) {
    return false;
  }

  try {
    await writeRawStoredState(serializedState);
    return true;
  } catch {
    return false;
  }
}

export async function clearProjectManagerState() {
  try {
    const database = await openDatabase();
    if (!database) {
      memorySnapshot = null;
      return true;
    }

    await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORAGE_STORE_NAME, 'readwrite');
      const store = transaction.objectStore(STORAGE_STORE_NAME);
      store.delete(STORAGE_RECORD_KEY);

      transaction.oncomplete = () => resolve(true);
      transaction.onerror = () => reject(transaction.error ?? new Error('Unable to clear project store state.'));
    });

    database.close();
    return true;
  } catch {
    return false;
  }
}

export async function __setRawProjectManagerStateForTesting(rawState) {
  memorySnapshot = cloneJson(rawState);
  return true;
}

export async function __getRawProjectManagerStateForTesting() {
  return cloneJson(memorySnapshot);
}
