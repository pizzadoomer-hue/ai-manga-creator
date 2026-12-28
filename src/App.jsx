import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './App.css';
import { IMAGE_PROVIDERS, isImageProvider } from '../shared/imageProviders';
import GenerationGallery, { CompositionPreview, isDisplayableImage } from './components/GenerationGallery';
import DrawingCanvas, {
  arePersistedCanvasStatesEqual,
  LOGICAL_CANVAS_HEIGHT,
  LOGICAL_CANVAS_WIDTH,
} from './components/DrawingCanvas';
import {
  loadProjectManagerState,
  saveProjectManagerState,
  serializeProjectManagerState,
} from './storage/projectStore';
import { executeGeneration } from './api/generationApi';

const MIN_BRUSH_SIZE = 1;
const MAX_BRUSH_SIZE = 24;
const DEFAULT_BRUSH_SIZE = 4;
const TOOL_BRUSH = 'brush';
const TOOL_ERASER = 'eraser';
const DEFAULT_COLOR = '#000000';
const COLOR_OPTIONS = ['#000000', '#ef4444', '#3b82f6', '#22c55e', '#facc15', '#a855f7'];
const ANNOTATION_COLORS = ['#ef4444', '#3b82f6', '#22c55e', '#facc15', '#a855f7'];
const DEFAULT_REFERENCE_WIDTH = 800;
const DEFAULT_REFERENCE_HEIGHT = 600;
const PANEL_DIVIDER_WIDTH = 10;
const MIN_REFERENCE_PANEL_WIDTH = 320;
const MIN_CANVAS_PANEL_WIDTH = 360;
const UNFILED_FOLDER_ID = 'folder-unfiled';
const UNFILED_FOLDER_NAME = 'Unfiled';
const DEFAULT_PROJECT_FORMAT = '16:9';
const WORKSPACE_REFERENCES = 'references';
const WORKSPACE_COMPOSITION = 'composition';
const WORKSPACE_GENERATION = 'generation';
const GENERATION_OUTPUT_OPTIONS = [1, 2, 4, 8];

const DEFAULT_FOLDER_TEMPLATES = [
  { id: 'folder-characters', name: 'Characters' },
  { id: 'folder-environments', name: 'Environments' },
  { id: 'folder-art-styles', name: 'Art Styles' },
  { id: 'folder-props', name: 'Props' },
  { id: 'folder-composition', name: 'Composition' },
  { id: UNFILED_FOLDER_ID, name: UNFILED_FOLDER_NAME },
];

function createFolder({ id, name, parentId = null }) {
  return {
    id,
    name,
    parentId,
  };
}

function createDefaultFolders() {
  return DEFAULT_FOLDER_TEMPLATES.map((folder) => createFolder(folder));
}

function createReferenceDraft(folderId) {
  return {
    name: '',
    folderId,
    type: '',
    purpose: '',
    description: '',
  };
}

function createEmptyCompositionState() {
  return {
    width: LOGICAL_CANVAS_WIDTH,
    height: LOGICAL_CANVAS_HEIGHT,
    persistedState: {
      strokes: [],
      history: {
        undoStack: [],
        redoStack: [],
      },
    },
  };
}

function createProject({ name, canvasFormat = DEFAULT_PROJECT_FORMAT }) {
  const timestamp = new Date().toISOString();

  return {
    id: `project-${createId()}`,
    name,
    createdAt: timestamp,
    updatedAt: timestamp,
    folders: createDefaultFolders(),
    references: [],
    selectedFolderId: DEFAULT_FOLDER_TEMPLATES[0].id,
    selectedReferenceId: null,
    selectedReferenceIds: [],
    composition: createEmptyCompositionState(),
    generations: [],
    canvasFormat,
    scenes: [],
  };
}

function formatProjectTimestamp(value) {
  if (!value) {
    return 'Unknown';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return 'Unknown';
  }

  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function createId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function createReference({
  id,
  folderId = UNFILED_FOLDER_ID,
  image = null,
  name = '',
  type = '',
  purpose = '',
  description = '',
  aiInstructions = '',
  annotations = [],
  kind = 'image',
  preview = '',
  annotatedImage = '',
  zoom = 1,
  panX = 0,
  panY = 0,
}) {
  return {
    id,
    folderId,
    image,
    originalImage: image,
    name,
    type,
    purpose,
    description,
    aiInstructions,
    annotations,
    kind,
    preview,
    annotatedImage,
    zoom,
    panX,
    panY,
  };
}

function createBlankReferenceDataUrl(width = DEFAULT_REFERENCE_WIDTH, height = DEFAULT_REFERENCE_HEIGHT) {
  if (typeof document === 'undefined') {
    return '';
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  let context = null;
  try {
    context = canvas.getContext('2d');
  } catch {
    context = null;
  }

  if (!context) {
    return 'data:image/png;base64,';
  }

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  return canvas.toDataURL('image/png');
}

function createImageDataUrl(image) {
  if (!image) {
    return createBlankReferenceDataUrl();
  }

  const width = image.naturalWidth || image.width || DEFAULT_REFERENCE_WIDTH;
  const height = image.naturalHeight || image.height || DEFAULT_REFERENCE_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  let context = null;
  try {
    context = canvas.getContext('2d');
  } catch {
    context = null;
  }

  if (!context) {
    return createBlankReferenceDataUrl(width, height);
  }

  context.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL('image/png');
}

function toSerializableImageDataUrl(reference) {
  if (typeof reference?.sourceImageDataUrl === 'string' && reference.sourceImageDataUrl) {
    return reference.sourceImageDataUrl;
  }

  if (typeof reference?.originalImage?.src === 'string' && reference.originalImage.src) {
    return reference.originalImage.src;
  }

  if (typeof reference?.image?.src === 'string' && reference.image.src) {
    return reference.image.src;
  }

  return '';
}

function sanitizeGenerationOutputCount(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 1;
  }

  return Math.max(1, Math.floor(value));
}

function cloneSerializable(value, fallback) {
  if (value == null) {
    return fallback;
  }

  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return fallback;
  }
}

function normalizeGenerationStatus(value, fallback = 'failed') {
  const allowed = new Set(['pending', 'generating', 'completed', 'failed']);
  return allowed.has(value) ? value : fallback;
}

function normalizeExecutionOutputs(outputs, { provider = null, model = null } = {}) {
  if (!Array.isArray(outputs)) {
    return [];
  }

  return outputs
    .map((output, index) => {
      if (!output || typeof output !== 'object') {
        return null;
      }

      return {
        id:
          typeof output.id === 'string' && output.id
            ? output.id
            : `output-${index + 1}-${createId()}`,
        createdAt:
          typeof output.createdAt === 'string' ? output.createdAt : new Date().toISOString(),
        status: normalizeGenerationStatus(
          typeof output.status === 'string' ? output.status : 'completed',
          'completed'
        ),
        imageDataUrl: typeof output.imageDataUrl === 'string' ? output.imageDataUrl : '',
        provider: typeof output.provider === 'string' ? output.provider : provider ?? '',
        model: typeof output.model === 'string' ? output.model : model ?? '',
        error:
          output.error && typeof output.error === 'object'
            ? {
                code:
                  typeof output.error.code === 'string' ? output.error.code : '',
                message:
                  typeof output.error.message === 'string' ? output.error.message : '',
              }
            : null,
      };
    })
    .filter(Boolean);
}

export function createGenerationRecord({
  provider = 'openai',
  prompt = '',
  outputCount = 1,
  selectedReferenceIds = [],
  selectedReferences = [],
  compositionState,
}) {
  const timestamp = new Date().toISOString();
  const generationId = `generation-${createId()}`;

  return {
    id: generationId,
    provider,
    createdAt: timestamp,
    updatedAt: timestamp,
    prompt: typeof prompt === 'string' ? prompt : '',
    outputCount: sanitizeGenerationOutputCount(outputCount),
    selectedReferenceIds: Array.isArray(selectedReferenceIds)
      ? selectedReferenceIds.filter((referenceId) => typeof referenceId === 'string')
      : [],
    // Undo stacks belong to the editor, not to each request or its history.
    compositionSnapshot: {
      width: compositionState?.width ?? LOGICAL_CANVAS_WIDTH,
      height: compositionState?.height ?? LOGICAL_CANVAS_HEIGHT,
      persistedState: { strokes: cloneSerializable(compositionState?.persistedState?.strokes, []) },
    },
    referenceSnapshots: Array.isArray(selectedReferences)
      ? selectedReferences.map((reference) => ({
          id: typeof reference?.id === 'string' ? reference.id : '',
          name: typeof reference?.name === 'string' ? reference.name : '',
          type: typeof reference?.type === 'string' ? reference.type : '',
          purpose: typeof reference?.purpose === 'string' ? reference.purpose : '',
          description: typeof reference?.description === 'string' ? reference.description : '',
          aiInstructions: typeof reference?.aiInstructions === 'string' ? reference.aiInstructions : '',
          originalImageDataUrl: toSerializableImageDataUrl(reference),
          annotatedImageDataUrl:
            reference.annotations?.some((annotation) => annotation.instruction?.trim())
              ? reference.annotatedImage ?? ''
              : '',
          annotations: cloneSerializable(reference?.annotations, []),
        }))
      : [],
    status: 'pending',
    outputs: [],
  };
}

function getCanvasContext(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') {
    return null;
  }

  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

