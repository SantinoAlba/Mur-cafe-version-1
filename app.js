// Registra --a (ángulo) para animar el borde de los horarios. Se hace acá y no en el CSS
// porque el editor marca @property como "regla desconocida" (es solo un aviso).
try {
  CSS.registerProperty({ name: '--a', syntax: '<angle>', initialValue: '0deg', inherits: false });
} catch (e) { /* ya estaba registrada o el navegador no lo soporta */ }

// ================= EFECTO ELÁSTICO (nombre) =================
// ElasticMesh en JavaScript puro (WebGL2). Uso: const inst = elasticMesh(div, { text, color, fontFamily, fontWeight });
// Devuelve { destroy() } o null si el navegador no soporta WebGL2.
const EM_VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aRest;
in vec4 aStrain;
in vec3 aDent;
uniform vec2 uViewport;
uniform vec2 uOffset;
out vec2 vRest;
out vec4 vStrain;
out vec3 vDent;
void main() {
  vRest = aRest; vStrain = aStrain; vDent = aDent;
  vec2 clip = (aPosition + uOffset) / uViewport * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const EM_COMMON = `
uniform sampler2D uField;
uniform vec4 uParts[64];
uniform float uClock;
float arrival(float delay) {
  float t = max(uClock - delay, 0.0);
  float omega = 15.0;
  float zeta = 0.38;
  float damped = omega * sqrt(1.0 - zeta * zeta);
  return 1.0 - exp(-zeta * omega * t) * (cos(damped * t) + zeta * omega / damped * sin(damped * t));
}
float owner(vec2 rest) {
  ivec2 size = textureSize(uField, 0);
  ivec2 texel = clamp(ivec2(rest * vec2(size)), ivec2(0), size - 1);
  return floor(texelFetch(uField, texel, 0).w + 0.5);
}
vec3 settle(vec2 rest) {
  if (uClock > 9.0) return vec3(rest, 1.0);
  float id = owner(rest);
  if (id < 0.5 || id > 64.5) return vec3(rest, 1.0);
  vec4 part = uParts[int(id) - 1];
  float presence = arrival(part.z);
  float size = max(mix(0.5, 1.0, presence), 0.05);
  vec2 moved = part.xy + (rest - part.xy) / size;
  return vec3(moved, presence * step(abs(owner(moved) - id), 0.5));
}`;

const EM_SHADOW = `#version 300 es
precision highp float;
in vec2 vRest;
in vec4 vStrain;
in vec3 vDent;
uniform vec3 uShadowColor;
uniform float uShadow;
${EM_COMMON}
out vec4 outColor;
void main() {
  vec3 arrived = settle(vRest);
  float shade = texture(uField, arrived.xy).z * uShadow * clamp(arrived.z, 0.0, 1.0) * (1.0 - 0.35 * clamp(vDent.x, 0.0, 1.0));
  outColor = vec4(uShadowColor * shade, shade);
}`;

const EM_SURFACE = `#version 300 es
precision highp float;
in vec2 vRest;
in vec4 vStrain;
in vec3 vDent;
uniform sampler2D uSlope;
uniform vec3 uColor;
uniform float uInflate;
uniform vec2 uSize;
uniform float uStripe;
uniform float uSplit;
uniform mat3 uTurn;
${EM_COMMON}
out vec4 outColor;

vec4 cubic(float v) {
  vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
  vec4 s = n * n * n;
  float x = s.x;
  float y = s.y - 4.0 * s.x;
  float z = s.z - 4.0 * s.y + 6.0 * s.x;
  return vec4(x, y, z, 6.0 - x - y - z) / 6.0;
}
vec2 smoothSlope(vec2 uv) {
  vec2 size = vec2(textureSize(uSlope, 0));
  vec2 cell = uv * size - 0.5;
  vec2 f = fract(cell);
  cell -= f;
  vec4 xc = cubic(f.x);
  vec4 yc = cubic(f.y);
  vec4 corner = cell.xxyy + vec2(-0.5, 1.5).xyxy;
  vec4 sum = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
  vec4 offset = (corner + vec4(xc.yw, yc.yw) / sum) / size.xxyy;
  vec2 a = texture(uSlope, offset.xz).xy;
  vec2 b = texture(uSlope, offset.yz).xy;
  vec2 c = texture(uSlope, offset.xw).xy;
  vec2 d = texture(uSlope, offset.yw).xy;
  float sx = sum.x / (sum.x + sum.y);
  float sy = sum.z / (sum.z + sum.w);
  return mix(mix(d, c, sx), mix(b, a, sx), sy);
}
float panel(vec3 r, vec3 center, vec2 size, float soft) {
  vec3 forward = normalize(center);
  vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
  vec3 lift = cross(forward, side);
  float facing = dot(r, forward);
  vec2 local = vec2(dot(r, side), dot(r, lift)) / max(facing, 0.1);
  vec2 q = abs(local) - size;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  return smoothstep(soft, -soft, d) * smoothstep(0.05, 0.3, facing);
}
vec3 studio(vec3 r, float blur) {
  float y = r.y;
  vec3 skyLow = vec3(0.92, 0.95, 1.0);
  vec3 skyHigh = vec3(0.1, 0.11, 0.14);
  vec3 groundNear = vec3(0.12, 0.11, 0.1);
  vec3 groundFar = vec3(0.005);
  vec3 sky = mix(skyLow, skyHigh, smoothstep(0.0, 0.75, y));
  vec3 ground = mix(groundNear, groundFar, smoothstep(0.0, -0.4, y));
  float edge = 0.004 + blur;
  vec3 c = mix(ground, sky, smoothstep(-edge, edge, y));
  float glow = 0.035 + blur;
  c += vec3(2.2) * exp(-pow((y - 0.02) / glow, 2.0)) * (0.035 / glow);
  c += vec3(7.0) * panel(r, vec3(-0.55, 0.55, 0.62), vec2(0.36, 0.2), 0.025 + blur);
  c += vec3(4.5) * panel(r, vec3(0.9, 0.18, 0.4), vec2(0.045, 0.85), 0.01 + blur) * (0.045 / (0.045 + blur));
  c += vec3(3.2) * panel(r, vec3(-0.95, 0.1, 0.32), vec2(0.035, 0.7), 0.01 + blur) * (0.035 / (0.035 + blur));
  c += vec3(2.4) * panel(r, vec3(0.0, 0.92, 0.38), vec2(1.1, 0.045), 0.01 + blur) * (0.045 / (0.045 + blur));
  return c;
}
vec3 tone(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main() {
  vec3 arrived = settle(vRest);
  vec2 rest = arrived.xy;
  float presence = arrived.z;
  vec4 field = texture(uField, rest);
  float edge = field.y;
  float edgeWidth = max(fwidth(edge), 0.0001);
  if (edge < -3.0 * edgeWidth || presence <= 0.001) discard;
  float cover = clamp(edge / edgeWidth + 0.5, 0.0, 1.0);
  vec2 slope = smoothSlope(rest);
  mat2 strain = mat2(vStrain.xy, vStrain.zw);
  float area = max(determinant(strain), 0.2);
  float lift = uInflate * presence * inversesqrt(area);
  float keep = clamp(1.0 - vDent.x, 0.15, 1.6);
  vec2 restGradient = (slope * keep - field.x * vDent.yz) * lift;
  vec2 gradient = inverse(transpose(strain)) * restGradient;
  vec3 normal = normalize(vec3(-gradient.x, gradient.y, 1.0));
  float depth = field.x * keep * lift;
  vec3 turned = uTurn * normal;
  vec3 reflected = uTurn * reflect(vec3(0.0, 0.0, -1.0), normal);
  float footprint = length(fwidth(reflected));
  float facing = max(normal.z, 0.0);
  float fresnel = pow(1.0 - facing, 5.0);
  vec3 lightDir = normalize(vec3(-0.5, 0.62, 0.62));
  float wrap = max((dot(turned, lightDir) + 0.8) / 1.8, 0.0);
  float occlusion = mix(0.82, 1.0, smoothstep(0.0, 12.0, depth));
  vec3 base = uColor;
  if (uStripe > 0.0 && rest.x < uSplit) {
    // Rayas blancas y negras en diagonal (como la cola del lémur); se estiran junto con el material
    float t = (rest.x * uSize.x + rest.y * uSize.y) / uStripe;
    float tri = abs(fract(t) - 0.5) * 2.0;
    float w = max(fwidth(t) * 1.5, 0.02);
    base = mix(vec3(0.06, 0.06, 0.08), vec3(0.98), smoothstep(0.5 - w, 0.5 + w, tri));
  }
  vec3 env = studio(reflected, 0.04 + footprint * 0.6);
  float reflectance = 0.045 + 0.955 * fresnel;
  vec3 deep = base * 0.72;
  vec3 body = mix(deep, base * 1.15, wrap) * occlusion;
  body += base * pow(1.0 - facing, 2.0) * 0.18;
  vec3 color = body * (1.0 - reflectance) + tone(env * reflectance * 0.9);
  float alpha = cover * smoothstep(0.0, 0.18, presence);
  outColor = vec4(color * alpha, alpha);
}`;

const emClamp = (v, a, b) => Math.min(b, Math.max(a, v));

function emLink(gl, fragmentSource) {
  const make = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
    console.warn(gl.getShaderInfoLog(s)); gl.deleteShader(s); return null;
  };
  const vs = make(gl.VERTEX_SHADER, EM_VERTEX), fs = make(gl.FRAGMENT_SHADER, fragmentSource);
  const p = gl.createProgram();
  if (!vs || !fs || !p) return null;
  gl.attachShader(p, vs); gl.attachShader(p, fs);
  ['aPosition', 'aRest', 'aStrain', 'aDent'].forEach((n, i) => gl.bindAttribLocation(p, i, n));
  gl.linkProgram(p); gl.deleteShader(vs); gl.deleteShader(fs);
  if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
  gl.deleteProgram(p); return null;
}

