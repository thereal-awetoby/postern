import picture from './wall.webp';

/**
 * The wall on the landing page: plaster in daylight, a door in it, and the light behind the door.
 *
 * One fragment shader looks straight at the wall, like a photograph of a building. All lengths are
 * in door widths. The door swings towards us, and what it lets out falls on the ground in the shape
 * of the opening. Coming closer only changes the scale, until the opening is all there is.
 */
const shader = `precision highp float;
uniform vec2 size, eye;
uniform float unit, lens, open, time, dark, flare;
const float UP = .78, HALF = .5, SPRING = 1.;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float rough(vec2 p) { return .5 * noise(p) + .25 * noise(p * 2.03 + 7.) + .125 * noise(p * 4.01 + 3.) + .0625 * noise(p * 8.05 + 1.); }

/** How far a point is outside an arch. */
float arch(vec2 p, float half_) {
  vec2 q = vec2(abs(p.x), p.y - SPRING);
  return q.y > 0. ? length(q) - half_ : q.x - half_;
}
vec3 amber(float i) {
  vec3 c = vec3(1., .985, .94);
  c = mix(c, vec3(1., .915, .73), smoothstep(0., .24, i));
  c = mix(c, vec3(1., .79, .41), smoothstep(.18, .5, i));
  c = mix(c, vec3(1., .67, .17), smoothstep(.42, .74, i));
  c = mix(c, vec3(.955, .56, .06), smoothstep(.68, .95, i));
  return mix(c, vec3(.84, .45, .03), smoothstep(.9, 1.2, i));
}

/** Where a sight line meets the leaf: how far along it, and how high. The third says if it does. */
vec3 leaf(vec2 p, float far, float angle) {
  float s = sin(angle), c = cos(angle), k = (far * c - HALF * s) / (p.x * s + far * c);
  float x = p.x * k, z = far * (1. - k), y = UP + (p.y - UP) * k;
  return vec3((x + HALF) * c + z * s, y, step(0., k) * step(z, far * .98));
}

vec3 wall(vec2 p, float glow) {
  // Daylight from the upper left, and the shadow of a roof we do not see.
  float even = rough(p * .42 + 11.), grain = rough(p * 7.);
  vec3 c = mix(vec3(.952, .943, .925), vec3(.89, .872, .84), smoothstep(.2, .95, even * .2 + .45 + p.x * .035 - p.y * .03));
  float roof = p.y - 3.35 - p.x * .42;
  c *= mix(vec3(1.), vec3(.862, .866, .876), smoothstep(-.14, .3, roof + (even - .45) * .16));
  c *= .986 + .028 * grain + .012 * (noise(p * 60.) - .5);
  // It is a little darker where it meets the ground, and warm around the door.
  c *= 1. - .17 * exp(-p.y * 3.2);
  float d = max(0., arch(p, HALF + .13));
  c = mix(c, c * vec3(1.03, .93, .76) + vec3(.09, .045, 0.), glow * exp(-d * 1.7) * .85);
  return c;
}

void main() {
  vec2 page = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
  vec2 p = vec2((page.x - eye.x) / unit, UP + (eye.y - page.y) / unit);
  float far = lens / unit, angle = open * 1.98, glow = smoothstep(0., .5, open) * (1. + flare * .25);
  vec3 c;

  if (p.y < 0.) {
    // The ground.
    float deep = UP * lens / (page.y - eye.y);
    vec3 g = vec3((page.x - eye.x) / lens * deep, 0., far - deep);
    float even = rough(g.xz * vec2(.9, 1.4) + 5.);
    c = mix(vec3(.815, .795, .76), vec3(.765, .742, .704), smoothstep(.2, .8, even)) * (.985 + .03 * rough(g.xz * 14.));
    c *= 1. - .34 * exp(-g.z * 4.5) - .12 * exp(-g.z * 1.1);
    c *= 1. - .1 * smoothstep(0., 5., abs(g.x));

    vec3 lamp = vec3(.34, 2.5, -2.7);
    float s = g.z / (g.z - lamp.z), soft = .012 + g.z * .085;
    vec2 q = mix(g.xy, lamp.xy, s);
    float lit = smoothstep(soft, -soft, arch(q, HALF)) * smoothstep(0., .02 + open * .1, open);
    // The leaf stands in the way of some of it.
    float a = (g.x + HALF) * sin(angle) - g.z * cos(angle), b = (lamp.x + HALF) * sin(angle) - lamp.z * cos(angle), u = a / (a - b);
    if (u > 0. && u < s + .15) {
      vec3 at = mix(g, lamp, u);
      float along = (at.x + HALF) * cos(angle) + at.z * sin(angle);
      lit *= smoothstep(-soft, soft, max(arch(vec2(max(along - HALF, 0.), at.y), HALF), -along - soft * 2.));
    }
    float fall = 1. / (1. + pow(g.z * .42, 1.7));
    float haze = .9 + .22 * noise(g.xz * 2.2 + vec2(0., -time * .12));
    vec3 warm = mix(vec3(1., .58, .14), vec3(1., .82, .47), lit * fall);
    c = mix(c, c * .42 + warm * .7, min(1., lit * fall * haze * (1.05 + flare * .2)));
    c += vec3(.2, .1, .015) * glow * exp(-length(g.xz * vec2(.8, .55)) * .9) * .8;
    // A shut door lets a little out underneath.
    c += vec3(1., .62, .2) * smoothstep(.03, -.03, abs(g.x) - HALF) * exp(-g.z * 13.) * .8 * (1. - glow);
  } else {
    float d = arch(p, HALF);
    c = wall(p, glow);
    // What the raised frame does to the light: a soft shadow behind it, a bright and a dark edge.
    float shade = arch(p - vec2(.07, -.055), HALF + .13);
    c *= 1. - .3 * smoothstep(.17, -.02, shade);
    vec2 n = p.y > SPRING ? normalize(p - vec2(0., SPRING)) : vec2(sign(p.x), 0.);
    float faces = dot(n, vec2(-.72, .69)), hair = 1.2 / unit;
    float frame = smoothstep(hair, -hair, d - .13);
    vec3 stone = mix(vec3(.91, .895, .865), vec3(.985, .98, .965), smoothstep(-.6, .9, faces + rough(p * 3.) * .3));
    stone = mix(stone, stone * (1. + faces * .1) + faces * .04, smoothstep(.1, .13, d));
    stone = mix(stone, stone * vec3(.93, .88, .8), smoothstep(.05, .0, d) * .8);
    stone = mix(stone, stone * vec3(1.02, .9, .66) + vec3(.1, .04, 0.), glow * exp(-d * 14.) * .9);
    c = mix(c, stone, frame);

    if (d < hair) {
      // Inside. The wall is thick, so its cut face catches the light first.
      vec2 back = p + (p - vec2(0., UP)) * .24 / far;
      float cut = arch(back, HALF);
      float round_ = length(vec2(p.x * 1.02, (p.y - .1) * .64));
      vec3 room = amber(round_ * (1.12 - flare * .2));
      room = mix(room, vec3(.93, .58, .1) * (.62 + .5 * smoothstep(.9, 0., round_)), smoothstep(-hair, hair, cut));
      // Getting used to the dark: the glow draws back to where it came from, and goes out.
      room *= mix(vec3(1.), vec3(1., .74, .46) * smoothstep(1.3, 0., round_ * (.55 + dark * 2.6)), smoothstep(0., .3, dark));
      room = mix(room, vec3(.039, .039, .047), smoothstep(.35, 1., dark));
      c = mix(c, room, smoothstep(hair, -hair, d));
    }
  }

  // The leaf is in front of all of it once it moves.
  vec3 at = leaf(p, far, angle);
  float hem = 1.4 / unit, off = max(max(arch(vec2(at.x - HALF, at.y), HALF), -at.x), -at.y);
  if (at.z > .5 && off < hem) {
    bool outer = far * cos(angle) - HALF * sin(angle) > 0.;
    vec2 q = vec2(at.x - HALF, at.y);
    float inset = min(-off, 1.);
    // Two panels: an arch above, a square below.
    float upper = max(arch(q, HALF - .115), .66 - q.y), lower = max(max(abs(q.x) - (HALF - .115), q.y - .56), .13 - q.y);
    float panel = min(upper, lower), groove = smoothstep(.016, .0, abs(panel));
    vec3 face;
    if (outer) {
      float sky = smoothstep(-.1, 1.5, at.y + at.x * .4) * (.5 + .5 * sin(angle * .8));
      face = mix(vec3(.066, .067, .075), vec3(.17, .17, .18), sky * .75);
      face *= .94 + .12 * rough(vec2(q.x * 3., q.y * 26.));
      face = mix(face, face * .35, groove * .8);
      face += smoothstep(.016, .004, abs(panel + .012)) * .05;
      float brass = length((q - vec2(.375, .61)) * vec2(1. / max(.35, cos(angle)), 1.));
      face = mix(face, vec3(0.), smoothstep(.075, .03, length(q - vec2(.385, .59))) * .5);
      face = mix(face, mix(vec3(.55, .34, .06), vec3(1., .87, .56), smoothstep(.045, -.03, length(q - vec2(.36, .63)) - .012)), smoothstep(.047, .043, brass));
    } else {
      float near = exp(-at.x * 1.25) * .82 + .34 * exp(-at.y * 1.1);
      face = mix(vec3(.3, .165, .03), vec3(1., .71, .27), min(1., near * (1. + flare * .3)));
      face = mix(face, face * .55, groove * .75);
    }
    // The edge by the handle is the first to be lit.
    face = mix(face, vec3(1., .75, .33), smoothstep(.022, .004, 1. - at.x) * smoothstep(0., .04, open) * .9);
    c = mix(c, face, smoothstep(hem, -hem * .4, off));
  }
  // A shut door shows a line of light all around.
  if (p.y > 0.) c += vec3(1., .66, .2) * exp(-pow(abs(arch(p, HALF)) * 90., 1.2)) * (1. - smoothstep(.02, .3, open)) * .9;
  c += vec3(1., .66, .24) * glow * exp(-max(0., arch(p, HALF)) * 5.) * .1 * (1. - dark);

  // Light that is too bright keeps its colour and turns pale, as it does on film.
  float most = max(c.r, max(c.g, c.b));
  if (most > 1.) c = mix(c / most, vec3(1.), min(.55, (most - 1.) * .6));
  c += (hash(gl_FragCoord.xy + fract(time)) - .5) / 90.;
  gl_FragColor = vec4(c, 1.);
}`;

