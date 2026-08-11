import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';

const DEFAULT_BRUSH_SIZE = 4;
const DEFAULT_COLOR = '#000000';
const DEFAULT_TOOL = 'brush';
export const LOGICAL_CANVAS_WIDTH = 1920;
export const LOGICAL_CANVAS_HEIGHT = 1080;

function cloneActions(actions) {
  return actions.map((action) => ({
    ...action,
    points: action.points.map((point) => ({ ...point })),
  }));
}

function areActionsEqual(leftActions, rightActions) {
  if (leftActions.length !== rightActions.length) {
    return false;
  }

  for (let actionIndex = 0; actionIndex < leftActions.length; actionIndex += 1) {
    const leftAction = leftActions[actionIndex];
    const rightAction = rightActions[actionIndex];

    if (
      leftAction.type !== rightAction.type ||
      leftAction.color !== rightAction.color ||
      leftAction.brushSize !== rightAction.brushSize
    ) {
      return false;
    }

    if (leftAction.points.length !== rightAction.points.length) {
      return false;
    }

    for (let pointIndex = 0; pointIndex < leftAction.points.length; pointIndex += 1) {
      const leftPoint = leftAction.points[pointIndex];
      const rightPoint = rightAction.points[pointIndex];

      if (leftPoint.x !== rightPoint.x || leftPoint.y !== rightPoint.y) {
        return false;
      }
    }
  }

  return true;
}

export function recordHistory(history, beforeStrokes, afterStrokes) {
  if (areActionsEqual(beforeStrokes, afterStrokes)) {
    return history;
  }

  const nextUndoStack = [...history.undoStack, { before: beforeStrokes, after: afterStrokes }];
  return {
    undoStack: nextUndoStack,
    redoStack: [],
  };
}

export function undoHistory(history) {
  if (!history.undoStack.length) {
    return {
      history,
      nextStrokes: null,
    };
  }

  const undoEntry = history.undoStack[history.undoStack.length - 1];
  return {
    history: {
      undoStack: history.undoStack.slice(0, -1),
      redoStack: [...history.redoStack, undoEntry],
    },
    nextStrokes: undoEntry.before,
  };
}

export function redoHistory(history) {
  if (!history.redoStack.length) {
    return {
      history,
      nextStrokes: null,
    };
  }

  const redoEntry = history.redoStack[history.redoStack.length - 1];
  return {
    history: {
      undoStack: [...history.undoStack, redoEntry],
      redoStack: history.redoStack.slice(0, -1),
    },
    nextStrokes: redoEntry.after,
  };
}

export function clearDrawingWithHistory(history, strokes) {
  const beforeStrokes = cloneActions(strokes);
  const afterStrokes = [];

  return {
    history: recordHistory(history, beforeStrokes, afterStrokes),
    nextStrokes: afterStrokes,
  };
}

export function createReferenceCanvas({
  baseImage = null,
  width = 1,
  height = 1,
  annotations = [],
} = {}) {
  return {
    baseImage,
    width: Math.max(1, width ?? 1),
    height: Math.max(1, height ?? 1),
    annotations: annotations.map((annotation) => ({ ...annotation })),
  };
}

export function createCanvasState() {
  return {
    referenceCanvas: createReferenceCanvas(),
    drawingLayer: {
      strokes: [],
    },
    strokes: [],
    referenceImage: null,
    history: {
      undoStack: [],
      redoStack: [],
    },
  };
}

export function resetCanvasState() {
  return createCanvasState();
}

function cloneHistory(history) {
  return {
    undoStack: history.undoStack.map((entry) => ({
      before: cloneActions(entry.before),
      after: cloneActions(entry.after),
    })),
    redoStack: history.redoStack.map((entry) => ({
      before: cloneActions(entry.before),
      after: cloneActions(entry.after),
    })),
  };
}

export function serializeCanvasState(state) {
  return {
    strokes: cloneActions(state.drawingLayer.strokes),
    history: cloneHistory(state.history),
  };
}

export function createPersistedCanvasState(persistedState = {}) {
  const nextState = createCanvasState();
  const strokes = Array.isArray(persistedState.strokes) ? persistedState.strokes : [];

  nextState.drawingLayer.strokes = cloneActions(strokes);
  nextState.strokes = cloneActions(strokes);
  nextState.history = persistedState.history
    ? cloneHistory(persistedState.history)
    : { undoStack: [], redoStack: [] };

  return nextState;
}

