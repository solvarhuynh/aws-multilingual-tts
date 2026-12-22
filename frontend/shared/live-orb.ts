/** Trạng thái hình ảnh của quả cầu Live, dùng chung cho canvas web và GLView native. */
export type LiveOrbState = {
  live: boolean;
  connecting: boolean;
  speaking: boolean;
  dark: boolean;
  /** Giảm chuyển động: chỉ vẽ lại khi đổi trạng thái, không chạy theo thời gian. */
  still: boolean;
  paused: boolean;
};

export type LiveOrb = { update: (state: LiveOrbState) => void; dispose: () => void };

export const IDLE_ORB: LiveOrbState = { live: false, connecting: false, speaking: false, dark: false, still: false, paused: false };

const LEVEL_FLOOR = 0.012;
const HEARING_HOLD_MS = 650;

/** Giữ trạng thái "đang nghe" qua khoảng ngắt giữa các từ để dòng trạng thái không nhấp nháy. */
export class HearingGate {
  private until = 0;
  hearing = false;

  /** Trả true khi trạng thái vừa đổi. */
  push(level: number, now: number) {
    if (level >= LEVEL_FLOOR) this.until = now + HEARING_HOLD_MS;
    else if (level === 0) this.until = 0;
    const next = now < this.until;
    const changed = next !== this.hearing;
    this.hearing = next;
    return changed;
  }
}

const VERTEX = `
attribute vec2 aPosition;
void main() { gl_Position = vec4(aPosition, 0.0, 1.0); }`;

