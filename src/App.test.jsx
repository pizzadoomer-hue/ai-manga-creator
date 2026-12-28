import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import {
  __getRawProjectManagerStateForTesting,
  __setRawProjectManagerStateForTesting,
  clearProjectManagerState,
  loadProjectManagerState,
} from './storage/projectStore';

const originalFileReader = globalThis.FileReader;
const originalImage = globalThis.Image;
const originalPointerEvent = globalThis.PointerEvent;
const originalCanvasGetContext = HTMLCanvasElement.prototype.getContext;
const originalCanvasToDataURL = HTMLCanvasElement.prototype.toDataURL;
const originalCanvasSetPointerCapture = HTMLCanvasElement.prototype.setPointerCapture;
const originalCanvasReleasePointerCapture = HTMLCanvasElement.prototype.releasePointerCapture;
const originalCanvasHasPointerCapture = HTMLCanvasElement.prototype.hasPointerCapture;
const originalElementSetPointerCapture = HTMLElement.prototype.setPointerCapture;
const originalElementReleasePointerCapture = HTMLElement.prototype.releasePointerCapture;
const originalElementHasPointerCapture = HTMLElement.prototype.hasPointerCapture;
let drawImageCallCount = 0;

beforeEach(() => {
  drawImageCallCount = 0;
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));

  HTMLCanvasElement.prototype.getContext = function getContext() {
    return {
      fillStyle: '#ffffff',
      strokeStyle: '#000000',
      lineWidth: 1,
      lineCap: 'round',
      lineJoin: 'round',
      globalAlpha: 1,
      beginPath() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      fillRect() {},
      clearRect() {},
      drawImage() {
        drawImageCallCount += 1;
      },
    };
  };

  HTMLCanvasElement.prototype.toDataURL = function toDataURL() {
    return 'data:image/png;base64,mock';
  };

  HTMLCanvasElement.prototype.setPointerCapture = function setPointerCapture(pointerId) {
    if (!this.__capturedPointerIds) {
      this.__capturedPointerIds = new Set();
    }
    this.__capturedPointerIds.add(pointerId);
  };
  HTMLCanvasElement.prototype.releasePointerCapture = function releasePointerCapture(pointerId) {
    this.__capturedPointerIds?.delete(pointerId);
  };
  HTMLCanvasElement.prototype.hasPointerCapture = function hasPointerCapture(pointerId) {
    return this.__capturedPointerIds?.has(pointerId) ?? false;
  };

  HTMLElement.prototype.setPointerCapture = function setPointerCapture(pointerId) {
    if (!this.__capturedPointerIds) {
      this.__capturedPointerIds = new Set();
    }
    this.__capturedPointerIds.add(pointerId);
  };
  HTMLElement.prototype.releasePointerCapture = function releasePointerCapture(pointerId) {
    this.__capturedPointerIds?.delete(pointerId);
  };
  HTMLElement.prototype.hasPointerCapture = function hasPointerCapture(pointerId) {
    return this.__capturedPointerIds?.has(pointerId) ?? false;
  };

  class MockFileReader {
    constructor() {
      this.onload = null;
      this.result = '';
    }

    readAsDataURL() {
      this.result = 'data:image/png;base64,abc123';
      if (this.onload) {
        this.onload();
      }
    }
  }

  class MockImage {
    constructor() {
      this.onload = null;
      this._src = '';
    }

    set src(value) {
      this._src = value;
      if (this.onload) {
        this.onload();
      }
    }

    get src() {
      return this._src;
    }
  }

  class MockPointerEvent extends MouseEvent {
    constructor(type, eventInit = {}) {
      super(type, eventInit);
      Object.defineProperty(this, 'pointerId', {
        configurable: true,
        value: eventInit.pointerId ?? 1,
      });
      Object.defineProperty(this, 'pointerType', {
        configurable: true,
        value: eventInit.pointerType ?? 'mouse',
      });
      Object.defineProperty(this, 'buttons', {
        configurable: true,
        value: eventInit.buttons ?? 0,
      });
    }
  }

  globalThis.FileReader = MockFileReader;
  globalThis.Image = MockImage;
  globalThis.PointerEvent = MockPointerEvent;
  window.Image = MockImage;
  window.PointerEvent = MockPointerEvent;
});

afterEach(async () => {
  HTMLCanvasElement.prototype.getContext = originalCanvasGetContext;
  HTMLCanvasElement.prototype.toDataURL = originalCanvasToDataURL;
  HTMLCanvasElement.prototype.setPointerCapture = originalCanvasSetPointerCapture;
  HTMLCanvasElement.prototype.releasePointerCapture = originalCanvasReleasePointerCapture;
  HTMLCanvasElement.prototype.hasPointerCapture = originalCanvasHasPointerCapture;
  HTMLElement.prototype.setPointerCapture = originalElementSetPointerCapture;
  HTMLElement.prototype.releasePointerCapture = originalElementReleasePointerCapture;
  HTMLElement.prototype.hasPointerCapture = originalElementHasPointerCapture;
  globalThis.FileReader = originalFileReader;
  globalThis.Image = originalImage;
  globalThis.PointerEvent = originalPointerEvent;
  window.Image = originalImage;
  window.PointerEvent = originalPointerEvent;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await clearProjectManagerState();
});

function createProjectFromDashboard(name = 'Test Project') {
  fireEvent.click(screen.getByRole('button', { name: /\+ new project/i }));
  fireEvent.change(screen.getByLabelText(/project name/i), { target: { value: name } });
  fireEvent.click(screen.getByRole('button', { name: /create project/i }));
}

function renderEditor(projectName = 'Test Project') {
  const rendered = render(<App />);
  createProjectFromDashboard(projectName);
  return rendered;
}

function openReferenceForm() {
  fireEvent.click(screen.getByRole('button', { name: /\+ add reference/i }));
  return screen.getByRole('form', { name: /reference creation form/i });
}

function createBlankReference({ name, folderName, type = '', purpose = '', description = '' }) {
  const form = openReferenceForm();
  const formScope = within(form);

  if (name) {
    fireEvent.change(formScope.getByLabelText(/^name$/i), { target: { value: name } });
  }

  if (folderName) {
    fireEvent.change(formScope.getByLabelText(/^folder$/i), { target: { value: folderName } });
  }

  fireEvent.change(formScope.getByLabelText(/^type$/i), { target: { value: type } });
  fireEvent.change(formScope.getByLabelText(/^purpose$/i), { target: { value: purpose } });
  fireEvent.change(formScope.getByLabelText(/^description$/i), { target: { value: description } });
  fireEvent.change(document.querySelector('input[type="file"]'), {
    target: { files: [new File(['image'], 'sample.png', { type: 'image/png' })] },
  });
}

function createUploadedReference(container, { name, folderName, type = '', purpose = '', description = '' }) {
  const form = openReferenceForm();
  const formScope = within(form);

  if (name) {
    fireEvent.change(formScope.getByLabelText(/^name$/i), { target: { value: name } });
  }

  if (folderName) {
    fireEvent.change(formScope.getByLabelText(/^folder$/i), { target: { value: folderName } });
  }

  fireEvent.change(formScope.getByLabelText(/^type$/i), { target: { value: type } });
  fireEvent.change(formScope.getByLabelText(/^purpose$/i), { target: { value: purpose } });
  fireEvent.change(formScope.getByLabelText(/^description$/i), { target: { value: description } });

  fireEvent.change(container.querySelector('input[type="file"]'), {
    target: { files: [new File(['image'], 'sample.png', { type: 'image/png' })] },
  });
}

function getReferenceCardByName(name) {
  const nameInput = screen.getByDisplayValue(name);
  return nameInput.closest('.reference-card');
}

function toggleUseInGeneration(name) {
  const card = getReferenceCardByName(name);
  const checkbox = within(card).getByRole('checkbox', {
    name: new RegExp(`use ${name} in generation`, 'i'),
  });
  fireEvent.click(checkbox);
  return checkbox;
}

function getGenerationRequest() {
  return JSON.parse(screen.getByTestId('generation-request-json').textContent);
}

function getProjectGenerations() {
  return JSON.parse(screen.getByTestId('project-generations-json').textContent);
}