function emDistance1d(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}

function emDistanceField(grid, width, height) {
  const n = Math.max(width, height);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
    emDistance1d(f, height, d, v, z);
    for (let y = 0; y < height; y++) grid[y * width + x] = d[y];
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) f[x] = grid[y * width + x];
    emDistance1d(f, width, d, v, z);
    for (let x = 0; x < width; x++) grid[y * width + x] = Math.sqrt(d[x]);
  }
  return grid;
}

function emNearestLabels(labels, width, height) {
  const far = 1e20;
  const column = new Float64Array(width * height), site = new Int32Array(width * height);
  for (let x = 0; x < width; x++) {
    let last = -1;
    for (let y = 0; y < height; y++) {
      const i = y * width + x;
      if (labels[i]) last = y;
      site[i] = last;
      column[i] = last >= 0 ? (y - last) * (y - last) : far;
    }
    last = -1;
    for (let y = height - 1; y >= 0; y--) {
      const i = y * width + x;
      if (labels[i]) last = y;
      if (last >= 0 && (last - y) * (last - y) < column[i]) { column[i] = (last - y) * (last - y); site[i] = last; }
    }
  }
  const out = new Float32Array(width * height);
  const f = new Float64Array(width), v = new Int32Array(width), z = new Float64Array(width + 1);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) f[x] = column[y * width + x];
    let k = 0; v[0] = 0; z[0] = -Infinity; z[1] = Infinity;
    for (let q = 1; q < width; q++) {
      let cut = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (cut <= z[k]) { k--; cut = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = cut; z[k + 1] = Infinity;
    }
    k = 0;
    for (let x = 0; x < width; x++) {
      while (z[k + 1] < x) k++;
      const sx = v[k], sy = site[y * width + sx];
      out[y * width + x] = sy >= 0 ? labels[sy * width + sx] : 0;
    }
  }
  return out;
}

function emInflateField(mask, width, height) {
  const levels = [{ width, height, mask }];
  while (Math.max(levels[levels.length - 1].width, levels[levels.length - 1].height) > 48) {
    const prev = levels[levels.length - 1];
    const w = Math.ceil(prev.width / 2), h = Math.ceil(prev.height / 2);
    const next = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0, count = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const sx = x * 2 + dx, sy = y * 2 + dy;
        if (sx < prev.width && sy < prev.height) { sum += prev.mask[sy * prev.width + sx]; count++; }
      }
      next[y * w + x] = sum / count;
    }
    levels.push({ width: w, height: h, mask: next });
  }
  let solution = null;
  for (let level = levels.length - 1; level >= 0; level--) {
    const { width: w, height: h, mask: m } = levels[level];
    const current = new Float32Array(w * h);
    if (solution) {
      const pw = levels[level + 1].width, ph = levels[level + 1].height;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const fx = emClamp((x + 0.5) / 2 - 0.5, 0, pw - 1), fy = emClamp((y + 0.5) / 2 - 0.5, 0, ph - 1);
        const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(pw - 1, x0 + 1), y1 = Math.min(ph - 1, y0 + 1);
        const tx = fx - x0, ty = fy - y0;
        const top = solution[y0 * pw + x0] * (1 - tx) + solution[y0 * pw + x1] * tx;
        const bottom = solution[y1 * pw + x0] * (1 - tx) + solution[y1 * pw + x1] * tx;
        current[y * w + x] = top * (1 - ty) + bottom * ty;
      }
    }
    const source = 4 ** level;
    const iterations = level === levels.length - 1 ? 300 : 60;
    for (let it = 0; it < iterations; it++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (m[i] < 0.5) { current[i] = 0; continue; }
      const l = x > 0 ? current[i - 1] : 0, r = x < w - 1 ? current[i + 1] : 0;
      const u = y > 0 ? current[i - w] : 0, d = y < h - 1 ? current[i + w] : 0;
      current[i] += ((l + r + u + d + source) * 0.25 - current[i]) * 1.85;
    }
    solution = current;
  }
  return solution;
}

function emBlur(source, width, height, radius) {
  const r = Math.max(1, Math.round(radius)), sigma = r / 2.5, kernel = [];
  let total = 0;
  for (let i = -r; i <= r; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); kernel.push(w); total += w; }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= total;
  const temp = new Float32Array(width * height), out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += source[y * width + emClamp(x + i, 0, width - 1)] * kernel[i + r];
    temp[y * width + x] = sum;
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += temp[emClamp(y + i, 0, height - 1) * width + x] * kernel[i + r];
    out[y * width + x] = sum;
  }
  return out;
}

