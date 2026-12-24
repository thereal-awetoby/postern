/**
 * The light that falls through the doorway onto the floor of the private side.
 *
 * One fragment shader: the opening is a lit strip at the top edge, its light spreads and softens
 * with distance, and dust drifts where the light is. `reach` is the length of the patch.
 */
const shader = `precision highp float;
uniform vec2 size; uniform float ratio, time, open, width, at, flare;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
vec3 ramp(float i) {
  vec3 c = vec3(10., 10., 12.);
  c = mix(c, vec3(27., 18., 11.), smoothstep(0., .07, i));
  c = mix(c, vec3(74., 42., 11.), smoothstep(.05, .2, i));
  c = mix(c, vec3(140., 80., 14.), smoothstep(.17, .38, i));
  c = mix(c, vec3(214., 132., 26.), smoothstep(.35, .6, i));
  c = mix(c, vec3(255., 190., 66.), smoothstep(.56, .8, i));
  c = mix(c, vec3(255., 232., 176.), smoothstep(.78, 1., i));
  return c / 255.;
}
void main() {
  vec2 page = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / ratio;
  vec2 q = vec2(page.x - at, page.y) * 78. / width;
  float y = q.y;
  // How much of the opening the leaf leaves clear. The gap grows from the side of the handle.
  float gap = 1. - cos(clamp(open * 1.26, 0., 1.) * 1.5708);
  float a = 39., left = a - 78. * gap;
  float xl = left - y * .66 * smoothstep(0., .6, gap), xr = a + y * .66, soft = 1. + y * .3;
  float lit = smoothstep(-soft, soft, q.x - xl) * smoothstep(-soft, soft, xr - q.x);
  float u = (q.x - (xl + xr) * .5) / max(1., (xr - xl) * .5), v = y / 310.;
  lit *= 1. - smoothstep(.62, 1.2, length(vec2(u * .8, max(0., v - .36) / .64)));
  float fall = (.1 + .9 / (1. + pow(y / 40., 1.5))) * (1. - smoothstep(150., 320., y) * .75);
  vec2 drift = vec2(q.x * .011, y * .011 - time * .05);
  float haze = 1. + flare * .3 - .16 + .36 * (.5 * noise(drift) + .25 * noise(drift * 2.03 + 7.) + .125 * noise(drift * 4.01 + 3.));
  float bounce = exp(-q.x * q.x / 57800. - y * y / 33800.) * .105 * gap;
  // A shut door still lets a little out underneath.
  float seep = smoothstep(a + 1. + y * .9, a - 1. - y * .9, abs(q.x)) * (exp(-y / 3.) * .62 + exp(-y / 17.) * .26) * (1. - gap);
  float dust = 0.;
  for (int k = 0; k < 2; k++) {
    float cell = k == 0 ? 23. : 37., way = k == 0 ? 1. : -.7;
    vec2 g = (page + vec2(time * 2.2 * way, -time * (k == 0 ? 4. : 2.6))) / cell, id = floor(g);
    float r = hash(id + float(k) * 17.);
    vec2 spot = vec2(hash(id + 3.1), hash(id + 8.7)) * .7 + .15;
    dust += step(.45, r) * smoothstep(1.2, .25, length(fract(g) - spot) * cell) * (.55 + .45 * sin(time * (.6 + r) + r * 40.)) * (.4 + r);
  }
  vec3 c = ramp(lit * fall * haze * step(.002, gap) + bounce + seep * haze);
  c += vec3(1., .82, .45) * dust * lit * gap * smoothstep(6., 40., y) * (1. - smoothstep(180., 320., y)) * .42;
  gl_FragColor = vec4(c + (hash(gl_FragCoord.xy + fract(time)) - .5) / 150., 1.);
}`;

export interface Beam {
  /** 0 shut, 1 open */
  open: number;
  /** 1 as money goes through, and back to 0 */
  flare: number;
  /** the opening's width and the page position of its middle, in pixels */
  width: number;
  at: number;
}

export class Light {
  private gl: WebGLRenderingContext;
  private at: Record<string, WebGLUniformLocation | null> = {};
  private ratio = 1;

  /** Throws when WebGL is not there. The stylesheet has a still version for that. */
  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('no WebGL');
    this.gl = gl;
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }'],
      [gl.FRAGMENT_SHADER, shader],
    ] as const) {
      const part = gl.createShader(type)!;
      gl.shaderSource(part, source);
      gl.compileShader(part);
      gl.attachShader(program, part);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('the light did not compile');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    for (const name of ['size', 'ratio', 'time', 'open', 'width', 'at', 'flare']) this.at[name] = gl.getUniformLocation(program, name);
    gl.enable(gl.SCISSOR_TEST);
    this.fit();
  }

  fit() {
    // The light is soft, so half a phone's pixels are plenty.
    this.ratio = Math.min(1.5, devicePixelRatio || 1);
    this.canvas.width = Math.round(this.canvas.clientWidth * this.ratio);
    this.canvas.height = Math.round(this.canvas.clientHeight * this.ratio);
  }

  draw(seconds: number, beam: Beam) {
    const { gl, at, ratio, canvas } = this;
    const reach = Math.min(canvas.height, Math.ceil(330 * (beam.width / 78) * ratio));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.scissor(0, 0, canvas.width, canvas.height);
    gl.clearColor(10 / 255, 10 / 255, 12 / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.scissor(0, canvas.height - reach, canvas.width, reach);
    gl.uniform2f(at.size, canvas.width, canvas.height);
    gl.uniform1f(at.ratio, ratio);
    gl.uniform1f(at.time, seconds % 3600);
    gl.uniform1f(at.open, beam.open);
    gl.uniform1f(at.width, beam.width);
    gl.uniform1f(at.at, beam.at);
    gl.uniform1f(at.flare, beam.flare);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
