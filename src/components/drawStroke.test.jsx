import { expect, test } from 'vitest';
import {
  clearDrawingWithHistory,
  createExportCanvas,
  downloadCanvasImage,
  drawCanvasAction,
  drawStroke,
  getImageContainRect,
  recordHistory,
  redoHistory,
  resetCanvasState,
  undoHistory,
} from './DrawingCanvas';

function createMockContext() {
  const strokeWidths = [];

  const ctx = {
    strokeStyle: '#000000',
    fillStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() {
      strokeWidths.push(ctx.lineWidth);
    },
    arc() {},
    fill() {
      strokeWidths.push(ctx.lineWidth);
    },
  };

  return { ctx, strokeWidths };
}

test('small brush and large brush produce thin and thick strokes', () => {
  const { ctx, strokeWidths } = createMockContext();

  drawStroke(
    ctx,
    {
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
      color: '#000000',
      brushSize: 2,
    },
    300,
    200,
    '#000000',
    4
  );

  drawStroke(
    ctx,
    {
      points: [
        { x: 0.3, y: 0.2 },
        { x: 0.5, y: 0.4 },
      ],
      color: '#000000',
      brushSize: 14,
    },
    300,
    200,
    '#000000',
    4
  );

  expect(strokeWidths).toEqual([2, 14]);
});

test('redrawing with changed brush size keeps prior strokes and smooth settings', () => {
  const { ctx, strokeWidths } = createMockContext();

  const existingStrokes = [
    {
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
      color: '#000000',
      brushSize: 2,
    },
    {
      points: [
        { x: 0.4, y: 0.4 },
        { x: 0.6, y: 0.6 },
      ],
      color: '#000000',
      brushSize: 14,
    },
  ];

  for (const stroke of existingStrokes) {
    drawStroke(ctx, stroke, 300, 200, '#000000', 8);
  }

  expect(strokeWidths).toEqual([2, 14]);
  expect(ctx.lineCap).toBe('round');
  expect(ctx.lineJoin).toBe('round');
});

test('eraser action uses destination-out compositing instead of deleting full stroke data', () => {
  const { ctx } = createMockContext();
  const drawAction = {
    type: 'draw',
    points: [
      { x: 0.05, y: 0.5 },
      { x: 0.95, y: 0.5 },
    ],
    color: '#000000',
    brushSize: 6,
  };
  const eraseAction = {
    type: 'erase',
    points: [
      { x: 0.45, y: 0.5 },
      { x: 0.55, y: 0.5 },
    ],
    brushSize: 10,
  };

  drawCanvasAction(ctx, drawAction, 300, 200, '#000000', 4);
  expect(ctx.globalCompositeOperation).toBe('source-over');

  drawCanvasAction(ctx, eraseAction, 300, 200, '#000000', 4);
  expect(ctx.globalCompositeOperation).toBe('destination-out');

  expect(drawAction.points).toHaveLength(2);
  expect(eraseAction.points).toHaveLength(2);
});

test('undo and redo restore drawing states in order', () => {
  const before = [];
  const afterFirst = [
    {
      type: 'draw',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.2, y: 0.2 },
      ],
      color: '#000000',
      brushSize: 4,
    },
  ];
  const afterSecond = [
    ...afterFirst,
    {
      type: 'draw',
      points: [
        { x: 0.3, y: 0.3 },
        { x: 0.4, y: 0.4 },
      ],
      color: '#000000',
      brushSize: 4,
    },
  ];

  let history = { undoStack: [], redoStack: [] };
  history = recordHistory(history, before, afterFirst);
  history = recordHistory(history, afterFirst, afterSecond);

  const firstUndo = undoHistory(history);
  expect(firstUndo.nextStrokes).toEqual(afterFirst);

  const secondUndo = undoHistory(firstUndo.history);
  expect(secondUndo.nextStrokes).toEqual(before);

  const firstRedo = redoHistory(secondUndo.history);
  expect(firstRedo.nextStrokes).toEqual(afterFirst);

  const secondRedo = redoHistory(firstRedo.history);
  expect(secondRedo.nextStrokes).toEqual(afterSecond);
});

test('undo and redo also work when eraser actions are present', () => {
  const before = [
    {
      type: 'draw',
      points: [
        { x: 0.05, y: 0.5 },
        { x: 0.95, y: 0.5 },
      ],
      color: '#000000',
      brushSize: 6,
    },
  ];
  const afterErase = [
    ...before,
    {
      type: 'erase',
      points: [
        { x: 0.45, y: 0.5 },
        { x: 0.55, y: 0.5 },
      ],
      brushSize: 10,
    },
  ];

  let history = { undoStack: [], redoStack: [] };
  history = recordHistory(history, before, afterErase);

  const undoResult = undoHistory(history);
  expect(undoResult.nextStrokes).toEqual(before);

  const redoResult = redoHistory(undoResult.history);
  expect(redoResult.nextStrokes).toEqual(afterErase);
});