async function createGenerationFromCurrentContext(options = {}) {
  const tools = window.__APP_TEST_GENERATION_TOOLS__;
  if (!tools || typeof tools.createGenerationFromCurrentContext !== 'function') {
    throw new Error('Generation test tools are not available.');
  }

  let generationRecord = null;
  await act(async () => {
    generationRecord = tools.createGenerationFromCurrentContext(options);
  });

  return generationRecord;
}

function getAiInstructionsTextarea(name) {
  const card = getReferenceCardByName(name);
  return within(card).getByLabelText(/ai instructions/i);
}

function setAiInstructions(name, value) {
  fireEvent.change(getAiInstructionsTextarea(name), {
    target: { value },
  });
}

function getDescriptionTextarea(name) {
  const card = getReferenceCardByName(name);
  return within(card).getByLabelText(/edit description/i);
}

function getReferenceImageViewport(name) {
  const card = getReferenceCardByName(name);
  return card.querySelector('.reference-card-image');
}

function getReferenceTransform(name) {
  const card = getReferenceCardByName(name);
  return card.querySelector('.reference-image-transform');
}

function parseReferenceTransform(transformValue) {
  const match = /translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/.exec(
    transformValue ?? ''
  );

  if (!match) {
    return { x: 0, y: 0, scale: 1 };
  }

  return {
    x: Number(match[1]),
    y: Number(match[2]),
    scale: Number(match[3]),
  };
}

function getProjectCard(projectName) {
  return screen.getByText(projectName).closest('.project-card');
}

function openProjectFromDashboard(projectName) {
  fireEvent.click(within(getProjectCard(projectName)).getByRole('button', { name: /open/i }));
}

function openGenerationWorkspace() {
  fireEvent.click(screen.getByRole('tab', { name: /generation/i }));
}

function mockExecuteResponse(responseBody, { ok = true, status = 200 } = {}) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status,
    json: async () => responseBody,
  });

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function openCompositionWorkspace() {
  fireEvent.click(screen.getByRole('tab', { name: /composition/i }));
}

function drawCompositionStroke(container, startPoint, endPoint) {
  openCompositionWorkspace();
  const drawingCanvas = container.querySelector('.drawing-canvas');

  fireEvent.pointerDown(drawingCanvas, {
    pointerId: 1,
    pointerType: 'mouse',
    clientX: startPoint.x,
    clientY: startPoint.y,
    button: 0,
    buttons: 1,
  });
  fireEvent.pointerMove(drawingCanvas, {
    pointerId: 1,
    pointerType: 'mouse',
    clientX: endPoint.x,
    clientY: endPoint.y,
    button: 0,
    buttons: 1,
  });
  fireEvent.pointerUp(drawingCanvas, {
    pointerId: 1,
    pointerType: 'mouse',
    clientX: endPoint.x,
    clientY: endPoint.y,
    button: 0,
    buttons: 0,
  });
  fireEvent.pointerLeave(drawingCanvas, {
    pointerId: 1,
    pointerType: 'mouse',
    clientX: endPoint.x,
    clientY: endPoint.y,
    button: 0,
    buttons: 0,
  });
}

test('project dashboard renders', () => {
  render(<App />);

  expect(screen.getByText(/ai manga creation/i)).toBeDefined();
  expect(screen.getByRole('button', { name: /\+ new project/i })).toBeDefined();
  expect(screen.getByText(/recent projects/i)).toBeDefined();
});

test('new project ui opens', () => {
  render(<App />);

  fireEvent.click(screen.getByRole('button', { name: /\+ new project/i }));

  expect(screen.getByLabelText(/project name/i)).toBeDefined();
  expect(screen.getByLabelText(/canvas format/i)).toBeDefined();
});

test('project cannot be created with an empty name', () => {
  render(<App />);

  fireEvent.click(screen.getByRole('button', { name: /\+ new project/i }));
  fireEvent.click(screen.getByRole('button', { name: /create project/i }));

  expect(screen.getByText(/recent projects/i)).toBeDefined();
  expect(screen.queryByText(/reference library/i)).toBeNull();
});

test('project can be created', () => {
  render(<App />);

  createProjectFromDashboard('My Manga');

  expect(screen.getByText('My Manga')).toBeDefined();
});

test('creating a project persists it locally', async () => {
  render(<App />);

  createProjectFromDashboard('My Manga');

  await waitFor(async () => {
    const storedState = await loadProjectManagerState();
    expect(storedState?.projects).toHaveLength(1);
    expect(storedState?.projects[0].name).toBe('My Manga');
    expect(storedState?.projects[0].generations).toEqual([]);
  });
});

test('default folders exist', () => {
  renderEditor();

  expect(screen.getByRole('button', { name: /folder: characters/i })).toBeDefined();
  expect(screen.getByRole('button', { name: /folder: environments/i })).toBeDefined();
  expect(screen.getByRole('button', { name: /folder: art styles/i })).toBeDefined();
  expect(screen.getByRole('button', { name: /folder: props/i })).toBeDefined();
  expect(screen.getByRole('button', { name: /folder: composition/i })).toBeDefined();
});

test('reference creation form only offers upload image and cancel actions', () => {
  renderEditor();

  const form = openReferenceForm();
  const formScope = within(form);

  expect(formScope.getByRole('button', { name: /upload image/i })).toBeDefined();
  expect(formScope.getByRole('button', { name: /cancel/i })).toBeDefined();
  expect(formScope.queryByRole('button', { name: /blank drawing reference/i })).toBeNull();
});

test('new folder can be created', () => {
  renderEditor();

  fireEvent.change(screen.getByLabelText(/new folder name/i), { target: { value: 'Shots' } });
  fireEvent.click(screen.getByRole('button', { name: /\+ new folder/i }));

  expect(screen.getByRole('button', { name: /folder: shots/i })).toBeDefined();
});

test('folder can be renamed', () => {
  renderEditor();

  fireEvent.click(screen.getByRole('button', { name: /rename characters/i }));
  fireEvent.change(screen.getByLabelText(/rename folder/i), { target: { value: 'Heroes' } });
  fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

  expect(screen.getByRole('button', { name: /folder: heroes/i })).toBeDefined();
});

test('reference can be assigned to a folder at creation', () => {
  renderEditor();

  createBlankReference({
    name: 'Main Manga Style',
    folderName: 'folder-art-styles',
    type: 'Style',
    purpose: 'Visual style',
    description: 'Defines linework and rendering style.',
  });

  fireEvent.click(screen.getByRole('button', { name: /folder: art styles/i }));

  expect(screen.getByDisplayValue('Main Manga Style')).toBeDefined();
  expect(screen.getByDisplayValue('Style')).toBeDefined();
  expect(screen.getByDisplayValue('Visual style')).toBeDefined();
});

test('new references start with empty ai instructions', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });

  expect(getAiInstructionsTextarea('Sid').value).toBe('');
});

test('ai instructions can be edited per reference', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  setAiInstructions('Sid', 'Keep hairstyle and outfit consistent.');

  expect(getAiInstructionsTextarea('Sid').value).toBe('Keep hairstyle and outfit consistent.');
});

test('two references can store different ai instructions independently', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  createBlankReference({ name: 'Kaya', type: 'Character' });

  setAiInstructions('Sid', 'Use Sid proportions.');
  setAiInstructions('Kaya', 'Use Kaya proportions.');

  expect(getAiInstructionsTextarea('Sid').value).toBe('Use Sid proportions.');
  expect(getAiInstructionsTextarea('Kaya').value).toBe('Use Kaya proportions.');
});

test('multiple references can exist in the same folder', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character', purpose: 'Character appearance' });
  createBlankReference({ name: 'Kaya', type: 'Character', purpose: 'Character appearance' });

  expect(screen.getByDisplayValue('Sid')).toBeDefined();
  expect(screen.getByDisplayValue('Kaya')).toBeDefined();
});

test('references in different folders remain independent', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', folderName: 'folder-characters', type: 'Character' });
  createBlankReference({ name: 'City Street', folderName: 'folder-environments', type: 'Environment' });

  fireEvent.click(screen.getByRole('button', { name: /folder: characters/i }));
  expect(screen.getByDisplayValue('Sid')).toBeDefined();
  expect(screen.queryByDisplayValue('City Street')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /folder: environments/i }));
  expect(screen.getByDisplayValue('City Street')).toBeDefined();
  expect(screen.queryByDisplayValue('Sid')).toBeNull();
});