function elasticMesh(container, opts = {}) {
  const s = {
    text: String(opts.text ?? 'Squish'),
    fontFamily: opts.fontFamily || 'system-ui, sans-serif',
    fontWeight: opts.fontWeight ?? 900,
    color: opts.color || '#3b5bff',
    inflate: emClamp(opts.inflate ?? 1, 0.1, 3),
    stiffness: emClamp(opts.stiffness ?? 0.5, 0, 1),
    wobble: emClamp(opts.wobble ?? 0.6, 0, 1),
    grabRadius: emClamp(opts.grabRadius ?? 70, 10, 400),
    stretch: emClamp(opts.stretch ?? 0.5, 0, 1),
    press: emClamp(opts.press ?? 0.5, 0, 1),
    shadow: emClamp(opts.shadow ?? 0.5, 0, 1),
    intro: opts.intro ?? true,
    stripeWords: opts.stripeWords ?? 0, // cuántas palabras del principio llevan rayas (0 = todo el texto)
    stripe: opts.stripes ? (opts.stripeWidth ?? 40) : 0, // ancho de las rayas en px (0 = color liso)
  };
  const MAX_FIELD = 720, MAX_NODES = 5200, STEP = 1 / 480;

  const canvas = document.createElement('canvas');
  canvas.className = 'elastic-mesh-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  const surfaceProgram = emLink(gl, EM_SURFACE), shadowProgram = emLink(gl, EM_SHADOW);
  if (!surfaceProgram || !shadowProgram) return null;
  container.classList.add('elastic-mesh');
  container.setAttribute('role', 'img');
  container.setAttribute('aria-label', s.text);
  container.append(canvas);

  const locate = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
  const surface = locate(surfaceProgram, ['uViewport', 'uOffset', 'uField', 'uSlope', 'uColor', 'uInflate', 'uSize', 'uStripe', 'uSplit', 'uTurn', 'uClock', 'uParts']);
  const shade = locate(shadowProgram, ['uViewport', 'uOffset', 'uField', 'uShadowColor', 'uShadow', 'uClock', 'uParts']);

  const fieldTexture = gl.createTexture(), slopeTexture = gl.createTexture();
  for (const t of [fieldTexture, slopeTexture]) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
  const vao = gl.createVertexArray(), restBuffer = gl.createBuffer(), dynamicBuffer = gl.createBuffer(), indexBuffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, restBuffer);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, dynamicBuffer);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 36, 0);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 36, 8);
  gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 36, 24);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bindVertexArray(null);

  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const partData = new Float32Array(256);
  const turnMatrix = new Float32Array(9);
  const mesh = {
    cols: 0, rows: 0, spacing: 1, count: 0, indices: 0, width: 1, height: 1, activeCount: 0, indexType: gl.UNSIGNED_SHORT,
    restX: null, restY: null, x: null, y: null, vx: null, vy: null, dent: null, dentV: null,
    grip: new Float32Array(0), gripX: null, gripY: null, active: null, neighbors: null, dynamic: null,
    anchorX: new Float32Array(0), anchorY: new Float32Array(0),
  };
  const state = {
    width: 1, height: 1, ready: false, fieldWidth: 1, fieldHeight: 1, fieldScale: 1, sdf: new Float32Array(0),
    clock: s.intro && !reduce ? 0 : 10, color: [0.31, 0.42, 1],
    pointer: { x: 0, y: 0, inside: false, down: false, startX: 0, startY: 0, startTime: 0, dragging: false },
    hover: { x: 0, y: 0, vx: 0, vy: 0, power: 0 }, turn: { x: 0, y: 0, vx: 0, vy: 0 },
    accumulator: 0, buildToken: 0, split: 2,
  };
  let raf = 0, last = 0, visible = true, alive = true, resizeTimer = 0, resizePending = false;

  // color CSS -> rgb
  probe.fillStyle = '#000'; probe.fillStyle = s.color; probe.fillRect(0, 0, 1, 1);
  { const [r, g, b] = probe.getImageData(0, 0, 1, 1).data; state.color = [r / 255, g / 255, b / 255]; }

  const sampleSdf = (px, py) => {
    const fx = emClamp(Math.round(px * state.fieldScale), 0, state.fieldWidth - 1);
    const fy = emClamp(Math.round(py * state.fieldScale), 0, state.fieldHeight - 1);
    return state.sdf[fy * state.fieldWidth + fx] || -1e6;
  };

  const writeDynamic = () => {
    const { cols, rows, x, y, dent, dynamic, spacing } = mesh;
    const sx = mesh.width / Math.max(1, cols - 1), sy = mesh.height / Math.max(1, rows - 1);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const l = i > 0 ? k - 1 : k, r = i < cols - 1 ? k + 1 : k, u = j > 0 ? k - cols : k, d = j < rows - 1 ? k + cols : k;
      const spanX = (r - l) * sx || spacing, spanY = ((d - u) / cols) * sy || spacing, o = k * 9;
      dynamic[o] = x[k]; dynamic[o + 1] = y[k];
      dynamic[o + 2] = (x[r] - x[l]) / spanX; dynamic[o + 3] = (y[r] - y[l]) / spanX;
      dynamic[o + 4] = (x[d] - x[u]) / spanY; dynamic[o + 5] = (y[d] - y[u]) / spanY;
      dynamic[o + 6] = dent[k]; dynamic[o + 7] = (dent[r] - dent[l]) / spanX; dynamic[o + 8] = (dent[d] - dent[u]) / spanY;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, dynamicBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, dynamic, gl.DYNAMIC_DRAW);
  };

  const buildMesh = () => {
    const { width, height } = state;
    const spacing = Math.max(7, Math.sqrt((width * height) / MAX_NODES));
    const cols = Math.ceil(width / spacing) + 1, rows = Math.ceil(height / spacing) + 1, count = cols * rows;
    const sx = width / (cols - 1), sy = height / (rows - 1);
    Object.assign(mesh, { cols, rows, width, height, spacing: (sx + sy) / 2, count });
    for (const key of ['restX', 'restY', 'x', 'y', 'vx', 'vy', 'dent', 'dentV', 'grip', 'gripX', 'gripY']) mesh[key] = new Float32Array(count);
    mesh.active = new Uint8Array(count);
    mesh.dynamic = new Float32Array(count * 9);
    const rest = new Float32Array(count * 2), reach = -2.5 * mesh.spacing;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i, px = i * sx, py = j * sy;
      mesh.restX[k] = px; mesh.restY[k] = py; mesh.x[k] = px; mesh.y[k] = py;
      rest[k * 2] = px / width; rest[k * 2 + 1] = py / height;
      mesh.active[k] = state.ready && sampleSdf(px, py) > reach ? 1 : 0;
    }
    const neighbors = new Int32Array(count * 8).fill(-1);
    const offsets = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      if (!mesh.active[k]) continue;
      offsets.forEach(([di, dj], n) => {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) return;
        const nk = nj * cols + ni;
        if (mesh.active[nk]) neighbors[k * 8 + n] = nk;
      });
    }
    mesh.neighbors = neighbors;
    mesh.activeCount = mesh.active.reduce((t, f) => t + f, 0);
    const margin = -(Math.min(width, height) * 0.14 + mesh.spacing * 3);
    const near = new Uint8Array(count);
    for (let k = 0; k < count; k++) near[k] = state.ready && sampleSdf(mesh.restX[k], mesh.restY[k]) > margin ? 1 : 0;
    const quads = [];
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i, b = a + 1, c = a + cols, d = c + 1;
      if (near[a] || near[b] || near[c] || near[d]) quads.push(a, c, b, b, c, d);
    }
    const indexData = count > 65535 ? new Uint32Array(quads) : new Uint16Array(quads);
    mesh.indexType = count > 65535 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    mesh.indices = quads.length;
    gl.bindBuffer(gl.ARRAY_BUFFER, restBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, rest, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexData, gl.STATIC_DRAW);
    writeDynamic();
  };

  const rasterize = async () => {
    const token = ++state.buildToken;
    const { width, height } = state;
    const scale = Math.min(1, MAX_FIELD / Math.max(width, height));
    const fw = Math.max(8, Math.round(width * scale)), fh = Math.max(8, Math.round(height * scale));
    const c2 = document.createElement('canvas');
    c2.width = fw; c2.height = fh;
    const ctx = c2.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    const family = s.fontFamily, weight = s.fontWeight;
    if (document.fonts) await document.fonts.load(`${weight} 100px ${family}`).catch(() => null);
    if (token !== state.buildToken) return;
    const lines = s.text.split('\n');
    ctx.font = `${weight} 100px ${family}`;
    let widest = 1, ascent = 0, descent = 0;
    for (const line of lines) {
      const m = ctx.measureText(line || ' ');
      widest = Math.max(widest, m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
      ascent = Math.max(ascent, m.actualBoundingBoxAscent);
      descent = Math.max(descent, m.actualBoundingBoxDescent);
    }
    const lineHeight = 100 * 1.02, blockHeight = ascent + descent + lineHeight * (lines.length - 1);
    const size = Math.min((fw * 0.8) / widest, (fh * 0.7) / blockHeight) * 100;
    ctx.font = `${weight} ${size}px ${family}`;
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    const k0 = size / 100, top = (fh - blockHeight * k0) / 2 + ascent * k0;
    lines.forEach((line, index) => {
      const m = ctx.measureText(line || ' ');
      ctx.fillText(line, fw / 2 + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, top + index * lineHeight * k0);
    });

    // Dónde termina la parte con rayas (en coordenadas 0..1 del texto)
    let split = 2;
    if (s.stripeWords > 0 && lines.length === 1) {
      const words = lines[0].split(' ');
      if (s.stripeWords < words.length) {
        const m0 = ctx.measureText(lines[0]);
        const x0 = fw / 2 + (m0.actualBoundingBoxLeft - m0.actualBoundingBoxRight) / 2 - m0.width / 2;
        const prefix = ctx.measureText(words.slice(0, s.stripeWords).join(' ')).width;
        split = (x0 + prefix + ctx.measureText(' ').width / 2) / fw;
      }
    }
    state.split = split;
    const pixels = ctx.getImageData(0, 0, fw, fh).data, count = fw * fh;
    const mask = new Float32Array(count), inside = new Float64Array(count), outside = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const a = pixels[i * 4 + 3] / 255;
      mask[i] = a; inside[i] = a > 0.5 ? 1e10 : 0; outside[i] = a > 0.5 ? 0 : 1e10;
    }
    emDistanceField(inside, fw, fh); emDistanceField(outside, fw, fh);
    const binary = new Float32Array(count), signed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      binary[i] = mask[i] > 0.5 ? 1 : 0;
      signed[i] = mask[i] > 0.02 && mask[i] < 0.98 ? mask[i] - 0.5 : inside[i] > 0 ? inside[i] - 0.5 : 0.5 - outside[i];
    }
    const labels = new Int32Array(count), parts = [], queue = new Int32Array(count);
    for (let start = 0; start < count; start++) {
      if (!binary[start] || labels[start]) continue;
      const id = parts.length + 1;
      let head = 0, tail = 0, sumX = 0, sumY = 0, minX = Infinity;
      queue[tail++] = start; labels[start] = id;
      while (head < tail) {
        const i = queue[head++], x = i % fw, y = (i - x) / fw;
        sumX += x; sumY += y; if (x < minX) minX = x;
        if (x > 0 && binary[i - 1] && !labels[i - 1]) { labels[i - 1] = id; queue[tail++] = i - 1; }
        if (x < fw - 1 && binary[i + 1] && !labels[i + 1]) { labels[i + 1] = id; queue[tail++] = i + 1; }
        if (y > 0 && binary[i - fw] && !labels[i - fw]) { labels[i - fw] = id; queue[tail++] = i - fw; }
        if (y < fh - 1 && binary[i + fw] && !labels[i + fw]) { labels[i + fw] = id; queue[tail++] = i + fw; }
      }
      parts.push({ x: sumX / tail / scale, y: sumY / tail / scale, left: minX, delay: 0 });
    }
    const order = [...parts].sort((a, b) => a.left - b.left);
    const gap = order.length > 1 ? Math.min(0.07, 0.5 / (order.length - 1)) : 0;
    order.forEach((p, rank) => { p.delay = rank * gap; });
    const owners = parts.length <= 64 ? emNearestLabels(labels, fw, fh) : new Float32Array(count);
    const solution = emBlur(emInflateField(binary, fw, fh), fw, fh, 2);
    const edges = emBlur(signed, fw, fh, 2);
    const shadowMask = emBlur(binary, fw, fh, Math.max(4, Math.min(fw, fh) * 0.045));
    const field = new Float32Array(count * 4), sdf = new Float32Array(count), heights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const distance = edges[i] / scale;
      sdf[i] = distance;
      heights[i] = Math.sqrt(Math.max(0, 2 * solution[i])) / scale;
      field[i * 4] = heights[i]; field[i * 4 + 1] = distance; field[i * 4 + 2] = shadowMask[i]; field[i * 4 + 3] = owners[i];
    }
    const slopes = new Float32Array(count * 2);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const i = y * fw + x;
      let gx = (heights[y * fw + Math.min(fw - 1, x + 1)] - heights[y * fw + Math.max(0, x - 1)]) * 0.5 * scale;
      let gy = (heights[Math.min(fh - 1, y + 1) * fw + x] - heights[Math.max(0, y - 1) * fw + x]) * 0.5 * scale;
      const steep = Math.hypot(gx, gy);
      if (steep > 7) { gx *= 7 / steep; gy *= 7 / steep; }
      slopes[i * 2] = gx; slopes[i * 2 + 1] = gy;
    }
    if (token !== state.buildToken) return;
    gl.bindTexture(gl.TEXTURE_2D, fieldTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, fw, fh, 0, gl.RGBA, gl.FLOAT, field);
    gl.bindTexture(gl.TEXTURE_2D, slopeTexture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, fw, fh, 0, gl.RG, gl.FLOAT, slopes);
    Object.assign(state, { fieldWidth: fw, fieldHeight: fh, fieldScale: scale, sdf });
    partData.fill(0);
    parts.slice(0, 64).forEach((p, index) => {
      partData[index * 4] = p.x / width; partData[index * 4 + 1] = p.y / height; partData[index * 4 + 2] = p.delay;
    });
    state.ready = true;
    buildMesh();
    wake();
  };

  const solve = (dt) => {
    const { count, x, y, vx, vy, restX, restY, dent, dentV, active, neighbors, grip, gripX, gripY, spacing } = mesh;
    const firm = 0.4 + s.stiffness * 1.2;
    const anchor = 350 * firm * firm;
    const couple = anchor * (52 / Math.sqrt(firm) / spacing) ** 2;
    const ratio = reduce ? 0.8 : 0.5 - s.wobble * 0.42;
    const damping = 2 * ratio * Math.sqrt(anchor);
    const dentAnchor = anchor * 1.4;
    const dentCouple = dentAnchor * (18 / spacing) ** 2;
    const dentDamping = 2 * (ratio + 0.06) * Math.sqrt(dentAnchor);
    const gripStiffness = anchor * 30, gripDamping = 1.2 * Math.sqrt(gripStiffness);
    const brush = state.pointer.dragging ? 0 : 10;
    const hover = state.hover;
    const pressRadius = s.grabRadius * 0.32, pressInv = 1 / (2 * pressRadius * pressRadius);
    const pressPower = hover.power * s.press, pressDepth = state.pointer.dragging ? 1.6 : 1;
    let energy = 0;
    for (let k = 0; k < count; k++) {
      if (!active[k]) continue;
      const ux = x[k] - restX[k], uy = y[k] - restY[k];
      let ax = -anchor * ux - damping * vx[k], ay = -anchor * uy - damping * vy[k];
      let ad = -dentAnchor * dent[k] - dentDamping * dentV[k];
      const base = k * 8;
      for (let n = 0; n < 8; n++) {
        const m = neighbors[base + n];
        if (m < 0) continue;
        const w = n < 4 ? 1 : 0.5;
        ax += couple * w * (x[m] - restX[m] - ux);
        ay += couple * w * (y[m] - restY[m] - uy);
        ad += dentCouple * w * (dent[m] - dent[k]);
      }
      if (pressPower > 0.001) {
        const dx = x[k] - hover.x, dy = y[k] - hover.y;
        const falloff = Math.exp(-(dx * dx + dy * dy) * pressInv);
        ad += dentAnchor * 2.6 * pressDepth * pressPower * falloff;
        ax += (anchor * 0.3 * dx + brush * hover.vx) * pressPower * falloff;
        ay += (anchor * 0.3 * dy + brush * hover.vy) * pressPower * falloff;
      }
      if (grip[k] > 0) {
        ax += grip[k] * (gripStiffness * (gripX[k] - x[k]) - gripDamping * vx[k]);
        ay += grip[k] * (gripStiffness * (gripY[k] - y[k]) - gripDamping * vy[k]);
      }
      vx[k] += ax * dt; vy[k] += ay * dt; dentV[k] += ad * dt;
      energy += Math.abs(vx[k]) + Math.abs(vy[k]) + Math.abs(dentV[k]) * spacing;
    }
    for (let k = 0; k < count; k++) {
      if (!active[k]) continue;
      x[k] += vx[k] * dt; y[k] += vy[k] * dt;
      dent[k] = emClamp(dent[k] + dentV[k] * dt, -0.6, 0.85);
    }
    return energy;
  };

  const updateGrip = () => {
    const { pointer } = state, { count, grip, gripX, gripY } = mesh;
    if (!pointer.dragging) return;
    const limit = Math.max(20, Math.min(state.width, state.height) * (0.08 + s.stretch * 0.32));
    const dx = pointer.x - pointer.startX, dy = pointer.y - pointer.startY, length = Math.hypot(dx, dy);
    const eased = length > 0 ? (limit * Math.tanh(length / limit)) / length : 0;
    for (let k = 0; k < count; k++) {
      if (grip[k] <= 0) continue;
      gripX[k] = mesh.anchorX[k] + dx * eased; gripY[k] = mesh.anchorY[k] + dy * eased;
    }
  };

  const grab = (px, py) => {
    const { count, x, y, grip, active } = mesh;
    const radius = s.grabRadius * 0.3, inv = 1 / (2 * radius * radius);
    mesh.anchorX = new Float32Array(count); mesh.anchorY = new Float32Array(count);
    let total = 0;
    for (let k = 0; k < count; k++) {
      if (!active[k]) continue;
      const dx = x[k] - px, dy = y[k] - py, w = Math.exp(-(dx * dx + dy * dy) * inv);
      grip[k] = w > 0.03 ? w : 0;
      mesh.anchorX[k] = x[k]; mesh.anchorY[k] = y[k]; total += grip[k];
    }
    return total > 0;
  };

  const release = () => { mesh.grip.fill(0); state.pointer.dragging = false; };

  const poke = (px, py) => {
    const { count, x, y, vx, vy, dentV, active } = mesh;
    const inv = 1 / (2 * s.grabRadius * s.grabRadius), strength = 0.4 + s.press;
    for (let k = 0; k < count; k++) {
      if (!active[k]) continue;
      const dx = x[k] - px, dy = y[k] - py, f = Math.exp(-(dx * dx + dy * dy) * inv);
      dentV[k] += 9 * strength * f; vx[k] += dx * 9 * strength * f; vy[k] += dy * 9 * strength * f;
    }
  };

  const onSurface = (px, py) => {
    const { cols, rows, x, y, active, spacing } = mesh;
    let best = Infinity, bestK = -1;
    const range = Math.ceil(80 / spacing);
    const ci = emClamp(Math.round(px / (mesh.width / Math.max(1, cols - 1))), 0, cols - 1);
    const cj = emClamp(Math.round(py / (mesh.height / Math.max(1, rows - 1))), 0, rows - 1);
    for (let j = Math.max(0, cj - range); j <= Math.min(rows - 1, cj + range); j++)
      for (let i = Math.max(0, ci - range); i <= Math.min(cols - 1, ci + range); i++) {
        const k = j * cols + i;
        if (!active[k]) continue;
        const d = Math.hypot(x[k] - px, y[k] - py);
        if (d < best) { best = d; bestK = k; }
      }
    if (bestK < 0) return false;
    return sampleSdf(mesh.restX[bestK] + (px - x[bestK]), mesh.restY[bestK] + (py - y[bestK])) > -4;
  };

  const applyResize = () => {
    const width = Math.max(1, container.clientWidth), height = Math.max(1, container.clientHeight);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    if (width !== state.width || height !== state.height) {
      const first = !state.ready && !state.buildToken;
      state.width = width; state.height = height;
      window.clearTimeout(resizeTimer);
      if (first) rasterize(); else resizeTimer = window.setTimeout(rasterize, 160);
    }
  };
  const resize = () => { resizePending = true; wake(); };

  const render = () => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!state.ready || !mesh.indices) return;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fieldTexture);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, slopeTexture);
    if (s.shadow > 0) {
      gl.useProgram(shadowProgram);
      gl.uniform2f(shade.uViewport, mesh.width, mesh.height);
      const drop = Math.min(mesh.width, mesh.height) * 0.035 * s.inflate;
      gl.uniform2f(shade.uOffset, drop * 0.25, drop);
      gl.uniform1i(shade.uField, 0);
      gl.uniform3f(shade.uShadowColor, 0, 0, 0);
      gl.uniform1f(shade.uShadow, s.shadow * 0.7);
      gl.uniform1f(shade.uClock, state.clock);
      gl.uniform4fv(shade.uParts, partData);
      gl.drawElements(gl.TRIANGLES, mesh.indices, mesh.indexType, 0);
    }
    gl.useProgram(surfaceProgram);
    gl.uniform2f(surface.uViewport, mesh.width, mesh.height);
    gl.uniform2f(surface.uOffset, 0, 0);
    gl.uniform1i(surface.uField, 0);
    gl.uniform1i(surface.uSlope, 1);
    const cy = Math.cos(state.turn.x), sy = Math.sin(state.turn.x), cp = Math.cos(state.turn.y), sp = Math.sin(state.turn.y);
    turnMatrix.set([cy, sy * sp, -sy * cp, 0, cp, sp, sy, -cy * sp, cy * cp]);
    gl.uniformMatrix3fv(surface.uTurn, false, turnMatrix);
    gl.uniform3f(surface.uColor, state.color[0], state.color[1], state.color[2]);
    gl.uniform1f(surface.uInflate, s.inflate);
    gl.uniform2f(surface.uSize, mesh.width, mesh.height);
    gl.uniform1f(surface.uStripe, s.stripe);
    gl.uniform1f(surface.uSplit, state.split);
    gl.uniform1f(surface.uClock, state.clock);
    gl.uniform4fv(surface.uParts, partData);
    gl.drawElements(gl.TRIANGLES, mesh.indices, mesh.indexType, 0);
    gl.bindVertexArray(null);
  };

  const frame = (now) => {
    raf = 0;
    if (resizePending) { resizePending = false; applyResize(); }
    if (!alive || !visible || document.hidden) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    if (reduce || !s.intro) state.clock = 10;
    else if (state.ready && state.clock < 10) state.clock = state.clock + dt > 1.8 ? 10 : state.clock + dt;

    const hover = state.hover, pointer = state.pointer;
    const pressing = state.ready && (pointer.dragging || (pointer.inside && !pointer.down && onSurface(pointer.x, pointer.y)));
    const follow = 1 - Math.exp(-dt / 0.05);
    const nextX = hover.x + (pointer.x - hover.x) * follow, nextY = hover.y + (pointer.y - hover.y) * follow;
    const blend = 1 - Math.exp(-dt / 0.04);
    hover.vx += ((nextX - hover.x) / Math.max(dt, 0.001) - hover.vx) * blend;
    hover.vy += ((nextY - hover.y) / Math.max(dt, 0.001) - hover.vy) * blend;
    hover.x = nextX; hover.y = nextY;
    const goal = pressing ? 1 : 0;
    hover.power += (goal - hover.power) * (1 - Math.exp(-dt / (pressing ? 0.12 : 0.25)));

    const turn = state.turn;
    const aimX = pointer.inside && !reduce ? (pointer.x / Math.max(1, mesh.width) - 0.5) * 0.7 : 0;
    const aimY = pointer.inside && !reduce ? (pointer.y / Math.max(1, mesh.height) - 0.5) * 0.4 : 0;
    turn.vx += (28 * (aimX - turn.x) - 10 * turn.vx) * dt;
    turn.vy += (28 * (aimY - turn.y) - 10 * turn.vy) * dt;
    turn.x += turn.vx * dt; turn.y += turn.vy * dt;
    const turning = Math.abs(aimX - turn.x) > 0.0005 || Math.abs(aimY - turn.y) > 0.0005 || Math.abs(turn.vx) > 0.001 || Math.abs(turn.vy) > 0.001;

    let energy = 0;
    if (state.ready) {
      updateGrip();
      state.accumulator += dt;
      let steps = 0;
      while (state.accumulator >= STEP && steps < 40) { energy = solve(STEP); state.accumulator -= STEP; steps++; }
      if (steps === 40) state.accumulator = 0;
      writeDynamic();
    }
    render();
    const settling = !state.ready || state.clock < 10 || Math.abs(goal - hover.power) > 0.002 || turning ||
      Math.hypot(pointer.x - hover.x, pointer.y - hover.y) > 0.1 || pointer.dragging ||
      energy > 0.05 * Math.max(1, mesh.activeCount);
    if (settling) raf = requestAnimationFrame(frame); else last = 0;
  };
  function wake() { if (!raf && alive && visible && !document.hidden) raf = requestAnimationFrame(frame); }

  const locatePointer = (e) => {
    const rect = container.getBoundingClientRect(), p = state.pointer;
    p.x = e.clientX - rect.left; p.y = e.clientY - rect.top;
    p.inside = p.x >= 0 && p.y >= 0 && p.x <= rect.width && p.y <= rect.height;
  };
  const onPointerMove = (e) => { locatePointer(e); wake(); };
  const onPointerDown = (e) => {
    locatePointer(e);
    if (!state.ready || !onSurface(state.pointer.x, state.pointer.y)) return;
    const p = state.pointer;
    p.down = true; p.startX = p.x; p.startY = p.y; p.startTime = performance.now();
    p.dragging = grab(p.x, p.y);
    container.setPointerCapture?.(e.pointerId);
    wake();
  };
  const onPointerUp = (e) => {
    const p = state.pointer;
    if (!p.down) return;
    locatePointer(e);
    const moved = Math.hypot(p.x - p.startX, p.y - p.startY), quick = performance.now() - p.startTime < 260;
    release();
    if (moved < 8 && quick) poke(p.x, p.y);
    p.down = false;
    wake();
  };
  const onPointerLeave = () => { state.pointer.inside = false; wake(); };
  const onVisibility = () => { last = 0; wake(); };

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  const intersection = new IntersectionObserver((entries) => {
    visible = entries.some((en) => en.isIntersecting);
    if (visible) { last = 0; wake(); }
  });
  intersection.observe(container);
  container.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  container.addEventListener('pointerleave', onPointerLeave);
  document.addEventListener('visibilitychange', onVisibility);
  resize();

  return {
    destroy() {
      alive = false; state.buildToken++;
      cancelAnimationFrame(raf); window.clearTimeout(resizeTimer);
      resizeObserver.disconnect(); intersection.disconnect();
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      container.removeEventListener('pointerleave', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      gl.deleteBuffer(restBuffer); gl.deleteBuffer(dynamicBuffer); gl.deleteBuffer(indexBuffer);
      gl.deleteVertexArray(vao); gl.deleteTexture(fieldTexture); gl.deleteTexture(slopeTexture);
      gl.deleteProgram(surfaceProgram); gl.deleteProgram(shadowProgram);
      canvas.remove();
    },
  };
}