export interface View {
  /** the point we look at, on the middle of the door, in pixels from the top left */
  x: number;
  y: number;
  /** how wide the door is, in pixels */
  unit: number;
  /** 0 shut, 1 open */
  open: number;
  /** 0 is the lit room, 1 is what the eye sees once it is used to the dark */
  dark: number;
  /** 1 as money goes in, and back to 0 */
  flare: number;
}

/** The height we look from, in door widths. The rest of the page puts things on the ground with it. */
export const EYE = 0.78;

export class Wall {
  private gl: WebGLRenderingContext;
  private at: Record<string, WebGLUniformLocation | null> = {};
  private ratio = 1;
  /** how far the picture is from the eye, in pixels */
  lens = 1;

  /** Throws when WebGL is not there. The picture below is for that. */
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
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('the wall did not compile');
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const p = gl.getAttribLocation(program, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    for (const name of ['size', 'eye', 'unit', 'lens', 'open', 'time', 'dark', 'flare']) this.at[name] = gl.getUniformLocation(program, name);
    this.fit();
  }

  fit() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    this.ratio = Math.min(w < 900 ? 2 : 1.5, devicePixelRatio || 1);
    this.canvas.width = Math.round(w * this.ratio);
    this.canvas.height = Math.round(h * this.ratio);
    this.lens = h * 1.15;
  }

  draw(seconds: number, { x, y, unit, open, dark, flare }: View) {
    const { gl, at, ratio, canvas } = this;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(at.size, canvas.width, canvas.height);
    gl.uniform2f(at.eye, x * ratio, y * ratio);
    gl.uniform1f(at.unit, unit * ratio);
    gl.uniform1f(at.lens, this.lens * ratio);
    gl.uniform1f(at.open, open);
    gl.uniform1f(at.time, seconds % 3600);
    gl.uniform1f(at.dark, dark);
    gl.uniform1f(at.flare, flare);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/**
 * The same wall where there is no WebGL: a picture made with the shader above, with the door a
 * little open. The door is 200 wide in it, and the middle of its foot is at 1800, 1600.
 */
export class Picture {
  private img = Object.assign(new Image(), { src: picture, className: 'wall', alt: '' });

  constructor(canvas: HTMLCanvasElement) {
    canvas.replaceWith(this.img);
  }

  get lens() {
    return this.img.parentElement!.clientHeight * 1.15;
  }

  fit() {}

  draw(_: number, { x, y, unit }: View) {
    const k = unit / 200;
    this.img.style.transform = `translate(${x - 1800 * k}px, ${y + EYE * unit - 1600 * k}px) scale(${k})`;
  }
}