test('moving a reference changes its folder', () => {
  renderEditor();

  createBlankReference({ name: 'Katana', folderName: 'folder-props', type: 'Prop' });

  fireEvent.change(screen.getByLabelText(/reference folder/i), {
    target: { value: 'folder-composition' },
  });

  fireEvent.click(screen.getByRole('button', { name: /folder: props/i }));
  expect(screen.queryByDisplayValue('Katana')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /folder: composition/i }));
  expect(screen.getByDisplayValue('Katana')).toBeDefined();
});

test('unfiled folder is protected from renaming', () => {
  renderEditor();

  expect(screen.queryByRole('button', { name: /rename unfiled/i })).toBeNull();
});

test('existing reference highlighting workflow still works', () => {
  const { container } = renderEditor();

  createUploadedReference(container, {
    name: 'Sid',
    folderName: 'folder-characters',
    type: 'Character',
    purpose: 'Character appearance',
    description: 'Defines facial features and clothing.',
  });

  fireEvent.click(screen.getByRole('button', { name: /edit annotations/i }));

  const annotationCanvas = container.querySelector('.reference-annotation-surface');
  expect(annotationCanvas).toBeDefined();

  fireEvent.pointerDown(annotationCanvas, { pointerId: 1, clientX: 20, clientY: 20, button: 0 });
  fireEvent.pointerMove(annotationCanvas, { pointerId: 1, clientX: 60, clientY: 60, button: 0 });
  fireEvent.pointerUp(annotationCanvas, { pointerId: 1, clientX: 60, clientY: 60, button: 0 });

  expect(screen.getByLabelText(/^instruction$/i)).toBeDefined();
});

test('references initially have generation selection disabled', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  createBlankReference({ name: 'Kaya', type: 'Character' });

  const sidCard = getReferenceCardByName('Sid');
  const kayaCard = getReferenceCardByName('Kaya');
  const sidCheckbox = within(sidCard).getByRole('checkbox', { name: /use sid in generation/i });
  const kayaCheckbox = within(kayaCard).getByRole('checkbox', { name: /use kaya in generation/i });

  expect(sidCheckbox.checked).toBe(false);
  expect(kayaCheckbox.checked).toBe(false);
});

test('user can select a reference for generation', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  const sidCheckbox = toggleUseInGeneration('Sid');

  expect(sidCheckbox.checked).toBe(true);
  expect(getGenerationRequest().selectedReferenceIds).toHaveLength(1);
});

test('user can deselect a reference', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  const sidCheckbox = toggleUseInGeneration('Sid');
  expect(sidCheckbox.checked).toBe(true);

  fireEvent.click(sidCheckbox);
  expect(sidCheckbox.checked).toBe(false);
  expect(getGenerationRequest().selectedReferenceIds).toHaveLength(0);
});

test('selecting one reference does not select another', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  createBlankReference({ name: 'Kaya', type: 'Character' });

  toggleUseInGeneration('Sid');

  const kayaCard = getReferenceCardByName('Kaya');
  const kayaCheckbox = within(kayaCard).getByRole('checkbox', { name: /use kaya in generation/i });
  expect(kayaCheckbox.checked).toBe(false);
});

test('selecting a reference does not change its active editing state', () => {
  const { container } = renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  createBlankReference({ name: 'Kaya', type: 'Character' });

  const sidCard = getReferenceCardByName('Sid');
  fireEvent.click(within(sidCard).getByRole('button', { name: /^select$/i }));

  const selectedBefore = container.querySelectorAll('.reference-card .tool-button.is-active');
  expect(selectedBefore.length).toBeGreaterThan(0);

  toggleUseInGeneration('Kaya');

  const selectedAfter = within(sidCard).getByRole('button', { name: /selected/i });
  expect(selectedAfter).toBeDefined();
});

test('selection persists while navigating between folders', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', folderName: 'folder-characters', type: 'Character' });
  createBlankReference({ name: 'Jungle', folderName: 'folder-environments', type: 'Environment' });

  fireEvent.click(screen.getByRole('button', { name: /folder: characters/i }));
  toggleUseInGeneration('Sid');

  fireEvent.click(screen.getByRole('button', { name: /folder: environments/i }));
  fireEvent.click(screen.getByRole('button', { name: /folder: characters/i }));

  const sidCard = getReferenceCardByName('Sid');
  const sidCheckbox = within(sidCard).getByRole('checkbox', { name: /use sid in generation/i });
  expect(sidCheckbox.checked).toBe(true);
});

test('moving a reference between folders keeps generation selection', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', folderName: 'folder-characters', type: 'Character' });
  const sidCheckbox = toggleUseInGeneration('Sid');
  expect(sidCheckbox.checked).toBe(true);

  fireEvent.change(screen.getByLabelText(/reference folder/i), {
    target: { value: 'folder-environments' },
  });

  fireEvent.click(screen.getByRole('button', { name: /folder: environments/i }));

  const movedSidCard = getReferenceCardByName('Sid');
  const movedSidCheckbox = within(movedSidCard).getByRole('checkbox', { name: /use sid in generation/i });
  expect(movedSidCheckbox.checked).toBe(true);
});

test('select all selects all available references', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  createBlankReference({ name: 'Kaya', type: 'Character' });
  createBlankReference({ name: 'Lucius', type: 'Character' });

  fireEvent.click(screen.getByRole('button', { name: /select all/i }));
  expect(getGenerationRequest().selectedReferenceIds).toHaveLength(3);
});

test('clear selection deselects all references', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  createBlankReference({ name: 'Kaya', type: 'Character' });

  fireEvent.click(screen.getByRole('button', { name: /select all/i }));
  fireEvent.click(screen.getByRole('button', { name: /clear selection/i }));

  expect(getGenerationRequest().selectedReferenceIds).toHaveLength(0);
});

test('current composition is automatically part of generation request', () => {
  renderEditor();

  const request = getGenerationRequest();
  expect(request.composition.included).toBe(true);
  expect(request.composition.kind).toBe('current-composition-canvas');
});

test('composition cannot be excluded through reference checkboxes', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });

  const checkboxes = screen.getAllByRole('checkbox');
  expect(checkboxes.length).toBe(1);
  expect(screen.queryByRole('checkbox', { name: /composition/i })).toBeNull();
});

test('generation request contains selected reference ids', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  createBlankReference({ name: 'Jungle', type: 'Environment' });

  toggleUseInGeneration('Sid');

  const sidCard = getReferenceCardByName('Sid');
  const sidFolderSelect = within(sidCard).getByLabelText(/reference folder/i);
  expect(sidFolderSelect).toBeDefined();

  const request = getGenerationRequest();
  expect(request.selectedReferenceIds.length).toBe(1);
  expect(request.selectedReferences[0].name).toBe('Sid');
});

test('generation record can be created from current generation context', async () => {
  const { container } = renderEditor();

  createBlankReference({
    name: 'Sid',
    type: 'Character',
    purpose: 'Character appearance',
    description: 'Main character notes.',
  });
  setAiInstructions('Sid', 'Preserve silhouette and proportions.');
  toggleUseInGeneration('Sid');
  drawCompositionStroke(container, { x: 30, y: 30 }, { x: 90, y: 90 });

  const generation = await createGenerationFromCurrentContext({
    prompt: 'Panel with dramatic lighting and rain.',
    outputCount: 2,
  });

  await waitFor(() => {
    expect(getProjectGenerations()).toHaveLength(1);
  });

  const generations = getProjectGenerations();
  expect(generation.id).toMatch(/^generation-/);
  expect(generations[0].id).toBe(generation.id);
  expect(generations[0].prompt).toBe('Panel with dramatic lighting and rain.');
  expect(generations[0].outputCount).toBe(2);
  expect(generations[0].selectedReferenceIds).toEqual([expect.any(String)]);
  expect(generations[0].status).toBe('pending');
  expect(generations[0].outputs).toEqual([]);
});