// ================= BOTONES GELATINA (categorías) =================
// JellyRadio en JavaScript puro (sin React ni motion).
// Uso: const inst = jellyRadio(contenedor, { items: [{ value, label }], onChange(valor, i) {} });
// Devuelve { select(i, { instant, silent }), chips, destroy() }
function jellyRadio(group, o = {}) {
  const cfg = { swell: 0.2, barge: 6, shrink: 0.05, jelly: 1, bounce: 0.25, stagger: 22, stiffness: 580, ...o };
  const list = (o.items || []).map((it) => (typeof it === 'string' ? { value: it, label: it } : it));
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  let at = Math.max(0, list.findIndex((it) => it.value === o.value));
  let widths = [];
  let raf = 0;
  let lastT = 0;

  group.classList.add('jelly-radio');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', o.ariaLabel || 'Opciones');
  group.replaceChildren();

  // Resorte: posición p, velocidad v, destino t
  const mk = (p) => ({ p, v: 0, t: p, k: 1, m: 1, c: 1, wait: 0, on: false });
  const jump = (s, p) => { s.p = p; s.t = p; s.v = 0; s.on = false; s.wait = 0; };
  const go = (s, t, k, m, bounce, delay) => {
    s.t = t; s.k = k; s.m = m; s.c = 2 * Math.sqrt(k * m) * (1 - bounce); s.wait = delay; s.on = true;
  };
  const mvs = list.map(() => ({ x: mk(0), sx: mk(1), sy: mk(1) }));

  const chips = list.map((it, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'jelly-radio__chip';
    b.setAttribute('role', 'radio');
    const skin = document.createElement('span');
    skin.className = 'jelly-radio__skin';
    const label = document.createElement('span');
    label.textContent = it.label;
    skin.append(label);
    b.append(skin);
    b.onclick = (e) => commit(i, e.detail === 0);
    b.onkeydown = (e) => onKey(e, i);
    group.append(b);
    return b;
  });

  function mark() {
    chips.forEach((b, i) => {
      b.setAttribute('aria-checked', String(i === at));
      b.dataset.on = String(i === at);
      b.tabIndex = i === at ? 0 : -1;
    });
  }

  function paint() {
    mvs.forEach((mv, i) => {
      chips[i].style.transform = `translateX(${mv.x.p}px) scale(${mv.sx.p}, ${mv.sy.p})`;
    });
  }

  function tick(now) {
    raf = 0;
    const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 1 / 60;
    lastT = now;
    let busy = false;
    for (const mv of mvs) {
      for (const s of [mv.x, mv.sx, mv.sy]) {
        if (!s.on) continue;
        if (s.wait > 0) { s.wait -= dt; busy = true; continue; }
        let rem = dt;
        while (rem > 0) {
          const h = Math.min(rem, 1 / 240);
          s.v += ((-s.k * (s.p - s.t) - s.c * s.v) / s.m) * h;
          s.p += s.v * h;
          rem -= h;
        }
        if (Math.abs(s.v) < 0.01 && Math.abs(s.p - s.t) < 0.001) { s.p = s.t; s.v = 0; s.on = false; }
        else busy = true;
      }
    }
    paint();
    if (busy) raf = requestAnimationFrame(tick);
    else lastT = 0;
  }
  const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };

  function apply(sel, instant) {
    const rtl = getComputedStyle(group).direction === 'rtl';
    const push = ((widths[sel] ?? 0) * cfg.swell) / 2 + cfg.barge;
    for (let i = 0; i < list.length; i++) {
      const mv = mvs[i];
      const far = Math.abs(i - sel);
      const dir = Math.sign(i - sel) * (rtl ? -1 : 1);
      const x = dir * push * (far < 2 ? 1 : 0.72);
      const s = i === sel ? 1 + cfg.swell : 1 - cfg.shrink / far;
      if (instant || reduce) { jump(mv.x, x); jump(mv.sx, s); jump(mv.sy, s); continue; }
      const k = cfg.stiffness * (1 - 0.12 * Math.min(far, 3));
      const inFlight = mv.x.on || mv.sx.on || mv.sy.on;
      const delay = inFlight ? 0 : (far * cfg.stagger) / 1000;
      const j = cfg.jelly;
      go(mv.x, x, k, 0.9, cfg.bounce, delay);
      go(mv.sx, s, k * (1 + 0.24 * j), 0.9 - 0.1 * j, Math.min(0.85, cfg.bounce + 0.3 * j), delay);
      go(mv.sy, s, k * (1 - 0.14 * j), 0.9 + 0.05 * j, cfg.bounce, delay + 0.032 * j);
    }
    paint();
    wake();
  }

  function select(i, opts = {}) {
    if (i === at || !list[i]) return;
    at = i;
    mark();
    apply(i, opts.instant);
    if (!opts.silent) o.onChange?.(list[i].value, i);
  }
  function commit(i, instant) { select(i, { instant }); }

  function onKey(e, i) {
    const n = list.length;
    let next = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    else if (e.key === ' ' || e.key === 'Enter') next = i;
    if (next === null) return;
    e.preventDefault();
    commit(next, false);
    chips[next].focus();
  }

  const settle = () => {
    widths = chips.map((b) => b.offsetWidth);
    apply(at, true);
  };
  mark();
  const observer = new ResizeObserver(settle);
  observer.observe(group);
  document.fonts?.ready.then(settle);

  return {
    chips,
    select,
    destroy() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      group.replaceChildren();
    },
  };
}

