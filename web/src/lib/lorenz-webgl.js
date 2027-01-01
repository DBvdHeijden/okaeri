// Draws the figure on the graphics card. It keeps the points there, so a drawing only sends the few new ones.
// Three steps: the trail small and thick, blurred, for behind the glass; the trail itself; the glass over it.
// Returns null where there is no graphics card to do it.
export function paintWithWebGL(canvas, TRAIL) {
  if (!hasGraphicsCard()) return null;
  const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "low-power" });

  const SMALL = 1 / 4;  // the blurred drawing's scale: blurred, it needs no more
  const ROW = 100;      // points per row of the texture that holds them
  const MAX_CARDS = 16;

  const CARDS = `
    uniform vec4 cards[${MAX_CARDS}]; // x, y, width, height
    uniform float opacities[${MAX_CARDS}];
    uniform int cardCount;
    // How much of a pixel is on a card, with its round corners. Less while the card fades in.
    float onCard(vec2 at, float pixel) {
      float on = 0.0;
      for (int i = 0; i < cardCount; i++) {
        vec2 half_ = cards[i].zw / 2.0, d = abs(at - cards[i].xy - half_) - half_ + 20.0;
        float outside = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 20.0;
        on = max(on, clamp(0.5 - outside / pixel, 0.0, 1.0) * opacities[i]);
      }
      return on;
    }`;

  // A ribbon: two vertices per point, one to each side of the line.
  const trail = program(`
    uniform sampler2D points;
    uniform int start, count;
    uniform float owed, scale, thicker, pixel;
    uniform vec2 size, middle, turn;
    uniform vec3 warm, warmEnd;
    out vec4 colour;
    out vec2 at;
    out float off, halfWidth;
    vec3 point(int k) { int i = (start + k) % ${TRAIL}; return texelFetch(points, ivec2(i % ${ROW}, i / ${ROW}), 0).xyz; }
    vec2 onScreen(vec3 p) { return middle + vec2(p.x * turn.x - p.y * turn.y, -p.z) * scale; }
    void main() {
      int k = gl_VertexID / 2;
      vec3 p = point(k);
      vec2 along = onScreen(point(min(k + 1, count - 1))) - onScreen(point(max(k - 1, 0)));
      along /= max(length(along), 1e-4);
      float near = clamp((p.x * turn.y + p.y * turn.x + 28.0) / 56.0, 0.0, 1.0); // thicker towards the viewer
      halfWidth = mix(0.7, 3.0, near) * thicker / 2.0;
      off = (halfWidth + pixel) * float(gl_VertexID % 2 * 2 - 1);
      at = onScreen(p) + vec2(-along.y, along.x) * off;
      // Older is fainter. The newest points fade in, or the particle would be seen.
      float age = float(count - 1 - k) + owed, young = 1.0 - age / float(count);
      float alpha = 0.65 * clamp(min(young * young, age / 60.0), 0.0, 1.0);
      colour = vec4(mix(warm, warmEnd, clamp(p.z / -50.0 + 1.0, 0.0, 1.0)), 1.0) * alpha;
      gl_Position = vec4(at / size * vec2(2, -2) + vec2(-1, 1), 0, 1);
    }`, `
    uniform float pixel, frost;
    in vec4 colour;
    in vec2 at;
    in float off, halfWidth;
    out vec4 result;
    ${CARDS}
    void main() {
      result = colour * clamp((halfWidth - abs(off)) / pixel + 0.5, 0.0, 1.0) * (1.0 - frost * onCard(at, pixel));
    }`);

  const WHOLE = `
    out vec2 uv;
    void main() { uv = vec2(gl_VertexID % 2 * 2, gl_VertexID / 2 * 2); gl_Position = vec4(uv * 2.0 - 1.0, 0, 1); }`;
  const blur = program(WHOLE, `
    uniform sampler2D image;
    uniform vec2 to; // one pixel sideways or down
    in vec2 uv;
    out vec4 result;
    void main() {
      float sum = 0.0;
      result = vec4(0);
      for (int i = -16; i <= 16; i++) {
        float weight = exp(-float(i * i) / 60.5); // 22 px on the page
        result += texture(image, uv + to * float(i)) * weight;
        sum += weight;
      }
      result /= sum;
    }`);
  const glass = program(WHOLE, `
    uniform sampler2D image;
    uniform vec2 size;
    uniform float pixel, frost;
    in vec2 uv;
    out vec4 result;
    ${CARDS}
    void main() {
      float on = onCard(vec2(uv.x, 1.0 - uv.y) * size, pixel) * frost;
      if (on == 0.0) discard;
      vec4 c = texture(image, uv);
      c.rgb = clamp(mix(vec3(dot(c.rgb, vec3(0.213, 0.715, 0.072))), c.rgb, 1.3), 0.0, c.a); // a little more colour
      // Noise too faint to see, so the soft slopes don't show steps.
      float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
      result = max(c + noise / 255.0, 0.0) * on;
    }`);

  function program(vertex, fragment) {
    const made = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, `#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;\n${source}`);
      gl.compileShader(shader);
      gl.attachShader(made, shader);
    }
    gl.linkProgram(made);
    if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(made));
    const places = {};
    for (let i = 0; i < gl.getProgramParameter(made, gl.ACTIVE_UNIFORMS); i++) {
      const { name, type } = gl.getActiveUniform(made, i);
      places[name.replace("[0]", "")] = { type, at: gl.getUniformLocation(made, name) };
    }
    return { made, places };
  }
  const SET = {
    [gl.FLOAT]: "uniform1fv", [gl.INT]: "uniform1i", [gl.SAMPLER_2D]: "uniform1i",
    [gl.FLOAT_VEC2]: "uniform2fv", [gl.FLOAT_VEC3]: "uniform3fv", [gl.FLOAT_VEC4]: "uniform4fv",
  };
  function use({ made, places }, values) {
    gl.useProgram(made);
    for (const name in places) gl[SET[places[name].type]](places[name].at, places[name].type === gl.FLOAT ? [values[name]].flat() : values[name]);
  }

  function texture(filter) {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, side, filter);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
    return made;
  }
  const held = texture(gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB32F, ROW, TRAIL / ROW);
  const small = [0, 1].map(() => ({ image: texture(gl.LINEAR), frame: gl.createFramebuffer() }));
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  let sent = null; // how far the points on the card go
  function send(points, head) {
    gl.bindTexture(gl.TEXTURE_2D, held);
    const rows = TRAIL / ROW, from = sent === null ? 0 : Math.floor(sent / ROW);
    const many = sent === null ? rows : ((Math.floor(head / ROW) - from + rows) % rows) + 1;
    for (let n = 0; n < many; n++) {
      const row = (from + n) % rows;
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, ROW, 1, gl.RGB, gl.FLOAT, points, row * ROW * 3);
    }
    sent = head;
  }

  function resize(width, height) {
    canvas.width = width; canvas.height = height;
  }
  let smallSize = [0, 0];
  function resizeSmall(size) {
    smallSize = size;
    for (const { image, frame } of small) {
      gl.bindTexture(gl.TEXTURE_2D, image);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ...size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0);
    }
  }

  function draw({ w, h, dpr, scale, cx, cy, points, head, count, owed, angle, palette, cards, frost, blur: again }) {
    const width = Math.round(w * dpr), height = Math.round(h * dpr), size = [w, h];
    if (canvas.width !== width || canvas.height !== height) resize(width, height);
    const wanted = size.map((side) => Math.ceil(side * SMALL));
    if (wanted.join() !== smallSize.join()) resizeSmall(wanted);
    send(points, head);

    const shown = cards.slice(0, MAX_CARDS);
    const figure = {
      points: 0, start: (head - count + TRAIL) % TRAIL, count, owed, scale, size, middle: [cx, cy], turn: [Math.cos(angle), Math.sin(angle)],
      warm: palette[0].map((c) => c / 255), warmEnd: palette[1].map((c) => c / 255),
      cards: new Float32Array(MAX_CARDS * 4), opacities: Array(MAX_CARDS).fill(0), cardCount: shown.length, frost,
    };
    shown.forEach(([x, y, w, h, opacity], n) => { figure.cards.set([x, y, w, h], n * 4); figure.opacities[n] = opacity; });

    if (shown.length && frost && again) {
      gl.viewport(0, 0, ...smallSize);
      gl.bindFramebuffer(gl.FRAMEBUFFER, small[0].frame);
      ribbon({ ...figure, thicker: 3, pixel: 1 / SMALL, frost: 0 }); // thicker, or it would hardly show once blurred
      gl.disable(gl.BLEND);
      for (const [from, into, to] of [[0, 1, [1 / smallSize[0], 0]], [1, 0, [0, 1 / smallSize[1]]]]) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, small[into].frame);
        gl.bindTexture(gl.TEXTURE_2D, small[from].image);
        use(blur, { image: 0, to });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    ribbon({ ...figure, thicker: 1, pixel: 1 / dpr });
    if (shown.length && frost) {
      gl.bindTexture(gl.TEXTURE_2D, small[0].image);
      use(glass, { ...figure, image: 0, pixel: 1 / dpr });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }
  function ribbon(values) {
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, held);
    use(trail, values);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, values.count * 2);
  }

  return { draw };
}

// Tried on a canvas of its own: once a canvas had WebGL, nothing else can draw on it.
function hasGraphicsCard() {
  const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  // Chrome also gives WebGL that the processor does, and only says so in the renderer's name.
  let name = gl.getParameter(gl.RENDERER);
  if (name === "WebKit WebGL") name = gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}