test('generation workspace renders and prompt can be entered', () => {
  renderEditor();

  openGenerationWorkspace();

  expect(screen.getByRole('region', { name: /generation workspace/i })).toBeDefined();
  const promptInput = screen.getByLabelText(/^prompt$/i);
  fireEvent.change(promptInput, {
    target: { value: 'Sid stands inside the laboratory while examining the strange crystal.' },
  });

  expect(screen.getByDisplayValue(/sid stands inside the laboratory/i)).toBeDefined();
});

test('references workspace does not render composition canvas', () => {
  renderEditor();

  expect(screen.getByRole('tab', { name: /references/i })).toBeDefined();
  expect(screen.queryByLabelText(/canvas workspace/i)).toBeNull();
  expect(screen.queryByLabelText(/tool selection/i)).toBeNull();
  expect(screen.queryByLabelText(/brush controls/i)).toBeNull();
  expect(screen.getByLabelText(/reference library workspace/i)).toBeDefined();
});

test('composition workspace renders composition canvas', () => {
  renderEditor();

  fireEvent.click(screen.getByRole('tab', { name: /composition/i }));

  expect(screen.getByLabelText(/canvas workspace/i)).toBeDefined();
  expect(screen.getByLabelText(/tool selection/i)).toBeDefined();
  expect(screen.getByLabelText(/brush controls/i)).toBeDefined();
  expect(screen.getByLabelText(/^brush size$/i)).toBeDefined();
});

test('generation workspace still renders', () => {
  renderEditor();

  openGenerationWorkspace();

  expect(screen.getByRole('region', { name: /generation workspace/i })).toBeDefined();
});

test('switching workspaces does not lose composition state', async () => {
  const { container } = renderEditor();

  fireEvent.click(screen.getByRole('tab', { name: /composition/i }));
  drawCompositionStroke(container, { x: 25, y: 25 }, { x: 90, y: 90 });

  await waitFor(() => {
    const request = getGenerationRequest();
    expect(request.composition.persistedState.strokes.length).toBeGreaterThan(0);
  });

  fireEvent.click(screen.getByRole('tab', { name: /references/i }));
  expect(screen.queryByLabelText(/canvas workspace/i)).toBeNull();

  fireEvent.click(screen.getByRole('tab', { name: /generation/i }));
  await waitFor(() => {
    const request = getGenerationRequest();
    expect(request.composition.persistedState.strokes.length).toBeGreaterThan(0);
  });

  fireEvent.click(screen.getByRole('tab', { name: /composition/i }));
  expect(screen.getByLabelText(/canvas workspace/i)).toBeDefined();
  expect(container.querySelector('.drawing-canvas')).toBeDefined();
});

test('generation workspace shows selected references and output count can be changed', () => {
  renderEditor();

  createBlankReference({
    name: 'Sid',
    type: 'Character',
    purpose: 'Character appearance',
  });
  createBlankReference({
    name: 'Laboratory',
    type: 'Environment',
    purpose: 'Scene setting',
  });
  toggleUseInGeneration('Sid');
  toggleUseInGeneration('Laboratory');

  openGenerationWorkspace();

  expect(screen.getByText('Sid')).toBeDefined();
  expect(screen.getByText('Laboratory')).toBeDefined();
  expect(screen.getByText(/type: character/i)).toBeDefined();
  expect(screen.getByText(/purpose: scene setting/i)).toBeDefined();

  const outputCount = screen.getByLabelText(/outputs/i);
  fireEvent.change(outputCount, { target: { value: '4' } });
  expect(outputCount.value).toBe('4');
});

test('generate button executes through API and stores failed status when provider is not configured', async () => {
  const { container } = renderEditor();

  const fetchSpy = mockExecuteResponse({
    success: false,
    code: 'PROVIDER_NOT_CONFIGURED',
    provider: null,
    model: null,
    outputs: [],
    error: 'No AI provider is configured.',
  });

  createBlankReference({
    name: 'Sid',
    type: 'Character',
    purpose: 'Character appearance',
  });
  createBlankReference({
    name: 'Laboratory',
    type: 'Environment',
    purpose: 'Scene setting',
  });
  toggleUseInGeneration('Sid');
  toggleUseInGeneration('Laboratory');
  drawCompositionStroke(container, { x: 35, y: 35 }, { x: 95, y: 95 });

  openGenerationWorkspace();

  fireEvent.change(screen.getByLabelText(/^prompt$/i), {
    target: { value: 'Sid stands inside the laboratory while examining the strange crystal.' },
  });
  fireEvent.change(screen.getByLabelText(/outputs/i), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));

  await waitFor(() => {
    expect(getProjectGenerations()).toHaveLength(1);
  });

  await waitFor(() => {
    expect(getProjectGenerations()[0].status).toBe('failed');
  });

  const generations = getProjectGenerations();
  expect(generations).toHaveLength(1);
  expect(generations[0].prompt).toBe(
    'Sid stands inside the laboratory while examining the strange crystal.'
  );
  expect(generations[0].outputCount).toBe(4);
  expect(generations[0].selectedReferenceIds).toHaveLength(2);
  expect(generations[0].compositionSnapshot.persistedState.strokes.length).toBeGreaterThan(0);
  expect(generations[0].status).toBe('failed');
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  expect(fetchSpy.mock.calls[0][0]).toMatch(/\/api\/generations\/generation-/);

  expect(screen.getByText(/4 outputs requested - failed/i)).toBeDefined();
});

test('generation created from Project A persists and remains isolated from Project B', async () => {
  const { container } = render(<App />);

  mockExecuteResponse({
    success: false,
    code: 'PROVIDER_NOT_CONFIGURED',
    provider: null,
    model: null,
    outputs: [],
    error: 'No AI provider is configured.',
  });

  createProjectFromDashboard('Project A');
  createBlankReference({ name: 'Sid', type: 'Character' });
  toggleUseInGeneration('Sid');
  drawCompositionStroke(container, { x: 20, y: 20 }, { x: 80, y: 80 });
  openGenerationWorkspace();
  fireEvent.change(screen.getByLabelText(/^prompt$/i), {
    target: { value: 'Project A generation prompt.' },
  });
  fireEvent.change(screen.getByLabelText(/outputs/i), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));

  await waitFor(async () => {
    const storedState = await loadProjectManagerState();
    const projectA = storedState?.projects.find((project) => project.name === 'Project A');
    expect(projectA?.generations).toHaveLength(1);
    expect(projectA?.generations[0].prompt).toBe('Project A generation prompt.');
    expect(projectA?.generations[0].status).toBe('failed');
  });

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  createProjectFromDashboard('Project B');
  openGenerationWorkspace();

  expect(screen.getByText(/no generations yet/i)).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  openProjectFromDashboard('Project A');
  openGenerationWorkspace();

  expect(screen.getByText('Project A generation prompt.')).toBeDefined();
});

test('generation reference snapshots contain serializable metadata only', async () => {
  renderEditor();

  createBlankReference({
    name: 'Sid',
    type: 'Character',
    purpose: 'Character appearance',
    description: 'Reference description.',
  });
  setAiInstructions('Sid', 'Keep face shape and hairstyle consistent.');
  toggleUseInGeneration('Sid');

  await createGenerationFromCurrentContext({ prompt: 'Close-up portrait.', outputCount: 1 });

  await waitFor(() => {
    expect(getProjectGenerations()).toHaveLength(1);
  });

  const generations = getProjectGenerations();
  const snapshot = generations[0].referenceSnapshots[0];

  expect(snapshot.name).toBe('Sid');
  expect(snapshot.type).toBe('Character');
  expect(snapshot.purpose).toBe('Character appearance');
  expect(snapshot.description).toBe('Reference description.');
  expect(snapshot.aiInstructions).toBe('Keep face shape and hairstyle consistent.');
  expect(typeof snapshot.originalImageDataUrl).toBe('string');
  expect(snapshot).not.toHaveProperty('image');
  expect(snapshot).not.toHaveProperty('originalImage');
});

test('generation composition snapshot is serializable', async () => {
  const { container } = renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  toggleUseInGeneration('Sid');
  drawCompositionStroke(container, { x: 40, y: 40 }, { x: 100, y: 100 });

  await createGenerationFromCurrentContext({ prompt: 'Wide shot.' });

  await waitFor(() => {
    expect(getProjectGenerations()).toHaveLength(1);
  });

  const generations = getProjectGenerations();
  const serialized = JSON.stringify(generations[0].compositionSnapshot);
  expect(typeof serialized).toBe('string');
  expect(generations[0].compositionSnapshot.persistedState.strokes.length).toBeGreaterThan(0);
});