export function arePersistedCanvasStatesEqual(leftState, rightState) {
  const leftStrokes = Array.isArray(leftState?.strokes) ? leftState.strokes : [];
  const rightStrokes = Array.isArray(rightState?.strokes) ? rightState.strokes : [];

  if (!areActionsEqual(leftStrokes, rightStrokes)) {
    return false;
  }

  const leftHistory = leftState?.history ?? { undoStack: [], redoStack: [] };
  const rightHistory = rightState?.history ?? { undoStack: [], redoStack: [] };

  if (
    leftHistory.undoStack.length !== rightHistory.undoStack.length ||
    leftHistory.redoStack.length !== rightHistory.redoStack.length
  ) {
    return false;
  }

  for (let index = 0; index < leftHistory.undoStack.length; index += 1) {
    const leftEntry = leftHistory.undoStack[index];
    const rightEntry = rightHistory.undoStack[index];

    if (
      !areActionsEqual(leftEntry.before, rightEntry.before) ||
      !areActionsEqual(leftEntry.after, rightEntry.after)
    ) {
      return false;
    }
  }

  for (let index = 0; index < leftHistory.redoStack.length; index += 1) {
    const leftEntry = leftHistory.redoStack[index];
    const rightEntry = rightHistory.redoStack[index];

    if (
      !areActionsEqual(leftEntry.before, rightEntry.before) ||
      !areActionsEqual(leftEntry.after, rightEntry.after)
    ) {
      return false;
    }
  }

  return true;
}

export function getImageContainRect({ sourceWidth, sourceHeight, targetWidth, targetHeight }) {
  const sourceRatio = sourceWidth / sourceHeight;
  const targetRatio = targetWidth / targetHeight;

  let width = targetWidth;
  let height = targetHeight;

  if (sourceRatio > targetRatio) {
    width = targetWidth;
    height = targetWidth / sourceRatio;
  } else {
    height = targetHeight;
    width = targetHeight * sourceRatio;
  }

  return {
    x: (targetWidth - width) / 2,
    y: (targetHeight - height) / 2,
    width,
    height,
  };
}

export function createExportCanvas({
  width,
  height,
  referenceImage = null,
  drawingLayerCanvas = null,
  backgroundColor = '#ffffff',
}) {
  if (typeof document === 'undefined') {
    return null;
  }

  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = Math.max(1, width ?? 1);
  exportCanvas.height = Math.max(1, height ?? 1);

  const exportContext = exportCanvas.getContext('2d');
  if (!exportContext) {
    return null;
  }

  if (!referenceImage) {
    exportContext.fillStyle = backgroundColor;
    exportContext.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
  } else {
    exportContext.clearRect(0, 0, exportCanvas.width, exportCanvas.height);
    const rect = getImageContainRect({
      sourceWidth: referenceImage.naturalWidth || referenceImage.width || exportCanvas.width,
      sourceHeight: referenceImage.naturalHeight || referenceImage.height || exportCanvas.height,
      targetWidth: exportCanvas.width,
      targetHeight: exportCanvas.height,
    });
    exportContext.drawImage(referenceImage, rect.x, rect.y, rect.width, rect.height);
  }

  if (drawingLayerCanvas) {
    exportContext.drawImage(drawingLayerCanvas, 0, 0, exportCanvas.width, exportCanvas.height);
  }

  return exportCanvas;
}

export function downloadCanvasImage(canvas, fileName = 'comic-reference.png', documentRef = document) {
  if (!canvas || typeof canvas.toDataURL !== 'function') {
    return false;
  }

  const dataUrl = canvas.toDataURL('image/png');
  const anchor = documentRef.createElement('a');
  anchor.href = dataUrl;
  anchor.download = fileName;
  anchor.click();

  return true;
}