// ================= CINTA DE TEXTO EN BUCLE (frase de la cafetería) =================
// textLoop(contenedor, { text, ribbonColor, shape, ... }) devuelve { destroy() }
let textLoopCount = 0;
function textLoop(root, o = {}) {
  const VW = 1200, VH = 520, CX = VW / 2, CY = VH / 2;
  const cfg = {
    text: 'Texto', shape: 'wave', speed: 90, direction: 'forward', separator: '✦', curviness: 90, tilt: 0,
    fontSize: 46, fontWeight: 800, letterSpacing: 2, uppercase: true, color: null, ribbon: true,
    ribbonColor: '#5227FF', ribbonWidth: 86, pauseOnHover: true, draggable: false, view: [0, 0, VW, VH], fluid: false, ...o,
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const wrap = (v, n) => ((v % n) + n) % n;
  const room = Math.max(20, CY - Math.max(0, cfg.ribbonWidth) / 2 - 6);
  const c = Math.max(0, cfg.curviness);

  const buildPath = () => {
    switch (cfg.shape) {
      case 'circle': {
        const r = Math.min(90 + c * 0.95, room);
        return `M ${CX - r} ${CY} A ${r} ${r} 0 1 1 ${CX + r} ${CY} A ${r} ${r} 0 1 1 ${CX - r} ${CY} Z`;
      }
      case 'infinity': {
        const r = 150 + c * 1.4, h = Math.min(60 + c * 0.95, room);
        return `M ${CX} ${CY} C ${CX + r * 0.55} ${CY - h} ${CX + r} ${CY - h} ${CX + r} ${CY} C ${CX + r} ${CY + h} ${CX + r * 0.55} ${CY + h} ${CX} ${CY} C ${CX - r * 0.55} ${CY - h} ${CX - r} ${CY - h} ${CX - r} ${CY} C ${CX - r} ${CY + h} ${CX - r * 0.55} ${CY + h} ${CX} ${CY} Z`;
      }
      case 'arch': {
        const rise = Math.min(120 + c * 1.1, room * 2);
        return `M 120 ${CY + rise / 2} Q ${CX} ${CY - rise * 1.5} ${VW - 120} ${CY + rise / 2}`;
      }
      case 'line':
        return `M -320 ${CY} L ${VW + 320} ${CY}`;
      default: {
        const a = Math.min(c * 2.2, room * 2);
        return `M -320 ${CY} Q -160 ${CY - a} 0 ${CY} T 320 ${CY} T 640 ${CY} T 960 ${CY} T 1280 ${CY} T ${VW + 320} ${CY}`;
      }
    }
  };

  // Color de texto legible sobre la cinta
  const inkOn = (hex) => {
    const m = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(String(hex).trim());
    if (!m) return '#fff';
    const h = m[1].length === 3 ? m[1].replace(/./g, (x) => x + x) : m[1];
    const [r, g, b] = [0, 2, 4].map((i) => {
      const v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2 ? '#120f17' : '#fff';
  };

  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, attrs = {}, ...kids) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    e.append(...kids);
    return e;
  };

  const id = 'text-loop-' + ++textLoopCount;
  const unit = (cfg.uppercase ? String(cfg.text).toUpperCase() : String(cfg.text)) +
    (cfg.separator ? `\u00A0${cfg.separator}\u00A0` : '\u00A0\u00A0\u00A0');
  const fill = cfg.color || (cfg.ribbon ? inkOn(cfg.ribbonColor) : 'currentColor');
  const font = `font-size:${cfg.fontSize}px;font-weight:${cfg.fontWeight};letter-spacing:${cfg.letterSpacing}px`;

  const svg = sv('svg', { class: 'text-loop-svg', viewBox: cfg.view.join(' '), preserveAspectRatio: 'xMidYMid meet', role: 'img', 'aria-label': cfg.text });
  const g = sv('g', cfg.tilt ? { transform: `rotate(${cfg.tilt} ${CX} ${CY})` } : {});
  const pathEl = sv('path', {
    id, d: buildPath(), fill: 'none', stroke: cfg.ribbon ? cfg.ribbonColor : 'none',
    'stroke-width': cfg.ribbon ? cfg.ribbonWidth : 0, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  });
  const measure = sv('text', { class: 'text-loop-measure', style: font, 'aria-hidden': 'true' }, unit);
  const makeText = () => {
    const tp = sv('textPath', { href: '#' + id, startOffset: 0 });
    const t = sv('text', { class: 'text-loop-text', style: font, fill, 'dominant-baseline': 'central', 'aria-hidden': 'true', lengthAdjust: 'spacing' }, tp);
    return { t, tp };
  };
  const head = makeText(), tail = makeText();
  g.append(pathEl, head.t, tail.t);
  svg.append(measure, g);
  root.classList.add('text-loop');
  if (cfg.draggable) root.classList.add('text-loop--draggable');
  root.append(svg);

  let length = 0, travel = 0, fling = 0, hover = 1, hoverGoal = 1;
  let running = false, raf = 0, last = 0, dead = false, dragging = false, pointerId = null;
  let lastX = 0, lastY = 0, lastT = 0, velocity = 0;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const sign = cfg.direction === 'reverse' ? -1 : 1;
  const base = reduced ? 0 : Math.max(0, cfg.speed) * sign;
  const angle = (cfg.tilt * Math.PI) / 180;

  const apply = () => {
    if (!length) return;
    const offset = wrap(travel, length);
    head.tp.setAttribute('startOffset', offset);
    tail.tp.setAttribute('startOffset', offset - length);
  };

  const measureAll = () => {
    if (dead) return;
    let len = 0, uw = 0;
    try { len = pathEl.getTotalLength(); uw = measure.getComputedTextLength(); } catch (e) { return; }
    if (!len) return;
    length = len;
    const reps = uw > 0 ? Math.max(1, Math.round(len / uw)) : 1;
    const txt = unit.repeat(reps);
    for (const x of [head, tail]) { x.tp.textContent = txt; x.t.setAttribute('textLength', len); }
    apply();
  };
  // Modo fluido: la cinta ocupa todo el ancho y sale por los dos bordes de la pantalla
  const layout = () => {
    if (!cfg.fluid) return;
    const W = Math.max(200, root.clientWidth), H = Math.max(60, root.clientHeight);
    cfg.view = [0, 0, W, H];
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const cy = H / 2;
    let d = `M -320 ${cy} Q -160 ${cy - c} 0 ${cy}`;
    for (let x = 320; x < W + 640; x += 320) d += ` T ${x} ${cy}`;
    pathEl.setAttribute('d', d);
    measureAll();
  };
  layout();
  measureAll();
  document.fonts?.ready.then(measureAll).catch(() => {});
  const sizeObserver = cfg.fluid ? new ResizeObserver(layout) : null;
  sizeObserver?.observe(root);

  const tick = (now) => {
    raf = 0;
    if (!running) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    last = now;
    if (!dragging) {
      fling *= Math.exp(-dt / 0.55);
      hover += (hoverGoal - hover) * (1 - Math.exp(-dt / (hoverGoal ? 0.35 : 0.22)));
      const v = base * hover + fling;
      if (Math.abs(v) > 0.01) { travel += v * dt; apply(); }
    }
    raf = requestAnimationFrame(tick);
  };
  const start = () => { if (running || reduced) return; running = true; last = 0; raf = requestAnimationFrame(tick); };
  const stop = () => { running = false; cancelAnimationFrame(raf); raf = 0; };

  const onEnter = (e) => { if (e.pointerType !== 'touch') hoverGoal = 0; };
  const onLeave = () => { hoverGoal = 1; };
  const onDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragging = true; pointerId = e.pointerId;
    root.setPointerCapture?.(e.pointerId);
    lastX = e.clientX; lastY = e.clientY; lastT = performance.now();
    velocity = base * hover + fling;
    root.style.cursor = 'grabbing';
  };
  const onMove = (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    const now = performance.now();
    const scale = cfg.view[2] / (svg.getBoundingClientRect().width || cfg.view[2]);
    const delta = ((e.clientX - lastX) * Math.cos(angle) + (e.clientY - lastY) * Math.sin(angle)) * scale;
    travel += delta; apply();
    velocity = velocity * 0.6 + (delta / (Math.max(1, now - lastT) / 1000)) * 0.4;
    lastX = e.clientX; lastY = e.clientY; lastT = now;
  };
  const onUp = (e) => {
    if (!dragging || e.pointerId !== pointerId) return;
    dragging = false; pointerId = null; root.style.cursor = '';
    if (reduced) return;
    const release = performance.now() - lastT > 90 ? 0 : clamp(velocity, -2600, 2600);
    fling = release - base * hover;
  };

  if (cfg.pauseOnHover) { root.addEventListener('pointerenter', onEnter); root.addEventListener('pointerleave', onLeave); }
  if (cfg.draggable) {
    root.addEventListener('pointerdown', onDown); root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp); root.addEventListener('pointercancel', onUp);
  }
  const observer = new IntersectionObserver(([en]) => (en.isIntersecting ? start() : stop()));
  observer.observe(root);

  return {
    destroy() {
      dead = true; stop(); observer.disconnect(); sizeObserver?.disconnect();
      root.removeEventListener('pointerenter', onEnter); root.removeEventListener('pointerleave', onLeave);
      root.removeEventListener('pointerdown', onDown); root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerup', onUp); root.removeEventListener('pointercancel', onUp);
      root.style.cursor = '';
      svg.remove();
    },
  };
}