function drawAnnotationSegment(context, fromPoint, toPoint, { color, size }) {
  if (!context || !fromPoint || !toPoint) {
    return;
  }

  context.beginPath();
  context.moveTo(fromPoint.x, fromPoint.y);
  context.lineTo(toPoint.x, toPoint.y);
  context.strokeStyle = color;
  context.lineWidth = Math.max(1, size);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.globalAlpha = 0.45;
  context.stroke();
  context.globalAlpha = 1;
}

function rasterizeReferenceAnnotations(reference, annotations) {
  if (typeof document === 'undefined') {
    return null;
  }

  const sourceImage = reference.image ?? reference.originalImage;
  const width = Math.max(
    1,
    sourceImage?.naturalWidth ?? sourceImage?.width ?? DEFAULT_REFERENCE_WIDTH
  );
  const height = Math.max(
    1,
    sourceImage?.naturalHeight ?? sourceImage?.height ?? DEFAULT_REFERENCE_HEIGHT
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = getCanvasContext(canvas);
  if (!context) {
    return null;
  }

  if (sourceImage) {
    context.drawImage(sourceImage, 0, 0, width, height);
  } else {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }

  annotations.forEach((annotation) => {
    annotation.strokes?.forEach((stroke) => {
      if (!stroke?.points || stroke.points.length < 2) {
        return;
      }

      for (let index = 1; index < stroke.points.length; index += 1) {
        const fromPoint = stroke.points[index - 1];
        const toPoint = stroke.points[index];
        drawAnnotationSegment(context, fromPoint, toPoint, {
          color: stroke.color ?? annotation.color ?? annotation.colour ?? DEFAULT_COLOR,
          size: stroke.size ?? stroke.width ?? DEFAULT_BRUSH_SIZE,
        });
      }
    });
  });

  if (typeof canvas.toDataURL !== 'function') {
    return null;
  }

  try {
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

function App() {
  const [projects, setProjects] = useState([]);
  const [currentProjectId, setCurrentProjectId] = useState(null);
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const [projectDraft, setProjectDraft] = useState({
    name: '',
    canvasFormat: DEFAULT_PROJECT_FORMAT,
  });
  const [brushSize, setBrushSize] = useState(DEFAULT_BRUSH_SIZE);
  const [activeTool, setActiveTool] = useState(TOOL_BRUSH);
  const [selectedColour, setSelectedColour] = useState(DEFAULT_COLOR);
  const [folders, setFolders] = useState(() => createDefaultFolders());
  const [selectedFolderId, setSelectedFolderId] = useState(DEFAULT_FOLDER_TEMPLATES[0].id);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingFolderId, setRenamingFolderId] = useState(null);
  const [renamingFolderName, setRenamingFolderName] = useState('');
  const [references, setReferences] = useState([]);
  const [selectedReferenceIds, setSelectedReferenceIds] = useState([]);
  const [selectedReferenceId, setSelectedReferenceId] = useState(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const [isCompositionCollapsed, setIsCompositionCollapsed] = useState(false);
  const [compositionState, setCompositionState] = useState(() => createEmptyCompositionState());
  const [activeAnnotationReferenceId, setActiveAnnotationReferenceId] = useState(null);
  const [activePanReferenceId, setActivePanReferenceId] = useState(null);
  const [panStart, setPanStart] = useState(null);
  const [annotationColor, setAnnotationColor] = useState(ANNOTATION_COLORS[0]);
  const [isReferenceFormOpen, setIsReferenceFormOpen] = useState(false);
  const [referenceDraft, setReferenceDraft] = useState(() =>
    createReferenceDraft(DEFAULT_FOLDER_TEMPLATES[0].id)
  );
  const [historyState, setHistoryState] = useState({
    canUndo: false,
    canRedo: false,
    hasDrawing: false,
    hasReferenceImage: false,
  });
  const canvasRef = useRef(null);
  const workspaceShellRef = useRef(null);
  const fileInputRef = useRef(null);
  const annotationSurfaceRefs = useRef(new Map());
  const activeAnnotationStrokeRef = useRef(null);
  const isResizingPanelsRef = useRef(false);
  const [referencePanelWidth, setReferencePanelWidth] = useState(null);
  const isApplyingProjectStateRef = useRef(false);
  const lastLoadedProjectIdRef = useRef(null);
  const lastPersistedProjectSnapshotRef = useRef('');
  const [isProjectStoreHydrated, setIsProjectStoreHydrated] = useState(false);
  const [activeWorkspace, setActiveWorkspace] = useState(WORKSPACE_REFERENCES);
  const [generationPrompt, setGenerationPrompt] = useState('');
  const [generationOutputCount, setGenerationOutputCount] = useState(GENERATION_OUTPUT_OPTIONS[0]);

  const [providerChoice, setProviderChoice] = useState(null);
  const [configuredProviders, setConfiguredProviders] = useState(null);
  const provider = providerChoice ?? configuredProviders?.[0] ?? 'openai';
  const providerInfo = IMAGE_PROVIDERS[provider];

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/health', { signal: controller.signal, cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .then((health) => {
        if (!controller.signal.aborted && Array.isArray(health?.providers)) {
          setConfiguredProviders(health.providers.filter(isImageProvider));
        }
      })
      .catch(() => {
        // Keep the editor usable offline. Generate reports connection errors.
      });
    return () => controller.abort();
  }, []);

  const currentProject = useMemo(
    () => projects.find((project) => project.id === currentProjectId) ?? null,
    [currentProjectId, projects]
  );

  const generations = currentProject?.generations ?? [];
  const isGenerating = generations.some((item) => item.status === 'generating');

  const selectedFolder =
    folders.find((folder) => folder.id === selectedFolderId) ?? folders[0] ?? null;

  const referencesInSelectedFolder = references.filter(
    (reference) => reference.folderId === selectedFolderId
  );

  const selectedReferencesForGeneration = useMemo(
    () => references.filter((reference) => selectedReferenceIds.includes(reference.id)),
    [references, selectedReferenceIds]
  );

  useEffect(() => {
    let isCancelled = false;

    loadProjectManagerState()
      .then((storedState) => {
        if (isCancelled) {
          return;
        }

        if (storedState) {
          setProjects(storedState.projects);
          setCurrentProjectId(storedState.currentProjectId ?? null);
          lastPersistedProjectSnapshotRef.current = JSON.stringify(
            serializeProjectManagerState(storedState)
          );

          const activeProject = storedState.projects.find(
            (project) => project.id === storedState.currentProjectId
          );
          if (activeProject) {
            isApplyingProjectStateRef.current = true;
            lastLoadedProjectIdRef.current = activeProject.id;
            setFolders(activeProject.folders);
            setReferences(activeProject.references);
            setSelectedFolderId(activeProject.selectedFolderId ?? DEFAULT_FOLDER_TEMPLATES[0].id);
            setSelectedReferenceId(activeProject.selectedReferenceId ?? null);
            setSelectedReferenceIds(activeProject.selectedReferenceIds ?? []);
            setCompositionState(activeProject.composition ?? createEmptyCompositionState());
            setIsReferenceFormOpen(false);
            setReferenceDraft(
              createReferenceDraft(activeProject.selectedFolderId ?? DEFAULT_FOLDER_TEMPLATES[0].id)
            );
            setActiveAnnotationReferenceId(null);
            setActivePanReferenceId(null);
            setPanStart(null);
          }
        } else {
          lastPersistedProjectSnapshotRef.current = JSON.stringify(
            serializeProjectManagerState({ projects: [], currentProjectId: null })
          );
        }

        setIsProjectStoreHydrated(true);
      })
      .catch(() => {
        if (isCancelled) {
          return;
        }

        lastPersistedProjectSnapshotRef.current = JSON.stringify(
          serializeProjectManagerState({ projects: [], currentProjectId: null })
        );
        setIsProjectStoreHydrated(true);
      });

    return () => {
      isCancelled = true;
    };
  }, []);

  const openProject = useCallback((projectId) => {
    setCurrentProjectId(projectId);
  }, []);

  const handleProjectDraftChange = useCallback((field, value) => {
    setProjectDraft((currentDraft) => ({
      ...currentDraft,
      [field]: value,
    }));
  }, []);

  const handleCreateProject = useCallback(() => {
    const trimmedName = projectDraft.name.trim();
    if (!trimmedName) {
      return;
    }

    const nextProject = createProject({
      name: trimmedName,
      canvasFormat: projectDraft.canvasFormat,
    });

    setProjects((currentProjects) => [...currentProjects, nextProject]);
    setCurrentProjectId(nextProject.id);
    setIsCreateProjectOpen(false);
    setProjectDraft({ name: '', canvasFormat: DEFAULT_PROJECT_FORMAT });
  }, [projectDraft.canvasFormat, projectDraft.name]);

  const handleBackToProjects = useCallback(() => {
    setCurrentProjectId(null);
  }, []);

  const resizePanelsFromClientX = useCallback((clientX) => {
    const shell = workspaceShellRef.current;
    if (!shell) {
      return;
    }

    const bounds = shell.getBoundingClientRect();
    const maxReferenceWidth = Math.max(
      MIN_REFERENCE_PANEL_WIDTH,
      bounds.width - MIN_CANVAS_PANEL_WIDTH - PANEL_DIVIDER_WIDTH
    );
    const nextReferenceWidth = Math.min(
      maxReferenceWidth,
      Math.max(MIN_REFERENCE_PANEL_WIDTH, clientX - bounds.left)
    );

    setReferencePanelWidth(nextReferenceWidth);
  }, []);

  const stopPanelResize = useCallback(() => {
    isResizingPanelsRef.current = false;
    if (typeof document !== 'undefined') {
      document.body.classList.remove('is-resizing-panels');
    }
  }, []);

  const handlePanelDividerPointerDown = useCallback(
    (event) => {
      if (typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches) {
        return;
      }

      event.preventDefault();
      isResizingPanelsRef.current = true;
      if (typeof document !== 'undefined') {
        document.body.classList.add('is-resizing-panels');
      }
      resizePanelsFromClientX(event.clientX);
    },
    [resizePanelsFromClientX]
  );

  const generationRequest = useMemo(
    () => ({
      composition: {
        kind: 'current-composition-canvas',
        included: true,
        width: compositionState.width,
        height: compositionState.height,
        persistedState: compositionState.persistedState,
      },
      selectedReferenceIds: [...selectedReferenceIds],
      selectedReferences: selectedReferencesForGeneration.map((reference) => ({
        id: reference.id,
        name: reference.name,
        type: reference.type,
        purpose: reference.purpose,
        description: reference.description,
        aiInstructions: reference.aiInstructions ?? '',
        originalImage: reference.originalImage,
        annotatedImage: reference.annotatedImage,
        annotations: reference.annotations.map((annotation) => ({
          id: annotation.id,
          color: annotation.color ?? annotation.colour ?? '',
          instruction: annotation.instruction ?? '',
          strokes: annotation.strokes ?? [],
        })),
      })),
    }),
    [compositionState.height, compositionState.persistedState, compositionState.width, selectedReferenceIds, selectedReferencesForGeneration]
  );

  const decreaseBrushSize = useCallback(() => {
    setBrushSize((currentSize) => Math.max(MIN_BRUSH_SIZE, currentSize - 1));
  }, []);

  const increaseBrushSize = useCallback(() => {
    setBrushSize((currentSize) => Math.min(MAX_BRUSH_SIZE, currentSize + 1));
  }, []);

  const handleBrushSizeChange = useCallback((event) => {
    setBrushSize(Number(event.target.value));
  }, []);

  const selectBrush = useCallback(() => {
    setActiveTool(TOOL_BRUSH);
  }, []);

  const selectEraser = useCallback(() => {
    setActiveTool(TOOL_ERASER);
  }, []);

  const handleUndo = useCallback(() => {
    if (!canvasRef.current) {
      return;
    }

    canvasRef.current.undo();
  }, []);

  const handleRedo = useCallback(() => {
    if (!canvasRef.current) {
      return;
    }

    canvasRef.current.redo();
  }, []);

  const handleHistoryChange = useCallback((nextHistoryState) => {
    setHistoryState(nextHistoryState);
  }, []);

  const handleCanvasStateChange = useCallback((nextState) => {
    setCompositionState((currentState) => {
      if (arePersistedCanvasStatesEqual(currentState.persistedState, nextState)) {
        return currentState;
      }

      return {
        ...currentState,
        persistedState: nextState,
      };
    });
  }, []);

  const handleClearDrawing = useCallback(() => {
    if (!canvasRef.current) {
      return;
    }

    canvasRef.current.clearDrawing();
  }, []);

  const handleResetCanvas = useCallback(() => {
    if (!canvasRef.current) {
      return;
    }

    canvasRef.current.resetCanvas();
  }, []);

  const handleDownloadCanvas = useCallback(() => {
    if (!canvasRef.current) {
      return;
    }

    canvasRef.current.downloadPng('comic-reference.png');
  }, []);

  const openReferenceForm = useCallback(() => {
    setReferenceDraft((currentDraft) => ({
      ...currentDraft,
      folderId: selectedFolderId,
    }));
    setIsReferenceFormOpen(true);
  }, [selectedFolderId]);

  const handleUploadImageClick = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleReferenceDraftChange = useCallback((field, value) => {
    setReferenceDraft((currentDraft) => ({
      ...currentDraft,
      [field]: value,
    }));
  }, []);

  const closeReferenceForm = useCallback(() => {
    setIsReferenceFormOpen(false);
    setReferenceDraft(createReferenceDraft(selectedFolderId));
  }, [selectedFolderId]);

  useEffect(() => {
    if (!currentProjectId) {
      lastLoadedProjectIdRef.current = null;
      return;
    }

    if (lastLoadedProjectIdRef.current === currentProjectId) {
      return;
    }

    const projectToLoad = projects.find((project) => project.id === currentProjectId);
    if (!projectToLoad) {
      return;
    }

    isApplyingProjectStateRef.current = true;
    lastLoadedProjectIdRef.current = currentProjectId;
    setFolders(projectToLoad.folders);
    setReferences(projectToLoad.references);
    setSelectedFolderId(projectToLoad.selectedFolderId ?? DEFAULT_FOLDER_TEMPLATES[0].id);
    setSelectedReferenceId(projectToLoad.selectedReferenceId ?? null);
    setSelectedReferenceIds(projectToLoad.selectedReferenceIds ?? []);
    setCompositionState(projectToLoad.composition ?? createEmptyCompositionState());
    setIsReferenceFormOpen(false);
    setReferenceDraft(
      createReferenceDraft(projectToLoad.selectedFolderId ?? DEFAULT_FOLDER_TEMPLATES[0].id)
    );
    setActiveWorkspace(WORKSPACE_REFERENCES);
    setGenerationPrompt('');
    setGenerationOutputCount(GENERATION_OUTPUT_OPTIONS[0]);
    setActiveAnnotationReferenceId(null);
    setActivePanReferenceId(null);
    setPanStart(null);
  }, [currentProjectId, projects]);

  useEffect(() => {
    if (!currentProjectId) {
      return;
    }

    if (isApplyingProjectStateRef.current) {
      isApplyingProjectStateRef.current = false;
      return;
    }

    setProjects((currentProjects) =>
      currentProjects.map((project) =>
        project.id === currentProjectId
          ? {
              ...project,
              folders,
              references,
              selectedFolderId,
              selectedReferenceId,
              selectedReferenceIds,
              composition: compositionState,
              updatedAt: new Date().toISOString(),
            }
          : project
      )
    );
  }, [
    compositionState,
    currentProjectId,
    folders,
    references,
    selectedFolderId,
    selectedReferenceId,
    selectedReferenceIds,
  ]);

  useEffect(() => {
    if (!isProjectStoreHydrated) {
      return;
    }

    const serializedState = serializeProjectManagerState({ projects, currentProjectId });
    if (!serializedState) {
      return;
    }

    const nextSnapshot = JSON.stringify(serializedState);
    if (nextSnapshot === lastPersistedProjectSnapshotRef.current) {
      return;
    }

    let isCancelled = false;

    saveProjectManagerState({ projects, currentProjectId }).then((saved) => {
      if (!isCancelled) setSaveFailed(!saved);
      if (!isCancelled && saved) {
        lastPersistedProjectSnapshotRef.current = nextSnapshot;
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [currentProjectId, isProjectStoreHydrated, projects]);

  const createReferenceFromDraft = useCallback(
    ({ image, annotatedImage, kind }) => {
      const draftSnapshot = {
        ...referenceDraft,
        name: referenceDraft.name.trim(),
        type: referenceDraft.type.trim(),
        purpose: referenceDraft.purpose.trim(),
        description: referenceDraft.description.trim(),
      };
      const nextReferenceId = createId();
      const nextFolderId = draftSnapshot.folderId || selectedFolderId || UNFILED_FOLDER_ID;

      setReferences((currentReferences) => {
        const fallbackName = `Reference ${currentReferences.length + 1}`;
        const nextReference = createReference({
          id: nextReferenceId,
          folderId: nextFolderId,
          name: draftSnapshot.name || fallbackName,
          type: draftSnapshot.type,
          purpose: draftSnapshot.purpose,
          description: draftSnapshot.description,
          preview: annotatedImage,
          annotatedImage,
          image,
          kind,
          annotations: [],
        });

        return [...currentReferences, nextReference];
      });

      setSelectedFolderId(nextFolderId);
      setSelectedReferenceId(nextReferenceId);
      canvasRef.current?.setReferenceImage(image);
      setIsReferenceFormOpen(false);
      setReferenceDraft(createReferenceDraft(nextFolderId));
    },
    [referenceDraft, selectedFolderId]
  );

  const handleReferenceImageUpload = useCallback((event) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        return;
      }

      const image = new Image();
      image.onload = () => {
        const annotatedImage = createImageDataUrl(image);
        createReferenceFromDraft({
          image,
          kind: 'image',
          annotatedImage,
        });
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  }, [createReferenceFromDraft]);

  const handleCreateFolder = useCallback(() => {
    const trimmedName = newFolderName.trim();
    if (!trimmedName) {
      return;
    }

    const nextFolder = createFolder({
      id: `folder-${createId()}`,
      name: trimmedName,
      parentId: null,
    });

    setFolders((currentFolders) => [...currentFolders, nextFolder]);
    setSelectedFolderId(nextFolder.id);
    setNewFolderName('');
  }, [newFolderName]);

  const beginRenameFolder = useCallback((folder) => {
    if (folder.id === UNFILED_FOLDER_ID) {
      return;
    }

    setRenamingFolderId(folder.id);
    setRenamingFolderName(folder.name);
  }, []);

  const submitRenameFolder = useCallback((folderId) => {
    if (folderId === UNFILED_FOLDER_ID) {
      return;
    }

    const trimmedName = renamingFolderName.trim();
    if (!trimmedName) {
      return;
    }

    setFolders((currentFolders) =>
      currentFolders.map((folder) =>
        folder.id === folderId ? { ...folder, name: trimmedName } : folder
      )
    );
    setRenamingFolderId(null);
    setRenamingFolderName('');
  }, [renamingFolderName]);

  const handleSelectReference = useCallback((referenceId) => {
    const selectedReference = references.find((reference) => reference.id === referenceId);
    if (!selectedReference) {
      return;
    }

    setSelectedReferenceId(referenceId);
    canvasRef.current?.setReferenceImage(selectedReference.image);
  }, [references]);

  const handleToggleReferenceGenerationSelection = useCallback((referenceId) => {
    setSelectedReferenceIds((currentIds) => {
      if (currentIds.includes(referenceId)) {
        return currentIds.filter((id) => id !== referenceId);
      }

      return [...currentIds, referenceId];
    });
  }, []);

  const handleSelectAllReferencesForGeneration = useCallback(() => {
    setSelectedReferenceIds(references.map((reference) => reference.id));
  }, [references]);

  const handleClearGenerationSelection = useCallback(() => {
    setSelectedReferenceIds([]);
  }, []);

  // Each request closes over its originating project, even while the dashboard
  // or another editor is open. The editor sync effect never copies history back.
  const updateGenerations = useCallback((update) => {
    const updatedAt = new Date().toISOString();
    setProjects((current) => current.map((project) =>
      project.id === currentProjectId
        ? { ...project, generations: update(project.generations), updatedAt }
        : project
    ));
  }, [currentProjectId]);

  const createGenerationFromCurrentContext = useCallback(
    ({ prompt = '', outputCount = 1 } = {}) => {
      const record = createGenerationRecord({
        provider,
        prompt,
        outputCount,
        selectedReferenceIds,
        selectedReferences: selectedReferencesForGeneration,
        compositionState,
      });
      updateGenerations((items) => [...items, record]);
      return record;
    },
    [compositionState, selectedReferenceIds, selectedReferencesForGeneration, updateGenerations, provider]
  );

  const runGeneration = async (record) => {
    const { id, prompt, outputCount, selectedReferenceIds, referenceSnapshots, compositionSnapshot } = record;
    updateGenerations((items) => items.map((item) =>
      item.id === id ? { ...item, status: 'generating' } : item
    ));
    const result = await executeGeneration({
      generationId: id,
      generation: { id, provider: record.provider, prompt, outputCount, selectedReferenceIds, referenceSnapshots, compositionSnapshot },
    });
    const outputs = normalizeExecutionOutputs(result.outputs, result)
      .filter((output) => output.status === 'completed' && isDisplayableImage(output.imageDataUrl));
    const completed = result.success && outputs.length > 0;
    const updatedAt = new Date().toISOString();
    updateGenerations((items) => items.map((item) =>
      item.id === id ? {
        ...item,
        status: completed ? 'completed' : 'failed',
        model: result.model ?? null,
        errorCode: completed ? null : result.code || 'PROVIDER_INVALID_RESPONSE',
        outputs,
        updatedAt,
      } : item
    ));
  };

  const handleGenerateFromWorkspace = () => {
    if (isGenerating) return;
    return runGeneration(createGenerationFromCurrentContext({
      prompt: generationPrompt,
      outputCount: generationOutputCount,
    }));
  };

  const regenerate = (previous) => {
    if (isGenerating) return;
    const createdAt = new Date().toISOString();
    const record = {
      ...previous,
      model: null,
      id: `generation-${createId()}`,
      createdAt,
      updatedAt: createdAt,
      status: 'pending',
      errorCode: null,
      outputs: [],
    };
    updateGenerations((items) => [...items, record]);
    return runGeneration(record);
  };

  const useOutputAsReference = (image, name) => {
    const folderId = folders.find((folder) => folder.id === UNFILED_FOLDER_ID)?.id ?? selectedFolderId;
    const reference = createReference({
      id: createId(), folderId, name, image, preview: image.src, annotatedImage: image.src,
    });
    setReferences((items) => [...items, reference]);
    setSelectedFolderId(folderId);
    setSelectedReferenceId(reference.id);
    setSelectedReferenceIds((ids) => [...ids, reference.id]);
    setIsReferenceFormOpen(false);
    setActiveWorkspace(WORKSPACE_REFERENCES);
  };

  useEffect(() => {
    if (typeof window === 'undefined' || import.meta.env.MODE !== 'test') {
      return undefined;
    }

    window.__APP_TEST_GENERATION_TOOLS__ = {
      createGenerationFromCurrentContext,
    };

    return () => {
      if (window.__APP_TEST_GENERATION_TOOLS__?.createGenerationFromCurrentContext === createGenerationFromCurrentContext) {
        delete window.__APP_TEST_GENERATION_TOOLS__;
      }
    };
  }, [createGenerationFromCurrentContext]);

  const handleReferenceFolderChange = useCallback((referenceId, folderId) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) =>
        reference.id === referenceId ? { ...reference, folderId } : reference
      )
    );
  }, []);

  const handleReferenceDescriptionChange = useCallback((referenceId, description) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) =>
        reference.id === referenceId ? { ...reference, description } : reference
      )
    );
  }, []);

  const handleReferenceAiInstructionsChange = useCallback((referenceId, aiInstructions) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) =>
        reference.id === referenceId ? { ...reference, aiInstructions } : reference
      )
    );
  }, []);

  const handleReferenceTypeChange = useCallback((referenceId, type) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) =>
        reference.id === referenceId ? { ...reference, type } : reference
      )
    );
  }, []);

  const handleReferencePurposeChange = useCallback((referenceId, purpose) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) =>
        reference.id === referenceId ? { ...reference, purpose } : reference
      )
    );
  }, []);

  const handleReferenceNameChange = useCallback((referenceId, name) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) =>
        reference.id === referenceId ? { ...reference, name } : reference
      )
    );
  }, []);

  const getPointerCoordinates = useCallback((event) => {
    if (event.touches?.[0]) {
      return { clientX: event.touches[0].clientX, clientY: event.touches[0].clientY };
    }

    if (event.changedTouches?.[0]) {
      return { clientX: event.changedTouches[0].clientX, clientY: event.changedTouches[0].clientY };
    }

    return { clientX: event.clientX, clientY: event.clientY };
  }, []);

  const getReferenceCanvasSize = useCallback((reference) => {
    const naturalWidth = reference.image?.naturalWidth ?? reference.image?.width ?? DEFAULT_REFERENCE_WIDTH;
    const naturalHeight = reference.image?.naturalHeight ?? reference.image?.height ?? DEFAULT_REFERENCE_HEIGHT;

    return {
      width: Math.max(1, naturalWidth),
      height: Math.max(1, naturalHeight),
    };
  }, []);

  const getAnnotationPoint = useCallback((event, element, reference) => {
    const { clientX, clientY } = getPointerCoordinates(event);
    const rect = element?.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 1, height: 1 };
    const { width, height } = getReferenceCanvasSize(reference);
    const relativeX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const relativeY = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));

    return {
      x: relativeX * width,
      y: relativeY * height,
    };
  }, [getPointerCoordinates, getReferenceCanvasSize]);

  const handleToggleAnnotationMode = useCallback((referenceId) => {
    setActiveAnnotationReferenceId((currentReferenceId) =>
      currentReferenceId === referenceId ? null : referenceId
    );
    activeAnnotationStrokeRef.current = null;
  }, []);

  const handleStartAnnotation = useCallback((referenceId, event) => {
    if (activeAnnotationReferenceId !== referenceId) {
      return;
    }

    const currentReference = references.find((reference) => reference.id === referenceId);
    if (!currentReference) {
      return;
    }

    const nextPoint = getAnnotationPoint(event, event.currentTarget, currentReference);
    const nextStroke = {
      referenceId,
      color: annotationColor,
      size: brushSize,
      points: [nextPoint],
    };

    activeAnnotationStrokeRef.current = nextStroke;
  }, [activeAnnotationReferenceId, annotationColor, brushSize, getAnnotationPoint, references]);

  const handleContinueAnnotation = useCallback((referenceId, event) => {
    const currentStroke = activeAnnotationStrokeRef.current;
    if (!currentStroke || currentStroke.referenceId !== referenceId) {
      return;
    }

    const currentReference = references.find((reference) => reference.id === referenceId);
    if (!currentReference) {
      return;
    }

    const nextPoint = getAnnotationPoint(event, event.currentTarget, currentReference);
    const nextStroke = {
      ...currentStroke,
      points: [...currentStroke.points, nextPoint],
    };

    const previousPoint = currentStroke.points[currentStroke.points.length - 1];
    const canvas = annotationSurfaceRefs.current.get(referenceId);
    const context = getCanvasContext(canvas);
    drawAnnotationSegment(context, previousPoint, nextPoint, {
      color: currentStroke.color,
      size: currentStroke.size,
    });

    activeAnnotationStrokeRef.current = nextStroke;
  }, [getAnnotationPoint, references]);

  const handleEndAnnotation = useCallback((referenceId) => {
    const currentStroke = activeAnnotationStrokeRef.current;

    if (!currentStroke || currentStroke.referenceId !== referenceId) {
      return;
    }

    if (currentStroke.points.length > 1) {
      const nextAnnotation = {
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        colour: currentStroke.color,
        color: currentStroke.color,
        instruction: '',
        strokes: [{
          color: currentStroke.color,
          size: currentStroke.size,
          points: currentStroke.points,
        }],
      };

      const canvas = annotationSurfaceRefs.current.get(referenceId);
      let nextAnnotatedImage = null;
      if (canvas && typeof canvas.toDataURL === 'function') {
        try {
          nextAnnotatedImage = canvas.toDataURL('image/png');
        } catch {
          nextAnnotatedImage = null;
        }
      }

      setReferences((currentReferences) =>
        currentReferences.map((reference) =>
          reference.id === referenceId
            ? {
                ...reference,
                annotations: [...reference.annotations, nextAnnotation],
                annotatedImage: nextAnnotatedImage ?? reference.annotatedImage,
                preview: nextAnnotatedImage ?? reference.preview,
              }
            : reference
        )
      );
    }

    activeAnnotationStrokeRef.current = null;
  }, []);

  const handleRemoveAnnotation = useCallback((referenceId, annotationId) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) => {
        if (reference.id !== referenceId) {
          return reference;
        }

        const nextAnnotations = reference.annotations.filter((annotation) => annotation.id !== annotationId);
        const nextAnnotatedImage = rasterizeReferenceAnnotations(reference, nextAnnotations);
        return {
          ...reference,
          annotations: nextAnnotations,
          annotatedImage: nextAnnotatedImage ?? reference.annotatedImage,
          preview: nextAnnotatedImage ?? reference.preview,
        };
      })
    );
  }, []);

  const handleClearHighlights = useCallback((referenceId) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) => {
        if (reference.id !== referenceId) {
          return reference;
        }

        const nextAnnotatedImage = reference.image || reference.originalImage
          ? createImageDataUrl(reference.image ?? reference.originalImage)
          : createBlankReferenceDataUrl();

        return {
          ...reference,
          annotations: [],
          annotatedImage: nextAnnotatedImage,
          preview: nextAnnotatedImage,
        };
      })
    );
  }, []);

  const handleAnnotationInstructionChange = useCallback((referenceId, annotationId, instruction) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) =>
        reference.id === referenceId
          ? {
              ...reference,
              annotations: reference.annotations.map((annotation) =>
                annotation.id === annotationId ? { ...annotation, instruction } : annotation
              ),
            }
          : reference
      )
    );
  }, []);

  const handleStartReferencePan = useCallback((referenceId, event) => {
    if (activeAnnotationReferenceId === referenceId) {
      return;
    }

    const currentReference = references.find((reference) => reference.id === referenceId);
    if (!currentReference || currentReference.zoom <= 1) {
      return;
    }

    const { clientX, clientY } = getPointerCoordinates(event);

    if (
      typeof event.pointerId === 'number' &&
      typeof event.currentTarget?.setPointerCapture === 'function'
    ) {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture errors and preserve existing pan behavior.
      }
    }

    setActivePanReferenceId(referenceId);
    setPanStart({
      referenceId,
      startX: clientX,
      startY: clientY,
      panX: currentReference.panX,
      panY: currentReference.panY,
    });
  }, [activeAnnotationReferenceId, getPointerCoordinates, references]);

  const handleMoveReferencePan = useCallback((referenceId, event) => {
    if (activePanReferenceId !== referenceId || !panStart) {
      return;
    }

    const { clientX, clientY } = getPointerCoordinates(event);
    const deltaX = clientX - panStart.startX;
    const deltaY = clientY - panStart.startY;

    setReferences((currentReferences) =>
      currentReferences.map((reference) =>
        reference.id === referenceId
          ? { ...reference, panX: panStart.panX + deltaX, panY: panStart.panY + deltaY }
          : reference
      )
    );
  }, [activePanReferenceId, getPointerCoordinates, panStart]);

  const handleEndReferencePan = useCallback((event) => {
    if (event?.type === 'pointerleave') {
      const pointerId = event.pointerId;
      if (
        typeof pointerId === 'number' &&
        typeof event.currentTarget?.hasPointerCapture === 'function'
      ) {
        try {
          if (event.currentTarget.hasPointerCapture(pointerId)) {
            return;
          }
        } catch {
          // Fall through to cleanup when capture state cannot be inspected.
        }
      }
    }

    if (
      typeof event?.pointerId === 'number' &&
      typeof event.currentTarget?.hasPointerCapture === 'function' &&
      typeof event.currentTarget?.releasePointerCapture === 'function'
    ) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {
        // Ignore release errors during cleanup.
      }
    }

    setActivePanReferenceId(null);
    setPanStart(null);
  }, []);

  const handleZoomReference = useCallback((referenceId, delta) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) => {
        if (reference.id !== referenceId) {
          return reference;
        }

        const nextZoom = Math.min(3, Math.max(0.75, (reference.zoom ?? 1) + delta));
        return { ...reference, zoom: nextZoom };
      })
    );
  }, []);

  const handleResetReferenceView = useCallback((referenceId) => {
    setReferences((currentReferences) =>
      currentReferences.map((reference) =>
        reference.id === referenceId ? { ...reference, zoom: 1, panX: 0, panY: 0 } : reference
      )
    );
  }, []);

  const handleRemoveReference = useCallback((referenceId) => {
    setReferences((currentReferences) => {
      const nextReferences = currentReferences.filter((reference) => reference.id !== referenceId);

      if (referenceId === selectedReferenceId) {
        const nextReference = nextReferences[0];
        if (nextReference) {
          setSelectedReferenceId(nextReference.id);
          canvasRef.current?.setReferenceImage(nextReference.image);
        } else {
          setSelectedReferenceId(null);
          canvasRef.current?.setReferenceImage(null);
        }
      }

      return nextReferences;
    });

    setSelectedReferenceIds((currentIds) => currentIds.filter((id) => id !== referenceId));
  }, [selectedReferenceId]);

  useEffect(() => {
    setSelectedReferenceIds((currentIds) =>
      currentIds.filter((id) => references.some((reference) => reference.id === id))
    );
  }, [references]);

  useEffect(() => {
    const selectedReference = references.find(
      (reference) =>
        reference.id === selectedReferenceId && reference.folderId === selectedFolderId
    );

    if (selectedReference) {
      return;
    }

    const firstVisibleReference = references.find(
      (reference) => reference.folderId === selectedFolderId
    );

    if (!firstVisibleReference) {
      if (selectedReferenceId !== null) {
        setSelectedReferenceId(null);
        canvasRef.current?.setReferenceImage(null);
      }
      return;
    }

    setSelectedReferenceId(firstVisibleReference.id);
    canvasRef.current?.setReferenceImage(firstVisibleReference.image);
  }, [references, selectedFolderId, selectedReferenceId]);

  const activeReference = references.find((reference) => reference.id === selectedReferenceId) ?? null;

  const referenceVisualRedrawToken = useMemo(
    () =>
      references
        .map((reference) => {
          const width = reference.image?.naturalWidth ?? reference.image?.width ?? DEFAULT_REFERENCE_WIDTH;
          const height = reference.image?.naturalHeight ?? reference.image?.height ?? DEFAULT_REFERENCE_HEIGHT;
          return [
            reference.id,
            reference.preview ?? '',
            reference.annotatedImage ?? '',
            reference.image?.src ?? '',
            width,
            height,
          ].join('::');
        })
        .join('||'),
    [references]
  );

  useEffect(() => {
    if (activeWorkspace !== WORKSPACE_REFERENCES) {
      return;
    }

    references.forEach((reference) => {
      const canvas = annotationSurfaceRefs.current.get(reference.id);
      if (!canvas) {
        return;
      }

      const { width, height } = getReferenceCanvasSize(reference);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      const context = getCanvasContext(canvas);
      if (!context) {
        return;
      }

      context.clearRect(0, 0, width, height);

      const baseImageSource = reference.annotatedImage || reference.preview || '';
      if (!baseImageSource) {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        return;
      }

      const baseImage = new Image();
      baseImage.onload = () => {
        context.clearRect(0, 0, width, height);
        context.drawImage(baseImage, 0, 0, width, height);
      };
      baseImage.src = baseImageSource;
    });
  }, [activeWorkspace, getReferenceCanvasSize, referenceVisualRedrawToken, selectedFolderId]);

  useEffect(() => {
    const handlePointerMove = (event) => {
      if (!isResizingPanelsRef.current) {
        return;
      }

      resizePanelsFromClientX(event.clientX);
    };

    const handlePointerUp = () => {
      if (!isResizingPanelsRef.current) {
        return;
      }

      stopPanelResize();
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      stopPanelResize();
    };
  }, [resizePanelsFromClientX, stopPanelResize]);

  const workspaceShellStyle =
    referencePanelWidth !== null
      ? { '--reference-panel-width': `${referencePanelWidth}px` }
      : undefined;

  if (!currentProject) {
    return (
      <div className="App">
        <main className="App-main">
          <div className="project-dashboard">
            <div className="project-dashboard-header">
              <div>
                <h1 className="canvas-title">AI Manga Creation</h1>
                <p className="reference-panel-note">Create or open a project to work with references and composition.</p>
              </div>
              <button
                type="button"
                className="tool-button"
                onClick={() => setIsCreateProjectOpen(true)}
              >
                + New Project
              </button>
            </div>

            {isCreateProjectOpen ? (
              <section className="project-create-panel" aria-label="Project creation form">
                <label className="reference-card-label" htmlFor="project-name-input">
                  Project Name
                </label>
                <input
                  id="project-name-input"
                  className="reference-name-input"
                  value={projectDraft.name}
                  onChange={(event) => handleProjectDraftChange('name', event.target.value)}
                />
                <label className="reference-card-label" htmlFor="project-canvas-format">
                  Canvas Format
                </label>
                <select
                  id="project-canvas-format"
                  className="reference-name-input"
                  value={projectDraft.canvasFormat}
                  onChange={(event) => handleProjectDraftChange('canvasFormat', event.target.value)}
                >
                  <option value={DEFAULT_PROJECT_FORMAT}>16:9</option>
                </select>
                <div className="reference-create-actions">
                  <button
                    type="button"
                    className="tool-button"
                    onClick={() => {
                      setIsCreateProjectOpen(false);
                      setProjectDraft({ name: '', canvasFormat: DEFAULT_PROJECT_FORMAT });
                    }}
                  >
                    Cancel
                  </button>
                  <button type="button" className="tool-button" onClick={handleCreateProject}>
                    Create Project
                  </button>
                </div>
              </section>
            ) : null}

            <section className="project-list" aria-label="Recent projects">
              <h2 className="panel-title">Recent Projects</h2>
              {projects.length === 0 ? (
                <div className="reference-placeholder-card">
                  <p className="reference-placeholder">No projects yet.</p>
                </div>
              ) : (
                projects.map((project) => (
                  <article key={project.id} className="project-card" data-project-id={project.id}>
                    <h3 className="folder-heading">{project.name}</h3>
                    <p className="reference-panel-note">
                      Last edited: {formatProjectTimestamp(project.updatedAt)}
                    </p>
                    <button
                      type="button"
                      className="tool-button"
                      onClick={() => openProject(project.id)}
                    >
                      Open
                    </button>
                  </article>
                ))
              )}
            </section>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="App">
      <main className="App-main">
        <div className="workspace-shell" ref={workspaceShellRef} style={workspaceShellStyle}>
          <section className="editor-topbar" aria-label="Project editor header">
            <div>
              <h1 className="canvas-title">AI Manga Creation</h1>
              <p className="folder-heading">{currentProject.name}</p>
            </div>
            <div className="workspace-nav" role="tablist" aria-label="Workspace tabs">
              <button
                type="button"
                className={`tool-button ${activeWorkspace === WORKSPACE_REFERENCES ? 'is-active' : ''}`}
                onClick={() => setActiveWorkspace(WORKSPACE_REFERENCES)}
                role="tab"
                aria-selected={activeWorkspace === WORKSPACE_REFERENCES}
                aria-controls="references-workspace"
              >
                References
              </button>
              <button
                type="button"
                className={`tool-button ${activeWorkspace === WORKSPACE_COMPOSITION ? 'is-active' : ''}`}
                onClick={() => setActiveWorkspace(WORKSPACE_COMPOSITION)}
                role="tab"
                aria-selected={activeWorkspace === WORKSPACE_COMPOSITION}
                aria-controls="composition-workspace-panel"
              >
                Composition
              </button>
              <button
                type="button"
                className={`tool-button ${activeWorkspace === WORKSPACE_GENERATION ? 'is-active' : ''}`}
                onClick={() => setActiveWorkspace(WORKSPACE_GENERATION)}
                role="tab"
                aria-selected={activeWorkspace === WORKSPACE_GENERATION}
                aria-controls="generation-workspace"
              >
                Generation
              </button>
            </div>
            <button type="button" className="tool-button" onClick={handleBackToProjects}>
              Projects
            </button>
          </section>
          {saveFailed && (
            <p className="save-warning" role="alert">
              Local save failed. Download your images before leaving and check browser storage.
            </p>
          )}
          {activeWorkspace === WORKSPACE_REFERENCES ? (
          <section id="references-workspace" className="reference-panel" aria-label="Reference library workspace">
            <div className="reference-panel-header">
              <div>
                <h2 className="panel-title">Reference Library</h2>
                <p className="reference-panel-note">Organize references by folder while keeping each reference independent.</p>
              </div>
              <div className="folder-create-row">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(event) => setNewFolderName(event.target.value)}
                  placeholder="New folder name"
                  className="reference-name-input"
                  aria-label="New folder name"
                />
                <button type="button" className="tool-button" onClick={handleCreateFolder}>
                  + New Folder
                </button>
              </div>
            </div>

            <div className="folder-list" aria-label="Folder list">
              {folders.map((folder) => (
                <div key={folder.id} className="folder-item">
                  {renamingFolderId === folder.id ? (
                    <>
                      <input
                        value={renamingFolderName}
                        onChange={(event) => setRenamingFolderName(event.target.value)}
                        className="reference-name-input"
                        aria-label="Rename folder"
                      />
                      <button
                        type="button"
                        className="tool-button"
                        onClick={() => submitRenameFolder(folder.id)}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        className="tool-button"
                        onClick={() => {
                          setRenamingFolderId(null);
                          setRenamingFolderName('');
                        }}
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={`folder-select-button ${selectedFolderId === folder.id ? 'is-active' : ''}`}
                        onClick={() => setSelectedFolderId(folder.id)}
                      >
                        Folder: {folder.name}
                      </button>
                      {folder.id !== UNFILED_FOLDER_ID ? (
                        <button
                          type="button"
                          className="tool-button"
                          onClick={() => beginRenameFolder(folder)}
                          aria-label={`Rename ${folder.name}`}
                        >
                          Rename
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              ))}
            </div>

            <div className="reference-folder-header">
              <h3 className="folder-heading">{selectedFolder?.name ?? 'Folder'}</h3>
              <div className="reference-folder-actions">
                <button
                  type="button"
                  className="tool-button"
                  onClick={handleSelectAllReferencesForGeneration}
                  disabled={references.length === 0}
                >
                  Select All
                </button>
                <button
                  type="button"
                  className="tool-button"
                  onClick={handleClearGenerationSelection}
                  disabled={selectedReferenceIds.length === 0}
                >
                  Clear Selection
                </button>
                <button type="button" className="tool-button" onClick={openReferenceForm}>
                  + Add Reference
                </button>
              </div>
            </div>

            {isReferenceFormOpen ? (
              <div className="reference-add-dropdown" role="form" aria-label="Reference creation form">
                <label className="reference-card-label" htmlFor="new-reference-name">
                  Name
                </label>
                <input
                  id="new-reference-name"
                  value={referenceDraft.name}
                  className="reference-name-input"
                  onChange={(event) => handleReferenceDraftChange('name', event.target.value)}
                  placeholder="Reference name"
                />

                <label className="reference-card-label" htmlFor="new-reference-folder">
                  Folder
                </label>
                <select
                  id="new-reference-folder"
                  value={referenceDraft.folderId}
                  className="reference-name-input"
                  onChange={(event) => handleReferenceDraftChange('folderId', event.target.value)}
                >
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>

                <label className="reference-card-label" htmlFor="new-reference-type">
                  Type
                </label>
                <input
                  id="new-reference-type"
                  value={referenceDraft.type}
                  className="reference-name-input"
                  onChange={(event) => handleReferenceDraftChange('type', event.target.value)}
                  placeholder="Character, style, prop..."
                />

                <label className="reference-card-label" htmlFor="new-reference-purpose">
                  Purpose
                </label>
                <input
                  id="new-reference-purpose"
                  value={referenceDraft.purpose}
                  className="reference-name-input"
                  onChange={(event) => handleReferenceDraftChange('purpose', event.target.value)}
                  placeholder="Character appearance, visual style..."
                />

                <label className="reference-card-label" htmlFor="new-reference-description">
                  Description
                </label>
                <textarea
                  id="new-reference-description"
                  className="reference-notes"
                  value={referenceDraft.description}
                  onChange={(event) => handleReferenceDraftChange('description', event.target.value)}
                  placeholder="Describe this reference"
                />

                <div className="reference-create-actions">
                  <button type="button" className="tool-button" onClick={handleUploadImageClick}>
                    Upload Image
                  </button>
                  <button type="button" className="tool-button" onClick={closeReferenceForm}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : null}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleReferenceImageUpload}
              style={{ display: 'none' }}
            />

            <div className="reference-list" aria-label="Reference list">
              {referencesInSelectedFolder.length === 0 ? (
                <div className="reference-placeholder-card">
                  <p className="reference-placeholder">No references in this folder yet.</p>
                </div>
              ) : (
                referencesInSelectedFolder.map((reference, index) => (
                  <article
                    key={reference.id}
                    className={`reference-card ${reference.id === selectedReferenceId ? 'is-active' : ''}`}
                  >
                    <label className="reference-generation-toggle">
                      <input
                        type="checkbox"
                        checked={selectedReferenceIds.includes(reference.id)}
                        onChange={() => handleToggleReferenceGenerationSelection(reference.id)}
                        aria-label={`Use ${reference.name} in generation`}
                      />
                      <span>Use in generation</span>
                    </label>
                    <div className="reference-card-header">
                      <div className="reference-card-name-field">
                        <label className="reference-card-label" htmlFor={`reference-name-${reference.id}`}>
                          Edit Name
                        </label>
                        <input
                          id={`reference-name-${reference.id}`}
                          className="reference-name-input"
                          value={reference.name}
                          onChange={(event) => handleReferenceNameChange(reference.id, event.target.value)}
                          placeholder={`Reference ${index + 1}`}
                        />
                      </div>
                      <span className="reference-card-status">
                        {reference.type || 'Unspecified Type'}
                      </span>
                    </div>
                    <div className="reference-card-body">
                      <div className="reference-card-image-shell">
                        <div className="reference-view-toolbar">
                          <button type="button" className="tool-button" onClick={() => handleZoomReference(reference.id, -0.1)} aria-label={`Zoom out reference ${index + 1}`}>
                            -
                          </button>
                          <span className="reference-zoom-label">{Math.round((reference.zoom ?? 1) * 100)}%</span>
                          <button type="button" className="tool-button" onClick={() => handleZoomReference(reference.id, 0.1)} aria-label={`Zoom in reference ${index + 1}`}>
                            +
                          </button>
                          <button type="button" className="tool-button" onClick={() => handleResetReferenceView(reference.id)}>
                            Reset View
                          </button>
                        </div>
                        <div
                          className={`reference-card-image ${activeAnnotationReferenceId === reference.id ? 'is-marking' : ''}`}
                          onPointerDown={(event) => {
                            handleStartReferencePan(reference.id, event);
                          }}
                          onPointerMove={(event) => {
                            handleMoveReferencePan(reference.id, event);
                          }}
                          onPointerUp={handleEndReferencePan}
                          onPointerLeave={handleEndReferencePan}
                          onMouseDown={(event) => {
                            handleStartReferencePan(reference.id, event);
                          }}
                          onMouseMove={(event) => {
                            handleMoveReferencePan(reference.id, event);
                          }}
                          onMouseUp={handleEndReferencePan}
                          onMouseLeave={handleEndReferencePan}
                        >
                          {reference.preview ? (
                            <div className="reference-image-stage">
                              {(() => {
                                const { width, height } = getReferenceCanvasSize(reference);
                                const isAnnotationActive = activeAnnotationReferenceId === reference.id;

                                return (
                              <div
                                className="reference-image-transform"
                                style={{ transform: `translate(${reference.panX ?? 0}px, ${reference.panY ?? 0}px) scale(${reference.zoom ?? 1})`, transformOrigin: '0 0' }}
                              >
                                <canvas
                                  ref={(node) => {
                                    if (node) {
                                      annotationSurfaceRefs.current.set(reference.id, node);
                                    } else {
                                      annotationSurfaceRefs.current.delete(reference.id);
                                    }
                                  }}
                                  className={`reference-annotation-surface ${isAnnotationActive ? 'is-editing' : ''}`}
                                  width={width}
                                  height={height}
                                  aria-label={`Reference ${index + 1}`}
                                  role="img"
                                  onPointerDown={(event) => {
                                    if (!isAnnotationActive) {
                                      return;
                                    }
                                    event.preventDefault();
                                    event.stopPropagation();
                                    handleStartAnnotation(reference.id, event);
                                  }}
                                  onPointerMove={(event) => {
                                    if (!isAnnotationActive) {
                                      return;
                                    }
                                    event.preventDefault();
                                    event.stopPropagation();
                                    handleContinueAnnotation(reference.id, event);
                                  }}
                                  onPointerUp={(event) => {
                                    if (!isAnnotationActive) {
                                      return;
                                    }
                                    event.preventDefault();
                                    event.stopPropagation();
                                    handleEndAnnotation(reference.id);
                                  }}
                                  onPointerLeave={(event) => {
                                    if (!isAnnotationActive) {
                                      return;
                                    }
                                    event.preventDefault();
                                    event.stopPropagation();
                                    handleEndAnnotation(reference.id);
                                  }}
                                  onMouseDown={(event) => {
                                    if (!isAnnotationActive) {
                                      return;
                                    }
                                    event.preventDefault();
                                    event.stopPropagation();
                                    handleStartAnnotation(reference.id, event);
                                  }}
                                  onMouseMove={(event) => {
                                    if (!isAnnotationActive) {
                                      return;
                                    }
                                    event.preventDefault();
                                    event.stopPropagation();
                                    handleContinueAnnotation(reference.id, event);
                                  }}
                                  onMouseUp={(event) => {
                                    if (!isAnnotationActive) {
                                      return;
                                    }
                                    event.preventDefault();
                                    event.stopPropagation();
                                    handleEndAnnotation(reference.id);
                                  }}
                                  onMouseLeave={(event) => {
                                    if (!isAnnotationActive) {
                                      return;
                                    }
                                    event.preventDefault();
                                    event.stopPropagation();
                                    handleEndAnnotation(reference.id);
                                  }}
                                />
                              </div>
                                );
                              })()}
                            </div>
                          ) : (
                            <div className="reference-card-empty-state">
                              No preview
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="reference-card-meta">
                        <label className="reference-card-label" htmlFor={`reference-type-${reference.id}`}>
                          Type
                        </label>
                        <input
                          id={`reference-type-${reference.id}`}
                          className="reference-name-input"
                          value={reference.type ?? ''}
                          onChange={(event) =>
                            handleReferenceTypeChange(reference.id, event.target.value)
                          }
                          placeholder="Character, style, prop..."
                        />
                        <label className="reference-card-label" htmlFor={`reference-purpose-${reference.id}`}>
                          Purpose
                        </label>
                        <input
                          id={`reference-purpose-${reference.id}`}
                          className="reference-name-input"
                          value={reference.purpose ?? ''}
                          onChange={(event) =>
                            handleReferencePurposeChange(reference.id, event.target.value)
                          }
                          placeholder="Character appearance, visual style..."
                        />
                        <div className="reference-annotation-list" aria-label="Reference annotations">
                          {reference.annotations.length === 0 ? (
                            <p className="reference-annotation-empty">No highlights yet.</p>
                          ) : (
                            reference.annotations.map((annotation, annotationIndex) => (
                              <div key={annotation.id} className="reference-annotation-item">
                                <span
                                  className="reference-annotation-swatch"
                                  style={{ backgroundColor: annotation.color }}
                                />
                                <span className="reference-annotation-label">
                                  Highlight {annotationIndex + 1}
                                </span>
                                <button
                                  type="button"
                                  className="reference-annotation-remove"
                                  onClick={() => handleRemoveAnnotation(reference.id, annotation.id)}
                                >
                                  Remove
                                </button>
                                <label className="reference-annotation-instruction-label" htmlFor={`annotation-instruction-${annotation.id}`}>
                                  Instruction
                                </label>
                                <textarea
                                  id={`annotation-instruction-${annotation.id}`}
                                  className="reference-annotation-instruction"
                                  value={annotation.instruction ?? ''}
                                  onChange={(event) =>
                                    handleAnnotationInstructionChange(reference.id, annotation.id, event.target.value)
                                  }
                                  placeholder="Describe this highlighted region"
                                />
                              </div>
                            ))
                          )}
                        </div>
                        <label className="reference-card-label" htmlFor={`reference-notes-${reference.id}`}>
                          Edit Description
                        </label>
                        <textarea
                          id={`reference-notes-${reference.id}`}
                          className="reference-notes"
                          value={reference.description}
                          onChange={(event) =>
                            handleReferenceDescriptionChange(reference.id, event.target.value)
                          }
                          placeholder="Tell us about this reference..."
                        />
                        <label className="reference-card-label" htmlFor={`reference-ai-instructions-${reference.id}`}>
                          AI Instructions
                        </label>
                        <textarea
                          id={`reference-ai-instructions-${reference.id}`}
                          className="reference-notes"
                          value={reference.aiInstructions ?? ''}
                          onChange={(event) =>
                            handleReferenceAiInstructionsChange(reference.id, event.target.value)
                          }
                          placeholder="Describe how AI should use this reference..."
                        />
                        <div className="reference-card-actions">
                          <button
                            type="button"
                            className={`tool-button ${reference.id === selectedReferenceId ? 'is-active' : ''}`}
                            onClick={() => handleSelectReference(reference.id)}
                          >
                            {reference.id === selectedReferenceId ? 'Selected' : 'Select'}
                          </button>
                          <label className="reference-card-label" htmlFor={`reference-folder-${reference.id}`}>
                            Reference Folder
                          </label>
                          <select
                            id={`reference-folder-${reference.id}`}
                            className="reference-name-input"
                            value={reference.folderId}
                            onChange={(event) =>
                              handleReferenceFolderChange(reference.id, event.target.value)
                            }
                          >
                            {folders.map((folder) => (
                              <option key={folder.id} value={folder.id}>
                                {folder.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className={`tool-button ${activeAnnotationReferenceId === reference.id ? 'is-active' : ''}`}
                            onClick={() => handleToggleAnnotationMode(reference.id)}
                          >
                            {activeAnnotationReferenceId === reference.id ? 'Editing Annotations' : 'Edit Annotations'}
                          </button>
                          <div className="annotation-color-row" aria-label="Annotation color selection">
                            {ANNOTATION_COLORS.map((colour) => (
                              <button
                                key={colour}
                                type="button"
                                className={`annotation-color-swatch ${annotationColor === colour ? 'is-selected' : ''}`}
                                style={{ backgroundColor: colour }}
                                onClick={() => setAnnotationColor(colour)}
                                aria-label={`Use ${colour} annotation colour`}
                              />
                            ))}
                          </div>
                          <button
                            type="button"
                            className="tool-button"
                            onClick={() => handleClearHighlights(reference.id)}
                          >
                            Clear Highlights
                          </button>
                          <button
                            type="button"
                            className="tool-button"
                            onClick={() => handleRemoveReference(reference.id)}
                          >
                            Delete Reference
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                ))
              )}
            </div>
          </section>
          ) : null}
          {activeWorkspace === WORKSPACE_REFERENCES ? (
          <div
            className="workspace-divider"
            role="separator"
            aria-label="Resize workspace panels"
            aria-orientation="vertical"
            onPointerDown={handlePanelDividerPointerDown}
          />
          ) : null}
          {activeWorkspace === WORKSPACE_COMPOSITION ? (
          <section
            id="composition-workspace-panel"
            className={`canvas-panel ${activeWorkspace === WORKSPACE_COMPOSITION ? 'is-full-width' : ''}`}
            aria-label="Canvas workspace"
          >
            <div className="canvas-panel-header">
              <h1 className="canvas-title">Drawing / Composition Canvas</h1>
              <button
                type="button"
                className="tool-button"
                onClick={() => setIsCompositionCollapsed((currentValue) => !currentValue)}
              >
                {isCompositionCollapsed ? 'Show Composition Canvas' : 'Collapse Composition'}
              </button>
            </div>
            <div className="generation-summary" aria-label="Generation selection summary">
              <p data-testid="selected-reference-count">
                Selected for generation: {selectedReferenceIds.length} references
              </p>
              <p className="generation-summary-composition">Composition is always included.</p>
              {selectedReferencesForGeneration.length > 0 ? (
                <ul className="generation-summary-list">
                  {selectedReferencesForGeneration.map((reference) => (
                    <li key={reference.id}>{reference.name}</li>
                  ))}
                </ul>
              ) : (
                <p className="generation-summary-empty">No references selected yet.</p>
              )}
            </div>
            {isCompositionCollapsed ? (
              <div className="composition-collapsed-bar">
                <button
                  type="button"
                  className="tool-button"
                  onClick={() => setIsCompositionCollapsed(false)}
                >
                  Show Composition Canvas
                </button>
              </div>
            ) : null}
            <div
              className={`composition-workspace ${isCompositionCollapsed ? 'is-collapsed' : ''}`}
              aria-hidden={isCompositionCollapsed}
            >
            <div className="tool-controls" role="group" aria-label="Tool selection">
            <button
              type="button"
              className={`tool-button ${activeTool === TOOL_BRUSH ? 'is-active' : ''}`}
              onClick={selectBrush}
              aria-pressed={activeTool === TOOL_BRUSH}
            >
              Brush
            </button>
            <button
              type="button"
              className={`tool-button ${activeTool === TOOL_ERASER ? 'is-active' : ''}`}
              onClick={selectEraser}
              aria-pressed={activeTool === TOOL_ERASER}
            >
              Eraser
            </button>
            <button
              type="button"
              className="tool-button"
              onClick={handleUndo}
              disabled={!historyState.canUndo}
              aria-label="Undo"
            >
              Undo
            </button>
            <button
              type="button"
              className="tool-button"
              onClick={handleRedo}
              disabled={!historyState.canRedo}
              aria-label="Redo"
            >
              Redo
            </button>
            <button
              type="button"
              className="tool-button"
              onClick={handleClearDrawing}
              disabled={!historyState.hasDrawing}
              aria-label="Clear Drawing"
            >
              Clear Drawing
            </button>
            <button
              type="button"
              className="tool-button"
              onClick={handleResetCanvas}
              disabled={!historyState.hasDrawing && !historyState.hasReferenceImage}
              aria-label="Reset Canvas"
            >
              Reset Canvas
            </button>
            <button
              type="button"
              className="tool-button"
              onClick={openReferenceForm}
              aria-label="New Reference"
            >
              New Reference
            </button>
            <button
              type="button"
              className="tool-button"
              onClick={handleDownloadCanvas}
              aria-label="Download PNG"
            >
              Download PNG
            </button>
          </div>
          <div className="brush-controls" aria-label="Brush controls">
            <label className="brush-label" htmlFor="brush-size-slider">
              Brush Size
            </label>
            <div className="brush-control-row">
              <button
                className="brush-button"
                type="button"
                onClick={decreaseBrushSize}
                aria-label="Decrease brush size"
              >
                -
              </button>
              <input
                id="brush-size-slider"
                className="brush-slider"
                type="range"
                min={MIN_BRUSH_SIZE}
                max={MAX_BRUSH_SIZE}
                step="1"
                value={brushSize}
                onChange={handleBrushSizeChange}
                aria-label="Brush size"
              />
              <button
                className="brush-button"
                type="button"
                onClick={increaseBrushSize}
                aria-label="Increase brush size"
              >
                +
              </button>
              <output className="brush-value" htmlFor="brush-size-slider" aria-live="polite">
                {brushSize}px
              </output>
            </div>
          </div>
          <div className="colour-controls" aria-label="Colour selection">
            <span className="brush-label">Colours</span>
            <div className="colour-swatch-row">
              {COLOR_OPTIONS.map((colour) => (
                <button
                  key={colour}
                  type="button"
                  className={`colour-swatch ${selectedColour === colour ? 'is-selected' : ''}`}
                  style={{ backgroundColor: colour }}
                  onClick={() => setSelectedColour(colour)}
                  aria-label={`Select ${colour} colour`}
                />
              ))}
            </div>
          </div>
          <DrawingCanvas
            key={currentProject.id}
            ref={canvasRef}
            brushSize={brushSize}
            color={selectedColour}
            tool={activeTool}
            referenceImage={activeReference?.image ?? null}
            persistedState={compositionState.persistedState}
            onHistoryChange={handleHistoryChange}
            onCanvasStateChange={handleCanvasStateChange}
          />
          </div>
        </section>
          ) : null}
          {activeWorkspace === WORKSPACE_GENERATION ? (
            <section
              id="generation-workspace"
              className="generation-workspace"
              aria-label="Generation workspace"
            >
              <div className="generation-workspace-header">
                <h2 className="panel-title">Generation</h2>
              </div>
              <div className="generation-layout">
                <article className="generation-composition-panel" aria-label="Generation composition context">
                  <h3 className="folder-heading">Composition</h3>
                  <CompositionPreview composition={compositionState} />
                  <dl className="generation-composition-metrics">
                    <div>
                      <dt>Size</dt>
                      <dd>{compositionState.width} x {compositionState.height}</dd>
                    </div>
                    <div>
                      <dt>Strokes</dt>
                      <dd>{compositionState.persistedState?.strokes?.length ?? 0}</dd>
                    </div>
                  </dl>
                </article>
                <article className="generation-settings-panel" aria-label="Generation settings">
                  <label className="reference-card-label" htmlFor="image-provider">
                    Image provider
                  </label>
                  <select
                    id="image-provider"
                    className="reference-name-input"
                    value={provider}
                    aria-describedby="provider-status"
                    onChange={(event) => setProviderChoice(event.target.value)}
                  >
                    {Object.entries(IMAGE_PROVIDERS).map(([id, info]) => (
                      <option key={id} value={id}>{info.label} · {info.model}</option>
                    ))}
                  </select>
                  <p id="provider-status" className="generation-history-meta" aria-live="polite">
                    {configuredProviders && !configuredProviders.includes(provider)
                      ? `Set ${providerInfo.keyName} on the server and restart the API, or choose another provider.`
                      : `Generate sends your inputs to ${providerInfo.label}. API charges may apply.`}
                  </p>
                  <label className="reference-card-label" htmlFor="generation-prompt">
                    Prompt
                  </label>
                  <textarea
                    id="generation-prompt"
                    className="generation-prompt-input"
                    value={generationPrompt}
                    onChange={(event) => setGenerationPrompt(event.target.value)}
                    placeholder="Sid stands inside the laboratory while examining the strange crystal."
                  />
                  <div className="generation-reference-section">
                    <h3 className="folder-heading">Selected References</h3>
                    {selectedReferencesForGeneration.length === 0 ? (
                      <p className="generation-summary-empty">No references selected yet.</p>
                    ) : (
                      <ul className="generation-reference-list">
                        {selectedReferencesForGeneration.map((reference) => (
                          <li key={reference.id} className="generation-reference-item">
                            {reference.preview || reference.annotatedImage || reference.originalImage?.src ? (
                              <img
                                src={reference.preview || reference.annotatedImage || reference.originalImage?.src}
                                alt={reference.name || 'Selected reference'}
                                className="generation-reference-thumb"
                              />
                            ) : (
                              <div className="generation-reference-thumb generation-reference-thumb-empty" aria-hidden="true" />
                            )}
                            <div className="generation-reference-meta">
                              <p className="generation-reference-name">{reference.name || 'Untitled reference'}</p>
                              <p className="generation-reference-detail">Type: {reference.type || 'Unspecified'}</p>
                              <p className="generation-reference-detail">Purpose: {reference.purpose || 'Unspecified'}</p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <label className="reference-card-label" htmlFor="generation-output-count">
                    Outputs
                  </label>
                  <select
                    id="generation-output-count"
                    className="reference-name-input"
                    value={generationOutputCount}
                    onChange={(event) => setGenerationOutputCount(Number(event.target.value))}
                  >
                    {GENERATION_OUTPUT_OPTIONS.map((countOption) => (
                      <option key={countOption} value={countOption}>
                        {countOption}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="tool-button generation-generate-button"
                    onClick={handleGenerateFromWorkspace}
                    disabled={isGenerating}
                  >
                    {isGenerating ? 'Generating…' : 'Generate'}
                  </button>
                </article>
              </div>
              <GenerationGallery
                generations={generations}
                busy={isGenerating}
                onRegenerate={regenerate}
                onUseReference={useOutputAsReference}
              />
            </section>
          ) : null}
          {import.meta.env.MODE === 'test' && (
            <>
              <pre data-testid="generation-request-json" hidden>{JSON.stringify(generationRequest)}</pre>
              <pre data-testid="project-generations-json" hidden>{JSON.stringify(generations)}</pre>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