export function drawCanvasAction(ctx, action, width, height, color, brushSize) {
  if (!action.points.length) {
    return;
  }

  ctx.globalCompositeOperation = action.type === 'erase' ? 'destination-out' : 'source-over';
  ctx.strokeStyle = action.type === 'erase' ? '#000000' : action.color ?? color;
  ctx.fillStyle = action.type === 'erase' ? '#000000' : action.color ?? color;
  ctx.lineWidth = action.brushSize ?? brushSize;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (action.points.length === 1) {
    const point = action.points[0];
    ctx.beginPath();
    ctx.arc(point.x * width, point.y * height, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(action.points[0].x * width, action.points[0].y * height);

  for (let index = 1; index < action.points.length; index += 1) {
    const point = action.points[index];
    ctx.lineTo(point.x * width, point.y * height);
  }

  ctx.stroke();
}

export function drawStroke(ctx, stroke, width, height, color, brushSize) {
  drawCanvasAction(ctx, { ...stroke, type: 'draw' }, width, height, color, brushSize);
}

const DrawingCanvas = forwardRef(function DrawingCanvas(
  {
    brushSize = DEFAULT_BRUSH_SIZE,
    color = DEFAULT_COLOR,
    tool = DEFAULT_TOOL,
    referenceImage = null,
    persistedState = null,
    onHistoryChange,
    onCanvasStateChange,
  },
  ref
) {
  const canvasRef = useRef(null);
  const ctxRef = useRef(null);
  const drawingLayerCanvasRef = useRef(null);
  const activeActionRef = useRef(null);
  const canvasStateRef = useRef(createCanvasState());
  const actionStartStateRef = useRef(null);
  const isDrawingRef = useRef(false);
  const lastPublishedCanvasStateRef = useRef(null);
  const [logicalCanvasSize] = useState({
    width: LOGICAL_CANVAS_WIDTH,
    height: LOGICAL_CANVAS_HEIGHT,
  });

  const publishHistoryState = useCallback(() => {
    if (!onHistoryChange) {
      return;
    }

    const state = canvasStateRef.current;
    onHistoryChange({
      canUndo: state.history.undoStack.length > 0,
      canRedo: state.history.redoStack.length > 0,
      hasDrawing: state.drawingLayer.strokes.length > 0,
      hasReferenceImage: Boolean(state.referenceCanvas.baseImage),
    });
  }, [onHistoryChange]);

  const publishCanvasState = useCallback(() => {
    if (!onCanvasStateChange) {
      return;
    }

    const nextState = serializeCanvasState(canvasStateRef.current);
    if (arePersistedCanvasStatesEqual(lastPublishedCanvasStateRef.current, nextState)) {
      return;
    }

    lastPublishedCanvasStateRef.current = nextState;
    onCanvasStateChange(nextState);
  }, [onCanvasStateChange]);

  const getRelativePoint = useCallback(
    (event) => {
      const canvas = canvasRef.current;
      if (!canvas) {
        return { x: 0, y: 0 };
      }

      const rect = canvas.getBoundingClientRect();
      const clampedX = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
      const clampedY = Math.min(Math.max(event.clientY - rect.top, 0), rect.height);

      return {
        x: rect.width ? clampedX / rect.width : 0,
        y: rect.height ? clampedY / rect.height : 0,
      };
    },
    []
  );

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const mainCtx = ctxRef.current;

    if (!canvas || !mainCtx) {
      return;
    }

    if (!drawingLayerCanvasRef.current) {
      drawingLayerCanvasRef.current = document.createElement('canvas');
    }

    const drawingLayerCanvas = drawingLayerCanvasRef.current;
    drawingLayerCanvas.width = canvas.width;
    drawingLayerCanvas.height = canvas.height;

    const drawingCtx = drawingLayerCanvas.getContext('2d');
    if (!drawingCtx) {
      return;
    }

    drawingCtx.clearRect(0, 0, drawingLayerCanvas.width, drawingLayerCanvas.height);

    const state = canvasStateRef.current;
    for (const action of state.drawingLayer.strokes) {
      drawCanvasAction(
        drawingCtx,
        action,
        drawingLayerCanvas.width,
        drawingLayerCanvas.height,
        color,
        brushSize
      );
    }

    drawingCtx.globalCompositeOperation = 'source-over';

    mainCtx.clearRect(0, 0, canvas.width, canvas.height);
    mainCtx.drawImage(drawingLayerCanvas, 0, 0);
  }, [brushSize, color]);

  const commitActionHistory = useCallback(() => {
    if (!actionStartStateRef.current) {
      return;
    }

    const beforeStrokes = actionStartStateRef.current;
    const afterStrokes = cloneActions(canvasStateRef.current.drawingLayer.strokes);
    canvasStateRef.current.history = recordHistory(
      canvasStateRef.current.history,
      beforeStrokes,
      afterStrokes
    );
    actionStartStateRef.current = null;
    publishHistoryState();
    publishCanvasState();
  }, [publishCanvasState, publishHistoryState]);

  const undo = useCallback(() => {
    const result = undoHistory(canvasStateRef.current.history);
    canvasStateRef.current.history = result.history;

    if (result.nextStrokes) {
      canvasStateRef.current.drawingLayer.strokes = cloneActions(result.nextStrokes);
      redrawCanvas();
    }

    publishHistoryState();
    publishCanvasState();
  }, [publishCanvasState, publishHistoryState, redrawCanvas]);

  const redo = useCallback(() => {
    const result = redoHistory(canvasStateRef.current.history);
    canvasStateRef.current.history = result.history;

    if (result.nextStrokes) {
      canvasStateRef.current.drawingLayer.strokes = cloneActions(result.nextStrokes);
      redrawCanvas();
    }

    publishHistoryState();
    publishCanvasState();
  }, [publishCanvasState, publishHistoryState, redrawCanvas]);

  const clearDrawing = useCallback(() => {
    isDrawingRef.current = false;
    activeActionRef.current = null;
    actionStartStateRef.current = null;

    const result = clearDrawingWithHistory(
      canvasStateRef.current.history,
      canvasStateRef.current.drawingLayer.strokes
    );
    canvasStateRef.current.history = result.history;
    canvasStateRef.current.drawingLayer.strokes = result.nextStrokes;
    canvasStateRef.current.strokes = result.nextStrokes;

    redrawCanvas();
    publishHistoryState();
    publishCanvasState();
  }, [publishCanvasState, publishHistoryState, redrawCanvas]);

  const resetCanvas = useCallback(() => {
    isDrawingRef.current = false;
    activeActionRef.current = null;
    actionStartStateRef.current = null;

    const resetState = resetCanvasState();
    canvasStateRef.current = resetState;

    redrawCanvas();
    publishHistoryState();
    publishCanvasState();
  }, [publishCanvasState, publishHistoryState, redrawCanvas]);

  const setReferenceImage = useCallback(
    (image) => {
      const state = canvasStateRef.current;

      if (!image) {
        state.referenceCanvas = createReferenceCanvas();
        state.referenceImage = null;
        redrawCanvas();
        publishHistoryState();
        publishCanvasState();
        return true;
      }

      state.referenceCanvas = createReferenceCanvas({
        baseImage: image,
        width: image.naturalWidth || image.width || logicalCanvasSize.width,
        height: image.naturalHeight || image.height || logicalCanvasSize.height,
      });
      state.referenceImage = state.referenceCanvas.baseImage;
      state.strokes = state.drawingLayer.strokes;
      redrawCanvas();
      publishHistoryState();
      publishCanvasState();
      return true;
    },
    [
      logicalCanvasSize.height,
      logicalCanvasSize.width,
      publishCanvasState,
      publishHistoryState,
      redrawCanvas,
    ]
  );

  const loadReferenceImage = useCallback(
    (file) => {
      if (!file) {
        return false;
      }

      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== 'string') {
          return;
        }

        const image = new Image();
        image.onload = () => {
          setReferenceImage(image);
        };
        image.src = reader.result;
      };
      reader.readAsDataURL(file);

      return true;
    },
    [setReferenceImage]
  );

  useEffect(() => {
    if (!referenceImage) {
      setReferenceImage(null);
      return;
    }

    setReferenceImage(referenceImage);
  }, [referenceImage, setReferenceImage]);

  const downloadPng = useCallback(
    (fileName = 'comic-reference.png') => {
      const canvas = canvasRef.current;
      const drawingLayerCanvas = drawingLayerCanvasRef.current;
      const exportCanvas = createExportCanvas({
        width: canvas?.width ?? logicalCanvasSize.width,
        height: canvas?.height ?? logicalCanvasSize.height,
        referenceImage: referenceImage ?? canvasStateRef.current.referenceCanvas.baseImage,
        drawingLayerCanvas,
      });

      downloadCanvasImage(exportCanvas ?? canvas, fileName);
    },
    [logicalCanvasSize.height, logicalCanvasSize.width, referenceImage]
  );

  useImperativeHandle(
    ref,
    () => ({
      undo,
      redo,
      clearDrawing,
      resetCanvas,
      loadReferenceImage,
      setReferenceImage,
      downloadPng,
    }),
    [clearDrawing, downloadPng, loadReferenceImage, redo, resetCanvas, setReferenceImage, undo]
  );

  useEffect(() => {
    publishHistoryState();
  }, [publishHistoryState]);

  useEffect(() => {
    if (!persistedState) {
      return;
    }

    if (
      arePersistedCanvasStatesEqual(
        serializeCanvasState(canvasStateRef.current),
        persistedState
      )
    ) {
      return;
    }

    canvasStateRef.current = createPersistedCanvasState(persistedState);
    lastPublishedCanvasStateRef.current = serializeCanvasState(canvasStateRef.current);
    redrawCanvas();
    publishHistoryState();
  }, [persistedState, publishHistoryState, redrawCanvas]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    canvas.width = logicalCanvasSize.width;
    canvas.height = logicalCanvasSize.height;

    const isJsdom =
      typeof navigator !== 'undefined' && navigator.userAgent.toLowerCase().includes('jsdom');
    const hasMockedGetContext =
      typeof canvas.getContext === 'function' && 'mock' in canvas.getContext;
    if (isJsdom && !hasMockedGetContext) {
      return;
    }

    let context = null;
    try {
      context = canvas.getContext('2d');
    } catch {
      context = null;
    }

    if (!context) {
      return;
    }

    ctxRef.current = context;
    redrawCanvas();
  }, [logicalCanvasSize.height, logicalCanvasSize.width, redrawCanvas]);

  const handlePointerDown = useCallback(
    (event) => {
      if (event.button !== 0 && event.pointerType !== 'touch') {
        return;
      }

      event.preventDefault();
      const point = getRelativePoint(event);
      actionStartStateRef.current = cloneActions(canvasStateRef.current.drawingLayer.strokes);
      isDrawingRef.current = true;

      if (tool === 'eraser') {
        const eraseAction = {
          type: 'erase',
          points: [point],
          brushSize,
        };
        activeActionRef.current = eraseAction;
        canvasStateRef.current.drawingLayer.strokes.push(eraseAction);
        canvasStateRef.current.strokes = canvasStateRef.current.drawingLayer.strokes;
      } else {
        const drawAction = {
          type: 'draw',
          points: [point],
          color,
          brushSize,
        };
        activeActionRef.current = drawAction;
        canvasStateRef.current.drawingLayer.strokes.push(drawAction);
        canvasStateRef.current.strokes = canvasStateRef.current.drawingLayer.strokes;
      }

      const canvas = canvasRef.current;
      if (canvas) {
        canvas.setPointerCapture(event.pointerId);
      }

      redrawCanvas();
    },
    [brushSize, color, getRelativePoint, redrawCanvas, tool]
  );

  const handlePointerMove = useCallback(
    (event) => {
      if (!isDrawingRef.current || !activeActionRef.current) {
        return;
      }

      event.preventDefault();
      const point = getRelativePoint(event);

      activeActionRef.current.points.push(point);

      redrawCanvas();
    },
    [getRelativePoint, redrawCanvas]
  );

  const endDrawing = useCallback((event) => {
    if (!isDrawingRef.current) {
      return;
    }

    event.preventDefault();
    isDrawingRef.current = false;
    activeActionRef.current = null;
    commitActionHistory();

    const canvas = canvasRef.current;
    if (canvas && canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  }, [commitActionHistory]);

  return (
    <div className="drawing-canvas-wrapper">
      <canvas
        className={`drawing-canvas ${tool === 'eraser' ? 'is-eraser' : ''}`}
        ref={canvasRef}
        width={logicalCanvasSize.width}
        height={logicalCanvasSize.height}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrawing}
        onPointerCancel={endDrawing}
        onPointerLeave={endDrawing}
        role="img"
        aria-label="Drawing canvas"
      />
    </div>
  );
});

export default DrawingCanvas;