let loopInst = null;
function mountLoop() {
  if (loopInst) loopInst.destroy();
  loopInst = null;
  const box = document.querySelector('.loop');
  if (!box) return;
  loopInst = textLoop(box, {
    text: S.tagline, ribbonColor: '#f26b21', shape: 'wave', curviness: 40, ribbonWidth: 58,
    fontSize: 32, speed: 70, letterSpacing: 2, draggable: true, fluid: true,
  });
}

// ================= CARTA Y PANEL DE EDICIÓN =================
// ===== DATOS DE LA CARTA =====
// Para cambiar productos o precios a mano, editá este bloque.
// "off: true" oculta el producto (sin stock). "img" es la ruta de la foto, por ejemplo "imagenes/espresso.jpg".
const MENU = {
  name: "Mur Café",
  tagline: "tu shot de buenas vibras :)",
  hours: [
    "Lunes a viernes de 7:30 a 19:30 hs",
    "Sábados de 9 a 19:30 hs",
    "Domingos de 15:30 a 19:30 hs",
  ],
  // Horarios en minutos desde las 00:00 (días: 0 = domingo ... 6 = sábado)
  hoursRules: [{days:[1,2,3,4,5],from:450,to:1170},{days:[6],from:540,to:1170},{days:[0],from:930,to:1170}],
  logo: "imagenes/logo.png",
  logoVideo: "imagenes/logo.mp4", // animación del logo (si no existe, se ve solo el logo.png)
  // Ubicación e Instagram (sección "Encontranos")
  location: {
    address: "", // COMPLETAR: dirección exacta del local, por ejemplo "Calle 12 n.º 345, La Plata". Se muestra escrita y el mapa la usa.
    mapQuery: "Mur Café, Plaza Rocha, La Plata, Buenos Aires", // lo que busca el mapa si no hay dirección (confirmar que marque el local)
    mapsUrl: "https://maps.app.goo.gl/peiFvMutvJuM3KS17", // link de Google Maps (el de la bio de Instagram)
  },
  instagram: {
    user: "mur.cafee",
    url: "https://www.instagram.com/mur.cafee/",
    // Última publicación cargada a mano: guardá la imagen en la carpeta "imagenes" y completá estos datos.
    // "url" es el link de la publicación (vacío = abre el perfil), "date" la fecha, por ejemplo "2026-12-18".
    latest: { img: "imagenes/ultimo-post.jpg", url: "https://www.instagram.com/p/DgTL04XvT8Q/", caption: "", date: "", video: false },
    // Opcional, solo si el dueño conecta la cuenta: link de Behold para que se actualice sola.
    feedUrl: "",
  },
  cats: [
    { id: "cafe", name: "Café", items: [
      { id: "a1", n: "Espresso", d: "", p: 2200, off: false, img: "" },
      { id: "a2", n: "Cortado", d: "Espresso con un toque de leche caliente.", p: 2500, off: false, img: "" },
      { id: "a3", n: "Latte", d: "Espresso con leche vaporizada.", p: 3200, off: false, img: "" },
      { id: "a4", n: "Iced Ferrero Rocher", d: "Café frío con avellanas y chocolate.", p: 4800, off: false, img: "" },
    ]},
    { id: "waffles", name: "Waffles", items: [
      { id: "b1", n: "Bubble Waffle El Argentino", d: "Dulce de leche y chocolinas trituradas.", p: 6500, off: false, img: "" },
      { id: "b2", n: "Bubble Waffle de chocolate", d: "Con chocolate en barra y topping.", p: 6500, off: false, img: "" },
    ]},
    { id: "pan", name: "Panadería", items: [
      { id: "c1", n: "Medialuna", d: "", p: 1500, off: false, img: "" },
      { id: "c2", n: "Croissant de manteca", d: "Hojaldrado, recién horneado.", p: 3000, off: false, img: "" },
    ]},
    { id: "promos", name: "Promos", items: [
      { id: "d1", n: "Café + waffle", d: "Un café a elección con un waffle.", p: 13000, off: false, img: "" },
    ]},
  ],
};

