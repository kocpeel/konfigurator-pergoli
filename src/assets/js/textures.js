// Textures drawn in code: powder coating, screen fabric, leaves, lawn grass tufts and contact shadows.
// The photo-scanned surfaces (grass, deck, plaster, roof, wood) are files in assets/textures.
// Fixed seeds make every load and screenshot look the same.
// Every texture tiles seamlessly. Its size in metres is set in scene.js through `repeat`.
import * as THREE from 'three';

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Value noise on a grid that wraps around, so the texture has no seams. u and v run from 0 to 1.
function noise(cellsX, cellsY, next) {
  const grid = new Float32Array(cellsX * cellsY);
  for (let index = 0; index < grid.length; index += 1) grid[index] = next();
  return (u, v) => {
    const x = u * cellsX;
    const y = v * cellsY;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let tx = x - x0;
    let ty = y - y0;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const xa = ((x0 % cellsX) + cellsX) % cellsX;
    const ya = ((y0 % cellsY) + cellsY) % cellsY;
    const xb = (xa + 1) % cellsX;
    const yb = (ya + 1) % cellsY;
    const a = grid[ya * cellsX + xa];
    const b = grid[ya * cellsX + xb];
    const c = grid[yb * cellsX + xa];
    const d = grid[yb * cellsX + xb];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

// Several octaves of noise, each twice as fine and half as strong. Returns values between 0 and 1.
function fractal(cellsX, cellsY, octaves, next) {
  const layers = Array.from({ length: octaves }, (_, octave) => noise(cellsX << octave, cellsY << octave, next));
  return (u, v) => {
    let sum = 0;
    let weight = 0.5;
    let total = 0;
    for (const layer of layers) {
      sum += layer(u, v) * weight;
      total += weight;
      weight *= 0.5;
    }
    return sum / total;
  };
}

function blank(size) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  const image = context.createImageData(size, size);
  return { canvas, context, image, data: image.data };
}

function texture(canvas, { color = false, anisotropy = 1, metres = 1 } = {}) {
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  map.anisotropy = anisotropy;
  map.repeat.set(1 / metres, 1 / metres);
  return map;
}

// Fills a canvas pixel by pixel. `shade` gets u, v and pixel coordinates and writes r, g, b (0–1) into `out`.
function paint(size, shade) {
  const target = blank(size);
  const out = [0, 0, 0];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      shade(x / size, y / size, x, y, out);
      const index = (y * size + x) * 4;
      target.data[index] = out[0] * 255;
      target.data[index + 1] = out[1] * 255;
      target.data[index + 2] = out[2] * 255;
      target.data[index + 3] = 255;
    }
  }
  target.context.putImageData(target.image, 0, 0);
  return target.canvas;
}

// Turns a height field into a tangent-space normal map (OpenGL convention, as three.js expects).
function normalCanvas(height, size, strength) {
  const target = blank(size);
  for (let y = 0; y < size; y += 1) {
    const row = y * size;
    const up = ((y - 1 + size) % size) * size;
    const down = ((y + 1) % size) * size;
    for (let x = 0; x < size; x += 1) {
      const left = (x - 1 + size) % size;
      const right = (x + 1) % size;
      const nx = (height[row + left] - height[row + right]) * strength;
      const ny = (height[down + x] - height[up + x]) * strength;
      const scale = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const index = (row + x) * 4;
      target.data[index] = (nx * scale * 0.5 + 0.5) * 255;
      target.data[index + 1] = (ny * scale * 0.5 + 0.5) * 255;
      target.data[index + 2] = (scale * 0.5 + 0.5) * 255;
      target.data[index + 3] = 255;
    }
  }
  target.context.putImageData(target.image, 0, 0);
  return target.canvas;
}

const smooth = (edge0, edge1, value) => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

// The fine texture of a powder-coated aluminium profile (a normal map only).
export function powder(anisotropy) {
  const size = 256;
  const next = random(51);
  const grain = fractal(48, 48, 3, next);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) height[y * size + x] = grain(x / size, y / size);
  }
  return texture(normalCanvas(height, size, 2), { anisotropy, metres: 0.25 });
}

// A plain weave: threads go over and under each other. Used for screen fabric and cushions.
export function fabric(anisotropy) {
  const size = 256;
  const threads = 32;
  const next = random(61);
  const variation = Array.from({ length: threads * 2 }, () => (next() - 0.5) * 0.08);
  const height = new Float32Array(size * size);
  const map = paint(size, (u, v, x, y, out) => {
    const tx = u * threads;
    const ty = v * threads;
    const ix = Math.floor(tx);
    const iy = Math.floor(ty);
    const fx = tx - ix;
    const fy = ty - iy;
    const over = (ix + iy) % 2 === 0;
    const bump = over ? Math.sin(Math.PI * fx) * (0.7 + 0.3 * Math.sin(Math.PI * fy)) : Math.sin(Math.PI * fy) * (0.7 + 0.3 * Math.sin(Math.PI * fx));
    height[y * size + x] = bump;
    const shade = 0.82 + bump * 0.18 + (over ? variation[ix] : variation[threads + iy]);
    out[0] = shade;
    out[1] = shade;
    out[2] = shade;
  });
  return {
    map: texture(map, { color: true, anisotropy, metres: 0.06 }),
    normal: texture(normalCanvas(height, size, 1.2), { anisotropy, metres: 0.06 }),
  };
}

