const DEFAULT_WIDTH = 1920;
const DEFAULT_HEIGHT = 1080;
const DEFAULT_BRUSH_SIZE = 4;

function toFiniteNumber(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function normalizeHexColor(value) {
  if (typeof value !== 'string') {
    return '#000000';
  }

  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed;
  }

  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }

  return '#000000';
}

function colorToRgb(value) {
  const hex = normalizeHexColor(value);
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}

function setPixel(rgb, width, height, x, y, color) {
  const px = Math.round(x);
  const py = Math.round(y);

  if (px < 0 || py < 0 || px >= width || py >= height) {
    return;
  }

  const index = (py * width + px) * 3;
  rgb[index] = color.r;
  rgb[index + 1] = color.g;
  rgb[index + 2] = color.b;
}

function drawDisc(rgb, width, height, centerX, centerY, radius, color) {
  const boundedRadius = Math.max(0.5, radius);
  const minX = Math.floor(centerX - boundedRadius);
  const maxX = Math.ceil(centerX + boundedRadius);
  const minY = Math.floor(centerY - boundedRadius);
  const maxY = Math.ceil(centerY + boundedRadius);
  const radiusSquared = boundedRadius * boundedRadius;

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const dx = x - centerX;
      const dy = y - centerY;
      if ((dx * dx) + (dy * dy) <= radiusSquared) {
        setPixel(rgb, width, height, x, y, color);
      }
    }
  }
}

function drawSegment(rgb, width, height, fromPoint, toPoint, brushSize, color) {
  const dx = toPoint.x - fromPoint.x;
  const dy = toPoint.y - fromPoint.y;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  const radius = Math.max(0.5, brushSize / 2);

  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const x = fromPoint.x + (dx * t);
    const y = fromPoint.y + (dy * t);
    drawDisc(rgb, width, height, x, y, radius, color);
  }
}

function createWhiteRgbBuffer(width, height) {
  const rgb = new Uint8Array(width * height * 3);
  rgb.fill(255);
  return rgb;
}

function encodeBmpDataUrl(width, height, rgb) {
  const rowStride = width * 3;
  const paddedRowStride = Math.ceil(rowStride / 4) * 4;
  const pixelArraySize = paddedRowStride * height;
  const headerSize = 14 + 40;
  const fileSize = headerSize + pixelArraySize;
  const buffer = Buffer.alloc(fileSize);

  buffer.write('BM', 0, 2, 'ascii');
  buffer.writeUInt32LE(fileSize, 2);
  buffer.writeUInt32LE(headerSize, 10);

  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(width, 18);
  buffer.writeInt32LE(height, 22);
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(24, 28);
  buffer.writeUInt32LE(0, 30);
  buffer.writeUInt32LE(pixelArraySize, 34);

  let offset = headerSize;
  for (let y = height - 1; y >= 0; y -= 1) {
    const rowStart = y * width * 3;
    for (let x = 0; x < width; x += 1) {
      const sourceIndex = rowStart + (x * 3);
      const r = rgb[sourceIndex];
      const g = rgb[sourceIndex + 1];
      const b = rgb[sourceIndex + 2];

      buffer[offset] = b;
      buffer[offset + 1] = g;
      buffer[offset + 2] = r;
      offset += 3;
    }

    while ((offset - headerSize) % paddedRowStride !== 0) {
      buffer[offset] = 0;
      offset += 1;
    }
  }

  return `data:image/bmp;base64,${buffer.toString('base64')}`;
}

function normalizeStrokePoints(points) {
  if (!Array.isArray(points)) {
    return [];
  }

  return points
    .map((point) => {
      if (!point || typeof point !== 'object') {
        return null;
      }

      return {
        x: toFiniteNumber(point.x, 0),
        y: toFiniteNumber(point.y, 0),
      };
    })
    .filter(Boolean);
}

function normalizeCompositionStrokes(compositionSnapshot) {
  const strokes = compositionSnapshot?.persistedState?.strokes;
  if (!Array.isArray(strokes)) {
    return [];
  }

  return strokes
    .map((stroke) => {
      if (!stroke || typeof stroke !== 'object') {
        return null;
      }

      return {
        type: typeof stroke.type === 'string' ? stroke.type : 'draw',
        color: typeof stroke.color === 'string' ? stroke.color : '#000000',
        brushSize: clamp(toFiniteNumber(stroke.brushSize, DEFAULT_BRUSH_SIZE), 1, 96),
        points: normalizeStrokePoints(stroke.points),
      };
    })
    .filter(Boolean);
}

export function rasterizeCompositionSnapshotToDataUrl(compositionSnapshot) {
  const width = clamp(Math.round(toFiniteNumber(compositionSnapshot?.width, DEFAULT_WIDTH)), 1, 4096);
  const height = clamp(Math.round(toFiniteNumber(compositionSnapshot?.height, DEFAULT_HEIGHT)), 1, 4096);
  const strokes = normalizeCompositionStrokes(compositionSnapshot);
  const rgb = createWhiteRgbBuffer(width, height);

  strokes.forEach((stroke) => {
    const color = stroke.type === 'erase' ? { r: 255, g: 255, b: 255 } : colorToRgb(stroke.color);
    if (stroke.points.length === 1) {
      const point = stroke.points[0];
      drawDisc(rgb, width, height, point.x, point.y, stroke.brushSize / 2, color);
      return;
    }

    for (let index = 1; index < stroke.points.length; index += 1) {
      drawSegment(
        rgb,
        width,
        height,
        stroke.points[index - 1],
        stroke.points[index],
        stroke.brushSize,
        color
      );
    }
  });

  return {
    width,
    height,
    hasStrokes: strokes.length > 0,
    imageDataUrl: encodeBmpDataUrl(width, height, rgb),
    mimeType: 'image/bmp',
  };
}