// ===== ESTADO =====
const KEY = "mur-cafe-menu";
const ADMIN = new URLSearchParams(location.search).has("admin");
let S = structuredClone(MENU);
if (ADMIN) {
  try { const saved = localStorage.getItem(KEY); if (saved) S = JSON.parse(saved); } catch (e) {}
}

// ===== UTILIDADES =====
const $ = (s) => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 8);
const money = (n) => "$ " + Number(n || 0).toLocaleString("es-AR");

function el(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e[k] = v;
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}

// ===== VISTA PÚBLICA =====
// Logo: al entrar se reproduce el video dentro del círculo y al terminar se queda el último frame.
// El logo.png se ve solo mientras el video carga (o si no se puede reproducir). Al tocar el logo se repite. El video va en "logoVideo" (dentro de MENU).
let logoAutoPlayed = false;
function logoBox() {
  const img = el('img', { src: S.logo, alt: 'Logo de ' + S.name });
  if (!S.logoVideo) return el('div', { class: 'logo' }, img);
  const video = el('video', { src: S.logoVideo, muted: true, playsInline: true, preload: 'auto', 'aria-hidden': 'true' });
  const box = el('button', { class: 'logo', type: 'button', 'aria-label': 'Ver animación del logo' }, img, video);
  const play = () => { video.currentTime = 0; video.play().catch(() => {}); };
  video.onplaying = () => box.classList.add('playing');
  video.onerror = () => box.classList.remove('playing');
  box.onclick = play;
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!ADMIN && !logoAutoPlayed && !reduced) { logoAutoPlayed = true; setTimeout(play, 0); }
  return box;
}

function hoursState() {
  const rules = S.hoursRules || [];
  const now = new Date(), day = now.getDay(), mins = now.getHours() * 60 + now.getMinutes();
  const idx = rules.findIndex((r) => r.days.includes(day));
  return idx < 0 ? { idx: -1 } : { idx, open: mins >= rules[idx].from && mins < rules[idx].to };
}

function hoursBox() {
  const st = hoursState();
  return el('div', { class: 'hours' },
    st.idx >= 0 ? el('div', { class: 'hstat' + (st.open ? '' : ' closed') }, el('i', {}), st.open ? 'Abierto ahora' : 'Cerrado ahora') : null,
    S.hours.map((h, i) => el('div', { class: 'hrow' + (i === st.idx ? ' today' : '') }, h)));
}

function hero() {
  return el("header", { class: "hero" },
    S.logo ? logoBox() : null,
    el("div", { class: "brand" }),
    el("div", { class: "loop" }),
    hoursBox());
}

function visibleCats() {
  return S.cats.map((c) => ({ ...c, items: c.items.filter((i) => !i.off) })).filter((c) => c.items.length);
}

// Sección "Encontranos": ubicación (con mapa si hay dirección) y botón a Instagram
function findUs() {
  const loc = S.location || {}, ig = S.instagram || {};
  const q = loc.address || loc.mapQuery;
  const mapSrc = q ? 'https://www.google.com/maps?q=' + encodeURIComponent(q) + '&output=embed' : '';
  const buttons = [
    loc.mapsUrl ? el('a', { class: 'btn', href: loc.mapsUrl, target: '_blank', rel: 'noopener' }, 'Abrir en Google Maps') : null,
    ig.url ? el('a', { class: 'btn g', href: ig.url, target: '_blank', rel: 'noopener' }, 'Instagram @' + ig.user) : null,
  ].filter(Boolean);
  if (!q && !buttons.length) return null;
  return el('section', { class: 'find' }, el('h2', {}, 'Cómo llegar'),
    el('div', { class: 'where' },
      loc.address ? el('p', { class: 'addr' }, loc.address) : null,
      mapSrc ? el('iframe', { class: 'map', src: mapSrc, loading: 'lazy', title: 'Mapa del local', referrerPolicy: 'no-referrer-when-downgrade' }) : null,
      buttons.length ? el('div', { class: 'btns' }, buttons) : null));
}

function viewMenu() {
  const cats = visibleCats();
  const nav = el('nav', {});
  const main = el('main', {},
    cats.length
      ? cats.map((c) => el('section', { id: 'cat-' + c.id },
          el('h2', {}, c.name),
          c.items.map((i) => el('div', { class: 'it' },
            el('div', {}, el('h3', {}, i.n), i.d ? el('p', {}, i.d) : null),
            i.img ? el('img', { src: i.img, alt: i.n, loading: 'lazy' }) : null,
            el('div', { class: 'pr' }, money(i.p))))))
      : el('p', { class: 'msg' }, 'La carta se está actualizando. Volvé en un rato.'),
    findUs(),
    el('p', { class: 'foot' }, 'Precios en pesos argentinos.'));
  return [nav, main];
}