// A cluster of leaves on a transparent background, used on cards that build tree crowns and shrubs.
export function leaves(anisotropy) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  const next = random(91);
  for (let index = 0; index < 170; index += 1) {
    const x = size / 2 + (next() - 0.5) * size * 0.84;
    const y = size / 2 + (next() - 0.5) * size * 0.84;
    if ((x - size / 2) ** 2 + (y - size / 2) ** 2 > (size * 0.43) ** 2) continue;
    const length = 15 + next() * 13;
    const width = length * (0.36 + next() * 0.14);
    const green = 72 + next() * 70;
    context.save();
    context.translate(x, y);
    context.rotate(next() * Math.PI * 2);
    context.fillStyle = `rgb(${Math.round(green * (0.5 + next() * 0.22))}, ${Math.round(green)}, ${Math.round(green * (0.26 + next() * 0.12))})`;
    context.beginPath();
    context.ellipse(0, 0, length / 2, width / 2, 0, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = 'rgba(20, 30, 10, 0.35)';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(-length / 2, 0);
    context.lineTo(length / 2, 0);
    context.stroke();
    context.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = anisotropy;
  return map;
}

// Soft contact shadows: a round blob and a strip that fades out from one edge.
export function contactShadows() {
  const size = 128;
  const round = document.createElement('canvas');
  round.width = size;
  round.height = size;
  const roundContext = round.getContext('2d');
  const radial = roundContext.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  radial.addColorStop(0, '#ffffff');
  radial.addColorStop(0.45, '#a0a0a0');
  radial.addColorStop(1, '#000000');
  roundContext.fillStyle = radial;
  roundContext.fillRect(0, 0, size, size);

  const strip = document.createElement('canvas');
  strip.width = 4;
  strip.height = size;
  const stripContext = strip.getContext('2d');
  const linear = stripContext.createLinearGradient(0, 0, 0, size);
  linear.addColorStop(0, '#ffffff');
  linear.addColorStop(0.35, '#707070');
  linear.addColorStop(1, '#000000');
  stripContext.fillStyle = linear;
  stripContext.fillRect(0, 0, 4, size);

  const make = (canvas) => {
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.NoColorSpace;
    return map;
  };
  return { round: make(round), strip: make(strip) };
}

// Lawn grass for the tufts: thin blades in different greens on a transparent background, rooted at the bottom edge.
export function tuft(anisotropy) {
  const width = 256;
  const height = 96;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  const next = random(41);
  for (let index = 0; index < 220; index += 1) {
    const x = 6 + next() * (width - 12);
    const tall = height * (0.4 + next() * 0.6);
    const lean = (next() - 0.5) * 34;
    const base = 0.8 + next() * 1.1;
    const shade = next();
    const red = 92 + shade * 40;
    const green = 116 + shade * 40;
    const blue = 46 + shade * 18;
    // Darker at the root, lighter towards the tip, like blades in sunlight.
    const gradient = context.createLinearGradient(0, height, 0, height - tall);
    gradient.addColorStop(0, `rgb(${red * 0.8}, ${green * 0.82}, ${blue * 0.78})`);
    gradient.addColorStop(1, `rgb(${Math.min(255, red * 0.98)}, ${Math.min(255, green * 1.02)}, ${blue * 0.95})`);
    context.fillStyle = gradient;
    context.beginPath();
    context.moveTo(x - base, height);
    context.quadraticCurveTo(x - base * 0.4 + lean * 0.3, height - tall * 0.55, x + lean, height - tall);
    context.quadraticCurveTo(x + base * 0.4 + lean * 0.3, height - tall * 0.55, x + base, height);
    context.closePath();
    context.fill();
  }
  // Transparent pixels get the blades' green instead of black, so smaller mipmaps do not darken the blade edges.
  // The rows are flipped because a DataTexture starts at the bottom.
  const source = context.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height * 4);
  const fill = [104, 128, 52];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 4;
      const to = ((height - 1 - y) * width + x) * 4;
      const alpha = source[from + 3] / 255;
      for (let channel = 0; channel < 3; channel += 1) data[to + channel] = source[from + channel] * alpha + fill[channel] * (1 - alpha);
      data[to + 3] = source[from + 3];
    }
  }
  const map = new THREE.DataTexture(data, width, height);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = anisotropy;
  map.needsUpdate = true;
  return map;
}