test('generation records persist across reload and remain project scoped', async () => {
  const { container, unmount } = render(<App />);

  createProjectFromDashboard('Project A');
  createBlankReference({ name: 'Sid', type: 'Character' });
  toggleUseInGeneration('Sid');
  drawCompositionStroke(container, { x: 20, y: 20 }, { x: 80, y: 80 });
  await createGenerationFromCurrentContext({ prompt: 'Project A prompt.' });
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  createProjectFromDashboard('Project B');
  createBlankReference({ name: 'Robot', type: 'Character' });
  toggleUseInGeneration('Robot');
  await createGenerationFromCurrentContext({ prompt: 'Project B prompt.' });

  await waitFor(async () => {
    const storedState = await loadProjectManagerState();
    const projectA = storedState?.projects.find((project) => project.name === 'Project A');
    const projectB = storedState?.projects.find((project) => project.name === 'Project B');

    expect(projectA?.generations).toHaveLength(1);
    expect(projectA?.generations[0].prompt).toBe('Project A prompt.');
    expect(projectA?.generations[0].referenceSnapshots[0]).not.toHaveProperty('image');

    expect(projectB?.generations).toHaveLength(1);
    expect(projectB?.generations[0].prompt).toBe('Project B prompt.');
  });

  unmount();
  render(<App />);

  await waitFor(() => {
    expect(screen.getByText('Project B')).toBeDefined();
  });

  await waitFor(() => {
    expect(getProjectGenerations()).toHaveLength(1);
    expect(getProjectGenerations()[0].prompt).toBe('Project B prompt.');
  });

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  openProjectFromDashboard('Project A');

  await waitFor(() => {
    expect(getProjectGenerations()).toHaveLength(1);
    expect(getProjectGenerations()[0].prompt).toBe('Project A prompt.');
    expect(getProjectGenerations()[0].prompt).not.toBe('Project B prompt.');
  });
});

test('projects without generations hydrate with an empty generations array', async () => {
  await __setRawProjectManagerStateForTesting({
    version: 1,
    currentProjectId: 'project-legacy',
    projects: [
      {
        id: 'project-legacy',
        name: 'Legacy Project',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        folders: [
          { id: 'folder-characters', name: 'Characters', parentId: null },
          { id: 'folder-unfiled', name: 'Unfiled', parentId: null },
        ],
        references: [],
        selectedFolderId: 'folder-characters',
        selectedReferenceId: null,
        selectedReferenceIds: [],
        composition: {
          width: 1920,
          height: 1080,
          persistedState: {
            strokes: [],
            history: { undoStack: [], redoStack: [] },
          },
        },
        canvasFormat: '16:9',
        scenes: [],
      },
    ],
  });

  render(<App />);

  await waitFor(() => {
    expect(screen.getByText('Legacy Project')).toBeDefined();
    expect(getProjectGenerations()).toEqual([]);
  });
});

test('reference data is not permanently modified by generation selection changes', () => {
  renderEditor();

  createBlankReference({
    name: 'Sid',
    type: 'Character',
    purpose: 'Character appearance',
    description: 'Defines Sid appearance.',
  });

  toggleUseInGeneration('Sid');
  toggleUseInGeneration('Sid');

  expect(screen.getByDisplayValue('Sid')).toBeDefined();
  expect(screen.getByDisplayValue('Character')).toBeDefined();
  expect(screen.getByDisplayValue('Character appearance')).toBeDefined();
  expect(screen.getByDisplayValue('Defines Sid appearance.')).toBeDefined();

  const request = getGenerationRequest();
  expect(request.selectedReferenceIds.length).toBe(0);
});

test('switching folders redraws reference images immediately without zoom', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', folderName: 'folder-characters', type: 'Character' });
  createBlankReference({ name: 'Jungle', folderName: 'folder-environments', type: 'Environment' });

  fireEvent.click(screen.getByRole('button', { name: /folder: characters/i }));

  drawImageCallCount = 0;
  fireEvent.click(screen.getByRole('button', { name: /folder: environments/i }));
  expect(drawImageCallCount).toBeGreaterThan(0);

  drawImageCallCount = 0;
  fireEvent.click(screen.getByRole('button', { name: /folder: characters/i }));
  expect(drawImageCallCount).toBeGreaterThan(0);
});

test('switching from composition back to references redraws reference images without folder changes', async () => {
  renderEditor();

  createBlankReference({ name: 'Sid', folderName: 'folder-characters', type: 'Character' });

  await waitFor(() => {
    expect(drawImageCallCount).toBeGreaterThan(0);
  });

  drawImageCallCount = 0;
  openCompositionWorkspace();
  fireEvent.click(screen.getByRole('tab', { name: /references/i }));

  await waitFor(() => {
    expect(drawImageCallCount).toBeGreaterThan(0);
  });
});

test('editing description does not redraw reference image surface', async () => {
  renderEditor();

  createBlankReference({ name: 'Sid', folderName: 'folder-characters', type: 'Character' });

  await waitFor(() => {
    expect(drawImageCallCount).toBeGreaterThan(0);
  });

  drawImageCallCount = 0;
  fireEvent.change(getDescriptionTextarea('Sid'), {
    target: { value: 'Updated description text.' },
  });

  expect(drawImageCallCount).toBe(0);
});

test('editing ai instructions does not redraw reference image surface', async () => {
  renderEditor();

  createBlankReference({ name: 'Sid', folderName: 'folder-characters', type: 'Character' });

  await waitFor(() => {
    expect(drawImageCallCount).toBeGreaterThan(0);
  });

  drawImageCallCount = 0;
  setAiInstructions('Sid', 'Keep the expression and costume consistent.');

  expect(drawImageCallCount).toBe(0);
});

test('zoomed reference pan continues after pointer leaves image bounds', () => {
  renderEditor();

  createBlankReference({ name: 'Sid', folderName: 'folder-characters', type: 'Character' });

  fireEvent.click(screen.getByRole('button', { name: /zoom in reference 1/i }));
  fireEvent.click(screen.getByRole('button', { name: /zoom in reference 1/i }));

  const viewport = getReferenceImageViewport('Sid');
  expect(viewport).toBeDefined();

  fireEvent.pointerDown(viewport, {
    pointerId: 7,
    pointerType: 'mouse',
    clientX: 50,
    clientY: 50,
    button: 0,
    buttons: 1,
  });

  fireEvent.pointerMove(viewport, {
    pointerId: 7,
    pointerType: 'mouse',
    clientX: 80,
    clientY: 90,
    button: 0,
    buttons: 1,
  });

  const firstTransform = parseReferenceTransform(getReferenceTransform('Sid')?.style.transform);
  expect(firstTransform.x).toBe(30);
  expect(firstTransform.y).toBe(40);

  fireEvent.pointerLeave(viewport, {
    pointerId: 7,
    pointerType: 'mouse',
    clientX: 95,
    clientY: 110,
    button: 0,
    buttons: 1,
  });

  fireEvent.pointerMove(viewport, {
    pointerId: 7,
    pointerType: 'mouse',
    clientX: 130,
    clientY: 150,
    button: 0,
    buttons: 1,
  });

  const continuedTransform = parseReferenceTransform(getReferenceTransform('Sid')?.style.transform);
  expect(continuedTransform.x).toBe(80);
  expect(continuedTransform.y).toBe(100);

  fireEvent.pointerUp(viewport, {
    pointerId: 7,
    pointerType: 'mouse',
    clientX: 130,
    clientY: 150,
    button: 0,
    buttons: 0,
  });
});

test('composition canvas keeps fixed logical dimensions independent of layout', () => {
  const { container } = renderEditor();
  openCompositionWorkspace();

  const drawingCanvas = container.querySelector('.drawing-canvas');
  expect(drawingCanvas.getAttribute('width')).toBe('1920');
  expect(drawingCanvas.getAttribute('height')).toBe('1080');
});