// Botones de categoría con efecto gelatina + categoría activa según el scroll
let navInst = null, navLock = false, navLockTimer = 0;
function mountNav() {
  if (navInst) navInst.destroy();
  navInst = null;
  window.onscroll = null;
  const nav = document.querySelector('nav');
  const cats = visibleCats();
  if (!nav || !cats.length) return;
  const keepVisible = (i) => {
    const chip = navInst.chips[i];
    if (chip) nav.scrollTo({ left: chip.offsetLeft - nav.clientWidth / 2 + chip.offsetWidth / 2, behavior: 'smooth' });
  };
  navInst = jellyRadio(nav, {
    items: cats.map((c) => ({ value: c.id, label: c.name })),
    ariaLabel: 'Categorías',
    onChange(value, i) {
      navLock = true;
      clearTimeout(navLockTimer);
      navLockTimer = setTimeout(() => { navLock = false; }, 900);
      document.getElementById('cat-' + value).scrollIntoView({ behavior: 'smooth' });
      keepVisible(i);
    },
  });
  let last = 0;
  window.onscroll = () => {
    if (navLock) return;
    let cur = 0;
    cats.forEach((c, i) => {
      const s = document.getElementById('cat-' + c.id);
      if (s && s.getBoundingClientRect().top < 120) cur = i;
    });
    if (cur === last) return;
    last = cur;
    navInst.select(cur, { silent: true });
    keepVisible(cur);
  };
}

// ===== MODO EDICIÓN (abrí index.html?admin) =====
function photoInput(item, prev) {
  const f = el("input", { type: "file", accept: "image/*" });
  f.onchange = () => {
    const file = f.files[0]; if (!file) return;
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => {
      const k = Math.min(1, 480 / Math.max(im.width, im.height));
      const c = document.createElement("canvas");
      c.width = im.width * k; c.height = im.height * k;
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      item.img = c.toDataURL("image/jpeg", 0.75);
      URL.revokeObjectURL(url);
      prev.src = item.img; prev.hidden = false;
    };
    im.src = url;
  };
  return f;
}

function viewEdit() {
  const main = el("main", {},
    el("p", { class: "msg" }, "Modo edición. Los cambios se guardan en este navegador. Para publicarlos, copiá el menú y pegalo en app.js."),
    S.cats.map((c, ci) => el("section", {},
      el("div", { class: "row" },
        el("input", { value: c.name, "aria-label": "Nombre de la categoría", oninput(e) { c.name = e.target.value; } }),
        el("button", { class: "btn r", onclick() { S.cats.splice(ci, 1); render(); } }, "Borrar categoría")),
      c.items.map((i, ii) => {
        const prev = el("img", { src: i.img || "", alt: "", hidden: !i.img, style: "width:72px;height:72px;object-fit:cover;border-radius:10px" });
        return el("div", { class: "ed" },
          el("input", { value: i.n, placeholder: "Nombre", "aria-label": "Nombre", oninput(e) { i.n = e.target.value; } }),
          el("textarea", { value: i.d, placeholder: "Descripción (opcional)", "aria-label": "Descripción", oninput(e) { i.d = e.target.value; } }),
          el("div", { class: "row" },
            el("input", { type: "number", min: 0, value: i.p, style: "max-width:130px", "aria-label": "Precio", oninput(e) { i.p = Number(e.target.value); } }),
            el("label", {}, el("input", { type: "checkbox", checked: i.off, onchange(e) { i.off = e.target.checked; } }), "Ocultar (sin stock)")),
          el("div", { class: "row" }, prev, photoInput(i, prev),
            el("button", { class: "btn r", onclick() { c.items.splice(ii, 1); render(); } }, "Borrar producto")));
      }),
      el("button", { class: "btn g", onclick() { c.items.push({ id: uid(), n: "", d: "", p: 0, off: false, img: "" }); render(); } },
        "+ Producto en " + (c.name || "esta categoría")))),
    el("p", {}, el("button", { class: "btn g", onclick() { S.cats.push({ id: uid(), name: "Nueva categoría", items: [] }); render(); } }, "+ Categoría")));

  const bar = el("div", { class: "bar" },
    el("button", { class: "btn g", onclick() { localStorage.removeItem(KEY); S = structuredClone(MENU); render(); } }, "Volver al menú del archivo"),
    el("button", { class: "btn g", id: "copy", onclick: copyMenu }, "Copiar menú"),
    el("button", { class: "btn", id: "save", onclick: saveLocal }, "Guardar"));
  return [main, bar];
}

function saveLocal() {
  localStorage.setItem(KEY, JSON.stringify(S));
  $("#save").textContent = "Guardado";
}

async function copyMenu() {
  const text = "const MENU = " + JSON.stringify(S, null, 2) + ";";
  try { await navigator.clipboard.writeText(text); $("#copy").textContent = "Copiado"; }
  catch (e) { $("#copy").textContent = "No se pudo copiar"; }
}

let brandInst = null;
function mountBrand() {
  if (brandInst) brandInst.destroy();
  brandInst = null;
  const box = document.querySelector('.brand');
  if (!box) return;
  brandInst = elasticMesh(box, { text: 'mur café', color: '#ff7a30', stripes: true, stripeWords: 1, fontFamily: '"Bricolage Grotesque", system-ui, sans-serif', fontWeight: 800 });
  if (!brandInst) { const h = document.createElement('h1'); h.textContent = 'mur café'; box.replaceWith(h); }
}

// ===== INSTAGRAM FLOTANTE: última publicación, se actualiza sola =====
// Muestra MENU.instagram.latest (cargada a mano) o, si hay feedUrl de Behold, la última publicación real.
const IG_ICON = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="#fff" stroke="none"/></svg>';

function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!isFinite(s)) return '';
  const m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24), mo = Math.floor(d / 30);
  if (mo >= 1) return 'hace ' + mo + (mo === 1 ? ' mes' : ' meses');
  if (d >= 1) return 'hace ' + d + (d === 1 ? ' día' : ' días');
  if (h >= 1) return 'hace ' + h + (h === 1 ? ' hora' : ' horas');
  return m >= 1 ? 'hace ' + m + ' min' : 'recién';
}

async function mountInsta() {
  const ig = S.instagram || {};
  if (!ig.url || ADMIN) return;
  let post = null;
  if (ig.feedUrl) {
    try {
      const data = await (await fetch(ig.feedUrl)).json();
      const p = (data.posts || [])[0];
      if (p) {
        post = {
          url: p.permalink,
          img: p.sizes?.medium?.mediaUrl || p.thumbnailUrl || (p.mediaType === 'IMAGE' ? p.mediaUrl : ''),
          caption: p.caption || '', time: p.timestamp, video: p.mediaType === 'VIDEO',
        };
        try { localStorage.setItem('mur-ig-last', JSON.stringify(post)); } catch (e) {}
      }
    } catch (e) {
      try { post = JSON.parse(localStorage.getItem('mur-ig-last')); } catch (e2) {}
    }
  }
  // Sin feed: usa la última publicación cargada a mano
  if (!post && ig.latest && ig.latest.img) {
    post = { url: ig.latest.url || ig.url, img: ig.latest.img, caption: ig.latest.caption || '', time: ig.latest.date || '', video: !!ig.latest.video };
  }
  // Si la imagen no existe, no se muestra la tarjeta
  if (post && post.img) {
    const ok = await new Promise((res) => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = post.img; });
    if (!ok) post = null;
  }
  // Sin publicación: solo un botón flotante que lleva al perfil
  if (!post || !post.img) {
    const a = el('a', { class: 'igf-fab', href: ig.url, target: '_blank', rel: 'noopener', 'aria-label': 'Instagram de ' + S.name });
    a.innerHTML = IG_ICON;
    document.body.append(a);
    return;
  }
  const fab = el('button', { class: 'igf-fab', type: 'button', 'aria-label': 'Ver la última publicación de Instagram' });
  fab.innerHTML = IG_ICON;
  const card = el('aside', { class: 'igf', 'aria-label': 'Última publicación de Instagram' },
    el('div', { class: 'igf-head' },
      S.logo ? el('img', { src: S.logo, alt: '' }) : null,
      el('div', {}, el('strong', {}, '@' + ig.user), el('small', {}, 'Última publicación' + (timeAgo(post.time) ? ' · ' + timeAgo(post.time) : ''))),
      el('button', { class: 'igf-x', type: 'button', 'aria-label': 'Cerrar', onclick: () => setOpen(false) }, '×')),
    el('a', { class: 'igf-photo', href: post.url, target: '_blank', rel: 'noopener' },
      el('img', { src: post.img, alt: post.caption.slice(0, 100) || 'Última publicación de Instagram', loading: 'lazy' }),
      post.video ? el('span', { class: 'igf-play' }, '▶') : null),
    post.caption ? el('p', { class: 'igf-cap' }, post.caption) : null,
    el('a', { class: 'igf-link', href: post.url, target: '_blank', rel: 'noopener' }, 'Ver en Instagram'));
  const setOpen = (v) => {
    card.classList.toggle('open', v);
    fab.classList.toggle('hide', v);
    try { sessionStorage.setItem('mur-ig-closed', v ? '' : '1'); } catch (e) {}
  };
  fab.onclick = () => setOpen(true);
  document.body.append(card, fab);
  let closed = false;
  try { closed = sessionStorage.getItem('mur-ig-closed') === '1'; } catch (e) {}
  if (closed) return;
  fab.classList.add('hide');
  setTimeout(() => setOpen(true), 2200); // aparece con una animación a los 2 segundos
}

// ===== INICIO =====
function render() {
  $("#app").replaceChildren(hero(), ...(ADMIN ? viewEdit() : viewMenu()));
  mountBrand();
  mountLoop();
  if (!ADMIN) mountNav();
}
render();
mountInsta();