test('new action after undo discards old redo history', () => {
  const before = [];
  const drawAction = [
    {
      type: 'draw',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.4 },
      ],
      color: '#000000',
      brushSize: 4,
    },
  ];
  const erasedAction = [];
  const replacementDraw = [
    {
      type: 'draw',
      points: [
        { x: 0.6, y: 0.1 },
        { x: 0.8, y: 0.2 },
      ],
      color: '#000000',
      brushSize: 6,
    },
  ];

  let history = { undoStack: [], redoStack: [] };
  history = recordHistory(history, before, drawAction);
  history = recordHistory(history, drawAction, erasedAction);

  const undoResult = undoHistory(history);
  expect(undoResult.nextStrokes).toEqual(drawAction);
  expect(undoResult.history.redoStack).toHaveLength(1);

  const historyAfterNewAction = recordHistory(undoResult.history, drawAction, replacementDraw);
  expect(historyAfterNewAction.redoStack).toHaveLength(0);

  const redoResult = redoHistory(historyAfterNewAction);
  expect(redoResult.nextStrokes).toBeNull();
});

test('clear drawing creates undoable action and clears redo history', () => {
  const before = [
    {
      type: 'draw',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.4, y: 0.4 },
      ],
      color: '#000000',
      brushSize: 5,
    },
  ];

  const history = {
    undoStack: [
      {
        before: [],
        after: before,
      },
    ],
    redoStack: [
      {
        before,
        after: [],
      },
    ],
  };

  const result = clearDrawingWithHistory(history, before);

  expect(result.nextStrokes).toEqual([]);
  expect(result.history.redoStack).toEqual([]);
  expect(result.history.undoStack).toHaveLength(2);

  const lastEntry = result.history.undoStack[result.history.undoStack.length - 1];
  expect(lastEntry.before).toEqual(before);
  expect(lastEntry.after).toEqual([]);
});

test('clear drawing with empty strokes is a no-op for history', () => {
  const history = { undoStack: [], redoStack: [] };
  const result = clearDrawingWithHistory(history, []);

  expect(result.nextStrokes).toEqual([]);
  expect(result.history).toBe(history);
});

test('reset canvas state returns initial blank structure', () => {
  const resetState = resetCanvasState();

  expect(resetState.strokes).toEqual([]);
  expect(resetState.referenceImage).toBeNull();
  expect(resetState.history).toEqual({
    undoStack: [],
    redoStack: [],
  });
});

test('getImageContainRect preserves aspect ratio when fitting an image into a target box', () => {
  expect(getImageContainRect({ sourceWidth: 200, sourceHeight: 100, targetWidth: 120, targetHeight: 240 })).toEqual({
    x: 0,
    y: 90,
    width: 120,
    height: 60,
  });
});

test('createExportCanvas fills a white background when no reference image exists', () => {
  const calls = [];
  const mockContext = {
    fillStyle: '',
    fillRect(x, y, width, height) {
      calls.push({ type: 'fillRect', x, y, width, height });
    },
    drawImage(image, x, y, width, height) {
      calls.push({ type: 'drawImage', image, x, y, width, height });
    },
  };

  const originalGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = () => mockContext;

  const drawingLayerCanvas = { width: 12, height: 8 };
  const exportCanvas = createExportCanvas({
    width: 12,
    height: 8,
    referenceImage: null,
    drawingLayerCanvas,
  });

  expect(exportCanvas).toBeTruthy();
  expect(calls).toEqual([
    { type: 'fillRect', x: 0, y: 0, width: 12, height: 8 },
    { type: 'drawImage', image: drawingLayerCanvas, x: 0, y: 0, width: 12, height: 8 },
  ]);

  HTMLCanvasElement.prototype.getContext = originalGetContext;
});

test('download canvas image exports png with provided filename', () => {
  const toDataURL = () => 'data:image/png;base64,fake';
  const click = () => {};
  const fakeCanvas = { toDataURL };
  const fakeAnchor = { href: '', download: '', click };

  let requestedTag = '';
  const fakeDocument = {
    createElement: (tagName) => {
      requestedTag = tagName;
      return fakeAnchor;
    },
  };

  const result = downloadCanvasImage(fakeCanvas, 'comic-reference.png', fakeDocument);

  expect(result).toBe(true);
  expect(requestedTag).toBe('a');
  expect(fakeAnchor.href).toBe('data:image/png;base64,fake');
  expect(fakeAnchor.download).toBe('comic-reference.png');
});