test('collapsing composition preserves generation selection and canvas dimensions', () => {
  const { container } = renderEditor();

  createBlankReference({ name: 'Sid', type: 'Character' });
  toggleUseInGeneration('Sid');
  openCompositionWorkspace();

  fireEvent.click(screen.getByRole('button', { name: /collapse composition/i }));
  expect(screen.getAllByRole('button', { name: /show composition canvas/i }).length).toBeGreaterThan(0);
  expect(getGenerationRequest().selectedReferenceIds).toHaveLength(1);

  fireEvent.click(screen.getAllByRole('button', { name: /show composition canvas/i })[0]);

  const drawingCanvas = container.querySelector('.drawing-canvas');
  expect(drawingCanvas.getAttribute('width')).toBe('1920');
  expect(drawingCanvas.getAttribute('height')).toBe('1080');
  expect(getGenerationRequest().selectedReferenceIds).toHaveLength(1);
});

test('project name appears in the editor', () => {
  render(<App />);

  createProjectFromDashboard('My Manga');

  expect(screen.getByText('My Manga')).toBeDefined();
});

test('back to projects returns to dashboard', () => {
  renderEditor('My Manga');

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  expect(screen.getByText(/recent projects/i)).toBeDefined();
  expect(screen.queryByText(/reference library/i)).toBeNull();
});

test('refresh restores an active project and its state', async () => {
  const { container, unmount } = render(<App />);

  createProjectFromDashboard('My Manga');
  createBlankReference({
    name: 'Sid',
    folderName: 'folder-characters',
    type: 'Character',
    purpose: 'Hero reference',
    description: 'Main character sheet.',
  });
  fireEvent.click(screen.getByRole('button', { name: /edit annotations/i }));
  const annotationCanvas = container.querySelector('.reference-annotation-surface');
  fireEvent.pointerDown(annotationCanvas, { pointerId: 1, clientX: 20, clientY: 20, button: 0 });
  fireEvent.pointerMove(annotationCanvas, { pointerId: 1, clientX: 60, clientY: 60, button: 0 });
  fireEvent.pointerUp(annotationCanvas, { pointerId: 1, clientX: 60, clientY: 60, button: 0 });
  fireEvent.change(screen.getByLabelText(/^instruction$/i), {
    target: { value: 'Emphasize the eyes.' },
  });
  setAiInstructions('Sid', 'Keep Sid silhouette and costume details consistent.');
  toggleUseInGeneration('Sid');
  drawCompositionStroke(container, { x: 32, y: 32 }, { x: 96, y: 96 });

  await waitFor(async () => {
    const storedState = await loadProjectManagerState();
    expect(storedState?.projects).toHaveLength(1);
    expect(storedState?.currentProjectId).toBe(storedState?.projects[0].id);
    expect(storedState?.projects[0].references).toHaveLength(1);
    expect(storedState?.projects[0].selectedReferenceIds).toHaveLength(1);
    expect(storedState?.projects[0].composition.persistedState.strokes).toHaveLength(1);
  });

  unmount();
  render(<App />);

  await waitFor(() => {
    expect(screen.getByText('My Manga')).toBeDefined();
    expect(screen.queryByText(/recent projects/i)).toBeNull();
    expect(screen.getByText(/reference library/i)).toBeDefined();
    expect(screen.getByDisplayValue('Sid')).toBeDefined();
    expect(screen.getByDisplayValue('Hero reference')).toBeDefined();
    expect(screen.getByDisplayValue('Main character sheet.')).toBeDefined();
    expect(screen.getByDisplayValue('Emphasize the eyes.')).toBeDefined();
    expect(screen.getByDisplayValue('Keep Sid silhouette and costume details consistent.')).toBeDefined();

    const requestAfterReload = getGenerationRequest();
    expect(requestAfterReload.selectedReferenceIds).toHaveLength(1);
    expect(requestAfterReload.selectedReferences[0].name).toBe('Sid');
    expect(requestAfterReload.selectedReferences[0].annotations).toHaveLength(1);
    expect(requestAfterReload.composition.persistedState.strokes).toHaveLength(1);
  });
});

test('returning to the dashboard preserves the project state', async () => {
  const { container } = render(<App />);

  createProjectFromDashboard('My Manga');
  createBlankReference({
    name: 'Sid',
    folderName: 'folder-characters',
    type: 'Character',
    purpose: 'Hero reference',
    description: 'Main character sheet.',
  });
  fireEvent.click(screen.getByRole('button', { name: /edit annotations/i }));
  const annotationCanvas = container.querySelector('.reference-annotation-surface');
  fireEvent.pointerDown(annotationCanvas, { pointerId: 1, clientX: 20, clientY: 20, button: 0 });
  fireEvent.pointerMove(annotationCanvas, { pointerId: 1, clientX: 60, clientY: 60, button: 0 });
  fireEvent.pointerUp(annotationCanvas, { pointerId: 1, clientX: 60, clientY: 60, button: 0 });
  fireEvent.change(screen.getByLabelText(/^instruction$/i), {
    target: { value: 'Emphasize the eyes.' },
  });
  toggleUseInGeneration('Sid');
  drawCompositionStroke(container, { x: 32, y: 32 }, { x: 96, y: 96 });

  await waitFor(() => {
    const requestBeforeLeaving = getGenerationRequest();
    expect(requestBeforeLeaving.selectedReferenceIds).toHaveLength(1);
    expect(requestBeforeLeaving.composition.persistedState.strokes).toHaveLength(1);
  });

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  expect(screen.getByText(/recent projects/i)).toBeDefined();
  expect(screen.queryByText(/reference library/i)).toBeNull();

  openProjectFromDashboard('My Manga');

  await waitFor(() => {
    expect(screen.getByDisplayValue('Sid')).toBeDefined();
    expect(screen.getByDisplayValue('Hero reference')).toBeDefined();
    expect(screen.getByDisplayValue('Main character sheet.')).toBeDefined();
    expect(screen.getByDisplayValue('Emphasize the eyes.')).toBeDefined();

    const requestAfterReopen = getGenerationRequest();
    expect(requestAfterReopen.selectedReferenceIds).toHaveLength(1);
    expect(requestAfterReopen.selectedReferences[0].name).toBe('Sid');
    expect(requestAfterReopen.selectedReferences[0].annotations).toHaveLength(1);
    expect(requestAfterReopen.composition.persistedState.strokes).toHaveLength(1);
  });
});

test('multiple projects can exist independently', () => {
  render(<App />);

  createProjectFromDashboard('Project A');
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  createProjectFromDashboard('Project B');
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  expect(screen.getByText('Project A')).toBeDefined();
  expect(screen.getByText('Project B')).toBeDefined();
});

test('project cards keep stable unique ids across reopen', () => {
  render(<App />);

  createProjectFromDashboard('Project A');
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  createProjectFromDashboard('Project B');
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  const projectACard = getProjectCard('Project A');
  const projectBCard = getProjectCard('Project B');
  const projectAId = projectACard.getAttribute('data-project-id');
  const projectBId = projectBCard.getAttribute('data-project-id');

  expect(projectAId).toMatch(/^project-/);
  expect(projectBId).toMatch(/^project-/);
  expect(projectAId).not.toBe(projectBId);

  fireEvent.click(within(projectACard).getByRole('button', { name: /open/i }));
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  expect(getProjectCard('Project A').getAttribute('data-project-id')).toBe(projectAId);
});

test('opening project a restores project a references', () => {
  render(<App />);

  createProjectFromDashboard('Project A');
  createBlankReference({ name: 'Sid', type: 'Character' });
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  createProjectFromDashboard('Project B');
  createBlankReference({ name: 'Robot', type: 'Character' });
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  fireEvent.click(within(screen.getByText('Project A').closest('.project-card')).getByRole('button', { name: /open/i }));
  expect(screen.getByDisplayValue('Sid')).toBeDefined();
  expect(screen.queryByDisplayValue('Robot')).toBeNull();
});

test('opening project b restores project b references', () => {
  render(<App />);

  createProjectFromDashboard('Project A');
  createBlankReference({ name: 'Sid', type: 'Character' });
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  createProjectFromDashboard('Project B');
  createBlankReference({ name: 'Robot', type: 'Character' });
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  fireEvent.click(within(screen.getByText('Project B').closest('.project-card')).getByRole('button', { name: /open/i }));
  expect(screen.getByDisplayValue('Robot')).toBeDefined();
  expect(screen.queryByDisplayValue('Sid')).toBeNull();
});