const FRAGMENT = `
precision highp float;
uniform vec2 uSize;
uniform vec3 uPhase;
uniform float uLevel;
uniform float uLive;
uniform float uSpeak;
uniform float uThink;
uniform float uDark;

const float RADIUS = 0.66;

vec3 iris(float t) {
  t = fract(t) * 5.0;
  vec3 blue = vec3(0.16, 0.50, 1.00);
  vec3 violet = vec3(0.55, 0.30, 1.00);
  vec3 pink = vec3(1.00, 0.28, 0.58);
  vec3 amber = vec3(1.00, 0.56, 0.20);
  vec3 cyan = vec3(0.18, 0.86, 0.96);
  vec3 color = mix(blue, violet, smoothstep(0.0, 1.0, t));
  color = mix(color, pink, smoothstep(1.0, 2.0, t));
  color = mix(color, amber, smoothstep(2.0, 3.0, t));
  color = mix(color, cyan, smoothstep(3.0, 4.0, t));
  return mix(color, blue, smoothstep(4.0, 5.0, t));
}

// Lõi trắng với quầng tán sắc (xanh phía trên, cam phía dưới) và các lớp sóng màu khi có tiếng.
vec3 ribbons(vec2 q) {
  float x = q.x / 0.94;
  float envelope = max(0.0, 1.0 - x * x);
  float swell = envelope * envelope;
  float taper = smoothstep(0.0, 0.55, envelope);
  float voice = smoothstep(0.02, 0.45, uLevel);
  vec3 light = vec3(0.0);

  for (int i = 0; i < 4; i++) {
    float n = float(i);
    float side = mod(n, 2.0) * 2.0 - 1.0;
    float carrier = sin(q.x * (2.7 + n * 0.85) + side * uPhase.y * (0.85 + n * 0.21) + n * 1.9);
    float drift = 0.68 + 0.32 * sin(uPhase.x * (1.1 + n * 0.37) + n * 2.1);
    float y = swell * (0.030 + uLevel * (0.66 - n * 0.08) * drift) * carrier;
    float gap = q.y - y;
    float reach = abs(y) + 0.02;
    float inner = smoothstep(0.012, -0.012, gap * sign(y)) * smoothstep(-0.02, 0.05, q.y * sign(y));
    vec3 tint = iris(n * 0.235 + q.x * 0.16 + uPhase.x * 0.05);
    // Màng màu sáng nhất sát ngọn sóng rồi tan dần về trục giữa.
    light += tint * inner * pow(clamp(abs(q.y) / reach, 0.0, 1.0), 1.6) * voice * swell * 0.62;
    float line = 0.007 / (abs(gap) + 0.007);
    light += mix(tint, vec3(1.0), 0.35) * line * line * taper * voice * 0.62;
    light += tint * exp(-abs(gap) * 13.0) * swell * voice * 0.22;
  }

  float axis = swell * (0.020 + 0.018 * uLive + uLevel * 0.26) * sin(q.x * 2.2 - uPhase.y * 0.9)
    - 0.030 * (1.0 - swell);
  float gap = q.y - axis;
  float core = 0.004 + 0.012 * swell * (0.7 + 0.3 * uLive);
  float hot = exp(-gap * gap / (core * core));
  light += vec3(1.0, 0.99, 0.97) * hot * taper * (0.75 + 0.55 * swell) * (1.0 - 0.35 * voice);
  float above = max(gap, 0.0);
  float below = max(-gap, 0.0);
  float reach = 0.035 + 0.115 * swell;
  vec3 cool = mix(vec3(0.30, 0.78, 1.00), vec3(0.10, 0.28, 1.00), clamp(above / reach, 0.0, 1.0));
  vec3 warm = mix(vec3(1.00, 0.72, 0.36), vec3(1.00, 0.24, 0.20), clamp(below / reach, 0.0, 1.0));
  vec3 fringe = mix(warm, cool, smoothstep(-0.008, 0.008, gap));
  light += fringe * exp(-abs(gap) / reach * 1.9) * taper * (0.30 + 0.60 * swell) * (1.0 - 0.45 * voice);
  return light * mix(0.78, 1.0, uLive);
}

vec3 thinking(vec2 q) {
  float angle = atan(q.y, q.x) / 6.2831853;
  float tail = fract(uPhase.z - angle);
  float comet = pow(1.0 - tail, 2.0) * smoothstep(0.0, 0.14, tail);
  float r = length(q) + 0.02 * sin(angle * 12.566 + uPhase.y);
  float gap = abs(r - 0.46);
  float width = 0.010 + 0.020 * comet;
  vec3 tint = iris(angle + uPhase.x * 0.1);
  vec3 light = mix(tint, vec3(1.0), comet) * exp(-gap * gap / (width * width)) * (0.10 + 1.3 * comet);
  return light + tint * exp(-gap * 11.0) * comet * 0.75;
}

void main() {
  vec2 p = (gl_FragCoord.xy * 2.0 - uSize) / min(uSize.x, uSize.y);
  float pixel = 2.0 / min(uSize.x, uSize.y);
  float theta = atan(p.y, p.x);
  float breath = 0.5 + 0.5 * sin(uPhase.x * 1.7);

  // Viền chất lỏng: thở nhẹ khi chờ, gợn theo âm lượng, co lại khi đang kết nối.
  float wobble = sin(theta * 2.0 + uPhase.x * 1.3) * 0.55 + sin(theta * 3.0 - uPhase.x * 1.9) * 0.45;
  float radius = RADIUS * (1.0 + 0.016 * breath * (0.4 + uLive) + 0.055 * uLevel - 0.17 * uThink);
  radius *= 1.0 + wobble * (0.004 + 0.022 * uLevel);
  vec2 q = p / radius;
  float r = length(q);
  float edge = (r - 1.0) * radius;
  float mask = smoothstep(pixel, -pixel, edge);

  // Kính cong: ảnh bên trong bị bẻ mạnh dần về phía mép.
  float bend = pow(min(r, 1.0), 5.0);
  vec2 inside = q * (1.0 + 0.30 * bend);
  float depth = sqrt(max(0.0, 1.0 - r * r));
  float low = smoothstep(0.12, -0.95, q.y);

  vec3 glass = mix(vec3(0.012, 0.016, 0.030), vec3(0.052, 0.066, 0.115), smoothstep(0.35, -0.8, q.y));
  float flow = theta / 6.2831853 + uPhase.x * 0.035 + 0.10 * sin(q.x * 2.3 + uPhase.x) * depth;
  vec3 aurora = iris(flow);
  float caustic = smoothstep(0.42, 1.0, r) * (0.30 + 0.70 * low);
  glass += aurora * caustic * (0.11 + 0.13 * uLive + 0.24 * uLevel + 0.07 * uSpeak);

  vec3 light = ribbons(inside) * (1.0 - uThink) + thinking(q) * uThink;
  // Bóng phản chiếu của dải sáng ở nửa dưới, như giọt kính trên Dynamic Island.
  vec3 mirror = ribbons(vec2(inside.x * 1.18, -(inside.y + 0.66) * 1.7));
  light += mirror * low * 0.15 * (1.0 - uThink);
  vec3 color = glass + light;

  float rim = smoothstep(0.955, 0.992, r);
  float shine = 0.20 + 0.75 * pow(max(0.0, dot(normalize(q + 0.0001), vec2(-0.45, 0.89))), 3.0)
    + 0.62 * pow(max(0.0, dot(normalize(q + 0.0001), vec2(0.30, -0.95))), 4.0);
  color += mix(vec3(0.86, 0.93, 1.0), aurora, 0.35) * rim * shine * 0.80;
  vec2 gloss = (q - vec2(-0.10, 0.74)) / vec2(0.52, 0.17);
  color += vec3(0.75, 0.86, 1.0) * exp(-dot(gloss, gloss) * 1.6) * 0.10;
  color = 1.0 - exp(-color * 1.55);

  // Đáy kính trong hơn để màu nền của trang lọt qua.
  float alpha = mix(0.985, mix(0.80, 0.90, uDark), low * smoothstep(0.35, 0.95, r));
  alpha = max(alpha, max(color.r, max(color.g, color.b)));

  float outside = max(edge, 0.0);
  float energy = 0.16 + 0.24 * uLive + 0.34 * uLevel + 0.12 * uSpeak + 0.14 * uThink;
  float fade = smoothstep(1.0, 0.78, length(p));
  float halo = (exp(-outside * 15.0) * 0.62 + exp(-outside * 42.0) * 0.38) * energy * fade;
  float shadow = exp(-max(0.0, length((p - vec2(0.0, -0.09)) / vec2(0.98, 1.0)) - radius) * 13.0) * 0.20 * (1.0 - uDark) * fade;
  float haloAlpha = halo * mix(0.80, 0.30, uDark);
  vec4 around = vec4(aurora * halo * mix(0.80, 1.0, uDark), max(haloAlpha, 0.0) + shadow * (1.0 - haloAlpha));

  vec4 result = mix(around, vec4(color * alpha, alpha), mask);
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  result.rgb += grain / 255.0 * result.a;
  gl_FragColor = vec4(min(result.rgb, vec3(result.a)), result.a);
}`;