test('ai instructions stay with their own project when switching projects', () => {
  render(<App />);

  createProjectFromDashboard('Project A');
  createBlankReference({ name: 'Sid', type: 'Character' });
  setAiInstructions('Sid', 'Project A instruction for Sid.');
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  createProjectFromDashboard('Project B');
  createBlankReference({ name: 'Robot', type: 'Character' });
  setAiInstructions('Robot', 'Project B instruction for Robot.');
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  openProjectFromDashboard('Project A');
  expect(screen.getByDisplayValue('Project A instruction for Sid.')).toBeDefined();
  expect(screen.queryByDisplayValue('Project B instruction for Robot.')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  openProjectFromDashboard('Project B');
  expect(screen.getByDisplayValue('Project B instruction for Robot.')).toBeDefined();
  expect(screen.queryByDisplayValue('Project A instruction for Sid.')).toBeNull();
});

test('project composition remains independent', () => {
  render(<App />);

  createProjectFromDashboard('Project A');
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  createProjectFromDashboard('Project B');

  const request = getGenerationRequest();
  expect(request.composition.width).toBe(1920);
  expect(request.composition.height).toBe(1080);
});

test('project folders remain independent', () => {
  render(<App />);

  createProjectFromDashboard('Project A');
  fireEvent.change(screen.getByLabelText(/new folder name/i), { target: { value: 'Shots' } });
  fireEvent.click(screen.getByRole('button', { name: /\+ new folder/i }));
  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  createProjectFromDashboard('Project B');
  expect(screen.queryByRole('button', { name: /folder: shots/i })).toBeNull();
});

test('multiple projects persist independently across reloads', async () => {
  const { container, unmount } = render(<App />);

  createProjectFromDashboard('Project A');
  fireEvent.change(screen.getByLabelText(/new folder name/i), { target: { value: 'Shots A' } });
  fireEvent.click(screen.getByRole('button', { name: /\+ new folder/i }));
  createBlankReference({ name: 'Reference A', type: 'Character' });
  setAiInstructions('Reference A', 'Project A instructions.');
  drawCompositionStroke(container, { x: 24, y: 24 }, { x: 72, y: 72 });

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  createProjectFromDashboard('Project B');
  fireEvent.change(screen.getByLabelText(/new folder name/i), { target: { value: 'Shots B' } });
  fireEvent.click(screen.getByRole('button', { name: /\+ new folder/i }));
  createBlankReference({ name: 'Reference B', type: 'Character' });
  setAiInstructions('Reference B', 'Project B instructions.');
  drawCompositionStroke(container, { x: 120, y: 120 }, { x: 180, y: 180 });

  await waitFor(async () => {
    const storedState = await loadProjectManagerState();
    expect(storedState?.projects).toHaveLength(2);
    const projectA = storedState?.projects.find((project) => project.name === 'Project A');
    const projectB = storedState?.projects.find((project) => project.name === 'Project B');

    expect(projectA?.folders.some((folder) => folder.name === 'Shots A')).toBe(true);
    expect(projectA?.references).toHaveLength(1);
    expect(projectA?.references[0].aiInstructions).toBe('Project A instructions.');
    expect(projectA?.composition.persistedState.strokes).toHaveLength(1);

    expect(projectB?.folders.some((folder) => folder.name === 'Shots B')).toBe(true);
    expect(projectB?.references).toHaveLength(1);
    expect(projectB?.references[0].aiInstructions).toBe('Project B instructions.');
    expect(projectB?.composition.persistedState.strokes).toHaveLength(1);
  });

  unmount();
  render(<App />);

  await waitFor(() => {
    expect(screen.getByText('Project B')).toBeDefined();
    expect(screen.getByDisplayValue('Reference B')).toBeDefined();
    expect(screen.getByDisplayValue('Project B instructions.')).toBeDefined();
    expect(screen.getByRole('button', { name: /folder: shots b/i })).toBeDefined();
  });

  expect(screen.queryByDisplayValue('Reference A')).toBeNull();
  expect(getGenerationRequest().composition.persistedState.strokes).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));

  await waitFor(() => {
    expect(screen.getByText('Project A')).toBeDefined();
    expect(screen.getByText('Project B')).toBeDefined();
  });

  openProjectFromDashboard('Project A');
  await waitFor(() => {
    expect(screen.getByDisplayValue('Reference A')).toBeDefined();
    expect(screen.getByDisplayValue('Project A instructions.')).toBeDefined();
    expect(screen.getByRole('button', { name: /folder: shots a/i })).toBeDefined();
    expect(screen.queryByDisplayValue('Reference B')).toBeNull();
    expect(screen.queryByDisplayValue('Project B instructions.')).toBeNull();
    expect(getGenerationRequest().composition.persistedState.strokes).toHaveLength(1);
  });

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  openProjectFromDashboard('Project B');
  await waitFor(() => {
    expect(screen.getByDisplayValue('Reference B')).toBeDefined();
    expect(screen.getByDisplayValue('Project B instructions.')).toBeDefined();
    expect(screen.getByRole('button', { name: /folder: shots b/i })).toBeDefined();
    expect(screen.queryByDisplayValue('Reference A')).toBeNull();
    expect(screen.queryByDisplayValue('Project A instructions.')).toBeNull();
    expect(getGenerationRequest().composition.persistedState.strokes).toHaveLength(1);
  });
});

test('corrupt stored data is handled safely', async () => {
  await __setRawProjectManagerStateForTesting({
    version: 1,
    currentProjectId: 'project-missing',
    projects: [
      {
        id: '',
        name: 42,
      },
    ],
  });

  render(<App />);

  await waitFor(() => {
    expect(screen.getByText(/recent projects/i)).toBeDefined();
    expect(screen.queryByText(/reference library/i)).toBeNull();
  });

  const rawStateAfterRender = await __getRawProjectManagerStateForTesting();
  expect(rawStateAfterRender).toEqual({
    version: 1,
    currentProjectId: 'project-missing',
    projects: [
      {
        id: '',
        name: 42,
      },
    ],
  });
});

test('composition drawings persist per project', async () => {
  const { container } = render(<App />);

  createProjectFromDashboard('Project A');
  drawCompositionStroke(container, { x: 24, y: 24 }, { x: 80, y: 80 });
  await waitFor(() => {
    expect(getGenerationRequest().composition.persistedState.strokes).toHaveLength(1);
  });

  const projectARequestBeforeLeaving = getGenerationRequest();

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  createProjectFromDashboard('Project B');
  drawCompositionStroke(container, { x: 120, y: 120 }, { x: 180, y: 180 });

  await waitFor(() => {
    expect(getGenerationRequest().composition.persistedState.strokes).toHaveLength(1);
  });

  const projectBRequestBeforeLeaving = getGenerationRequest();

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  openProjectFromDashboard('Project A');

  await waitFor(() => {
    const projectARequestAfterReopen = getGenerationRequest();
    expect(projectARequestAfterReopen.composition.persistedState.strokes).toHaveLength(1);
    expect(projectARequestAfterReopen.composition.persistedState.strokes[0].points).toEqual(
      projectARequestBeforeLeaving.composition.persistedState.strokes[0].points
    );
    expect(projectARequestAfterReopen.composition.persistedState.strokes[0].color).toBe('#000000');
  });

  fireEvent.click(screen.getByRole('button', { name: /projects/i }));
  openProjectFromDashboard('Project B');

  await waitFor(() => {
    const projectBRequestAfterReopen = getGenerationRequest();
    expect(projectBRequestAfterReopen.composition.persistedState.strokes).toHaveLength(1);
    expect(projectBRequestAfterReopen.composition.persistedState.strokes[0].points).toEqual(
      projectBRequestBeforeLeaving.composition.persistedState.strokes[0].points
    );
  });
});