type OrbGl = WebGLRenderingContext;

function compile(gl: OrbGl, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Không tạo được shader Live.");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const reason = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader Live lỗi: ${reason}`);
  }
  return shader;
}

/** Tiến dần tới đích, không phụ thuộc tần số quét màn hình. */
function ease(value: number, target: number, rate: number, seconds: number) {
  return target + (value - target) * Math.exp(-rate * seconds);
}

/**
 * Vẽ quả cầu vào một ngữ cảnh WebGL. `level` được đọc mỗi khung hình nên âm lượng
 * không cần đi qua state của React. Ném lỗi khi thiết bị không dựng được shader.
 */
export function createLiveOrb(gl: OrbGl, initial: LiveOrbState, level: () => number, onFrame?: () => void): LiveOrb {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw new Error("Không dựng được hiệu ứng Live.");
  }
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "aPosition");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);
  gl.disable(gl.BLEND);
  gl.clearColor(0, 0, 0, 0);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const at = {
    size: uniform("uSize"), phase: uniform("uPhase"), level: uniform("uLevel"), live: uniform("uLive"),
    speak: uniform("uSpeak"), think: uniform("uThink"), dark: uniform("uDark"),
  };

  let state = initial;
  let frame = 0;
  let previous = 0;
  let disposed = false;
  let drift = 0.8, wave = 0.6, spin = 0.2;
  let loud = 0, live = 0, speak = 0, think = 0;

  function draw() {
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(at.size, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform3f(at.phase, drift, wave, spin);
    gl.uniform1f(at.level, loud);
    gl.uniform1f(at.live, live);
    gl.uniform1f(at.speak, speak);
    gl.uniform1f(at.think, think);
    gl.uniform1f(at.dark, state.dark ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    onFrame?.();
  }

  function tick(now: number) {
    frame = 0;
    if (disposed) return;
    // Bù tối đa 50 ms để không nhảy hình sau khi tab hoặc app bị treo.
    const seconds = previous ? Math.min(0.05, Math.max(0, (now - previous) / 1000)) : 1 / 60;
    previous = now;
    const raw = state.live ? Math.max(0, level()) : 0;
    const target = Math.min(1, Math.pow(raw * 5.5, 0.72));
    loud = ease(loud, target < 0.09 ? 0 : target, target > loud ? 17 : 5.5, seconds);
    live = ease(live, state.live ? 1 : 0, 4.5, seconds);
    speak = ease(speak, state.speaking ? 1 : 0, 6, seconds);
    think = ease(think, state.connecting ? 1 : 0, 6.5, seconds);
    drift += seconds * (0.55 + 0.35 * live + 0.5 * loud);
    wave += seconds * (0.75 + 1.1 * live + 4.2 * loud + 0.8 * speak);
    spin = (spin + seconds * 0.85) % 1;
    draw();
    frame = requestAnimationFrame(tick);
  }

  function refresh() {
    cancelAnimationFrame(frame);
    frame = 0;
    previous = 0;
    if (state.paused) return;
    if (!state.still) { frame = requestAnimationFrame(tick); return; }
    loud = state.speaking ? 0.35 : state.live ? 0.16 : 0;
    live = state.live ? 1 : 0;
    speak = state.speaking ? 1 : 0;
    think = state.connecting ? 1 : 0;
    draw();
  }

  refresh();
  return {
    update(next) {
      if (disposed) return;
      const restart = next.still !== state.still || next.paused !== state.paused || next.still;
      state = next;
      if (restart) refresh();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(frame);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
    },
  };
}