test('existing reference functionality continues to work inside a project', () => {
  const { container } = renderEditor();

  createUploadedReference(container, {
    name: 'Sid',
    folderName: 'folder-characters',
    type: 'Character',
    purpose: 'Character appearance',
    description: 'Defines facial features and clothing.',
  });

  fireEvent.click(screen.getByRole('button', { name: /edit annotations/i }));
  const annotationCanvas = container.querySelector('.reference-annotation-surface');

  fireEvent.pointerDown(annotationCanvas, { pointerId: 1, clientX: 20, clientY: 20, button: 0 });
  fireEvent.pointerMove(annotationCanvas, { pointerId: 1, clientX: 60, clientY: 60, button: 0 });
  fireEvent.pointerUp(annotationCanvas, { pointerId: 1, clientX: 60, clientY: 60, button: 0 });

  expect(screen.getByLabelText(/^instruction$/i)).toBeDefined();
});

const sampleResult = {
  success: true,
  provider: 'openai',
  outputs: [{ id: 'output-one', status: 'completed', imageDataUrl: 'data:image/png;base64,YWJj' }],
};

function generate(prompt = 'Crystal cave') {
  fireEvent.change(screen.getByLabelText(/^prompt$/i), { target: { value: prompt } });
  fireEvent.click(screen.getByRole('button', { name: /^generate$/i }));
}

test('displays saved results after reload, downloads originals and reuses an image as a reference', async () => {
  const { unmount } = renderEditor();
  mockExecuteResponse(sampleResult);
  openGenerationWorkspace();
  generate();
  const link = await screen.findByRole('link', { name: 'Download' });
  expect(link.getAttribute('href')).toBe(sampleResult.outputs[0].imageDataUrl);
  expect(link.getAttribute('download')).toMatch(/-1\.png$/);
  await waitFor(async () => {
    expect((await loadProjectManagerState()).projects[0].generations[0].status).toBe('completed');
  });
  unmount();
  render(<App />);
  await screen.findByText('Test Project');
  openGenerationWorkspace();
  expect(screen.getByRole('img').getAttribute('src')).toBe(sampleResult.outputs[0].imageDataUrl);
  fireEvent.click(screen.getByRole('button', { name: 'Use as reference' }));
  expect(screen.getByRole('checkbox', { name: /use generation 1 · image 1 in generation/i }).checked).toBe(true);
  const next = await createGenerationFromCurrentContext({ prompt: "Next panel" });
  expect(next.referenceSnapshots[0].originalImageDataUrl).toBe(sampleResult.outputs[0].imageDataUrl);
});

test('regeneration replays original inputs with a new id and keeps both results', async () => {
  const { container } = renderEditor();
  const fetchMock = mockExecuteResponse(sampleResult);
  createBlankReference({ name: 'Sid' });
  toggleUseInGeneration('Sid');
  drawCompositionStroke(container, { x: 5, y: 8 }, { x: 50, y: 80 });
  openGenerationWorkspace();
  generate();
  await screen.findByRole('button', { name: 'Regenerate' });
  fireEvent.click(screen.getByRole('tab', { name: 'References' }));
  toggleUseInGeneration('Sid');
  drawCompositionStroke(container, { x: 15, y: 18 }, { x: 30, y: 60 });
  openGenerationWorkspace();
  fireEvent.change(screen.getByLabelText(/^prompt$/i), { target: { value: 'New prompt' } });
  fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }));
  await waitFor(() => expect(screen.getAllByRole('link', { name: 'Download' })).toHaveLength(2));
  const [first, second] = fetchMock.mock.calls.map(([, options]) => JSON.parse(options.body).generation);
  expect(first.id).not.toBe(second.id);
  expect(second).toEqual({ ...first, id: second.id });
  expect(screen.getByDisplayValue('New prompt')).toBeDefined();
});

test('responses belong to their originating projects even when they finish out of order', async () => {
  renderEditor('First project');
  let resolveFirst;
  const fetchMock = mockExecuteResponse({ success: false, code: 'PROVIDER_RATE_LIMITED' });
  fetchMock.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }));
  openGenerationWorkspace();
  generate();
  expect(screen.getByRole('button', { name: 'Generating…' }).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
  createProjectFromDashboard('Second project');
  openGenerationWorkspace();
  generate('Second prompt');
  await screen.findByText(/rate or quota limit/i);
  await act(async () => resolveFirst({ ok: true, json: async () => sampleResult }));
  expect(getProjectGenerations().map((entry) => entry.status)).toEqual(['failed']);
  fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
  openProjectFromDashboard('First project');
  openGenerationWorkspace();
  expect(screen.getByRole('link', { name: 'Download' })).toBeDefined();
  await waitFor(async () => {
    const { projects } = await loadProjectManagerState();
    expect(projects.map((project) => project.generations[0].status)).toEqual(['completed', 'failed']);
    expect(projects[1].generations[0].errorCode).toBe('PROVIDER_RATE_LIMITED');
  });
});

test('interrupted jobs are recoverable after reload without another automatic call', async () => {
  const { unmount } = renderEditor();
  const fetchMock = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal('fetch', fetchMock);
  openGenerationWorkspace();
  generate();
  await waitFor(async () => {
    expect((await __getRawProjectManagerStateForTesting()).projects[0].generations[0].status).toBe('generating');
  });
  unmount();
  render(<App />);
  await screen.findByText('Test Project');
  openGenerationWorkspace();
  expect(screen.getByText(/request was interrupted/i)).toBeDefined();
  expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/execute'))).toHaveLength(1);
  mockExecuteResponse(sampleResult);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByRole('link', { name: 'Download' });
  expect(getProjectGenerations().map((entry) => entry.status)).toEqual(['failed', 'completed']);
});

test('empty or invalid success responses are actionable failures', async () => {
  renderEditor();
  mockExecuteResponse({ success: true, outputs: [{ imageDataUrl: 'https://example.invalid/foo' }] });
  openGenerationWorkspace();
  generate();
  await screen.findByText(/no usable image/i);
  expect(screen.queryByRole('link', { name: 'Download' })).toBeNull();
});

test('OpenAI is primary and history replays the chosen provider after switching and reloading', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true, json: async () => ({ providers: ['openai', 'gemini'] }),
  }));
  const { unmount } = renderEditor();
  openGenerationWorkspace();
  const select = screen.getByLabelText('Image provider');
  expect(select.value).toBe('openai');
  const fetchMock = mockExecuteResponse({ ...sampleResult, provider: 'gemini', model: 'gemini-3.1-flash-image' });
  fireEvent.change(select, { target: { value: 'gemini' } });
  generate();
  await screen.findByRole('link', { name: 'Download' });
  expect(JSON.parse(fetchMock.mock.calls[0][1].body).generation.provider).toBe('gemini');
  await waitFor(async () => {
    const { projects } = await loadProjectManagerState();
    expect(projects[0].generations[0]).toMatchObject({ provider: 'gemini', model: 'gemini-3.1-flash-image' });
  });
  unmount();
  render(<App />);
  await screen.findByText('Test Project');
  openGenerationWorkspace();
  expect(screen.getByLabelText('Image provider').value).toBe('openai');
  fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }));
  await waitFor(() => expect(getProjectGenerations()[1].status).toBe('completed'));
  expect(JSON.parse(fetchMock.mock.calls.at(-1)[1].body).generation.provider).toBe('gemini');
});

test('a Gemini-only server preselects Gemini and reports the missing OpenAI key when selected', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true, json: async () => ({ providers: ['gemini'] }),
  }));
  renderEditor();
  openGenerationWorkspace();
  const select = screen.getByLabelText('Image provider');
  await waitFor(() => expect(select.value).toBe('gemini'));
  fireEvent.change(select, { target: { value: 'openai' } });
  expect(screen.getByText(/Set OPENAI_API_KEY/)).toBeDefined();
});

test('old unlabelled generation records retain Gemini for retries', async () => {
  const { unmount } = renderEditor();
  await createGenerationFromCurrentContext({ prompt: 'Old drawing' });
  await waitFor(async () => expect((await loadProjectManagerState()).projects[0].generations).toHaveLength(1));
  unmount();
  const state = await __getRawProjectManagerStateForTesting();
  delete state.projects[0].generations[0].provider;
  await __setRawProjectManagerStateForTesting(state);
  expect((await loadProjectManagerState()).projects[0].generations[0].provider).toBe('gemini');
});
