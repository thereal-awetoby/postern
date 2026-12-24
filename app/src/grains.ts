/**
 * Breaks an amount into grains and carries them through a door.
 *
 * Every grain is a small cell of the real text, so a number that is standing still is
 * indistinguishable from the one on the page, and the grains always add up to it.
 */

interface Glyph {
  char: string;
  x: number;
  y: number;
  size: number;
  ink: string;
  alpha: number;
}

interface Cell {
  /** where it belongs, in page pixels */
  x: number;
  y: number;
  /** the same place in its picture, in device pixels */
  px: number;
  py: number;
  at: number;
  took: number;
  a: number;
  b: number;
  off: boolean;
}

interface Picture {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  left: number;
  top: number;
  /** the side of one cell, in device pixels */
  step: number;
  cells: Cell[];
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(' ')})`;
const LAMP = [255, 185, 43];
const PAPER = [241, 241, 236];

export function read(inner: HTMLElement): Glyph[] {
  return [...inner.querySelectorAll<HTMLElement>('[data-g]')].map((g) => {
    const box = g.getBoundingClientRect();
    const style = getComputedStyle(g);
    const size = parseFloat(style.fontSize);
    const alpha = parseFloat(getComputedStyle(g.parentElement!).opacity);
    // The font's ascent is exactly one em, so the baseline is one em below the top of the box.
    return { char: g.textContent!, x: box.left, y: box.top + size, size, ink: style.color, alpha };
  });
}

export class Grains {
  private ctx: CanvasRenderingContext2D;
  private ratio = 1;
  private frame = 0;
  private ended = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.fit();
  }

  fit() {
    this.ratio = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(innerWidth * this.ratio);
    this.canvas.height = Math.round(innerHeight * this.ratio);
  }

  /** Wipes the canvas. A crossing that is still running ends here. */
  clear() {
    cancelAnimationFrame(this.frame);
    this.ended();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private picture(glyphs: Glyph[], filled = true): Picture | null {
    if (!glyphs.length) return null;
    const { ratio } = this;
    const left = Math.floor(Math.min(...glyphs.map((g) => g.x)) - 4);
    const top = Math.floor(Math.min(...glyphs.map((g) => g.y - g.size)));
    const right = Math.max(...glyphs.map((g) => g.x + g.size));
    const bottom = Math.max(...glyphs.map((g) => g.y + g.size * 0.3));
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil((right - left) * ratio);
    canvas.height = Math.ceil((bottom - top) * ratio);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.scale(ratio, ratio);
    for (const g of glyphs) {
      ctx.font = `500 ${g.size}px "Overused Grotesk"`;
      ctx.fillStyle = g.ink;
      ctx.globalAlpha = g.alpha;
      ctx.fillText(g.char, g.x - left, g.y - top);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;

    const step = Math.max(2, Math.round((Math.max(...glyphs.map((g) => g.size)) / 46) * ratio));
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const cells: Cell[] = [];
    for (let py = 0; py < canvas.height; py += step) {
      for (let px = 0; px < canvas.width; px += step) {
        let ink = 0;
        for (let v = 0; v < step && py + v < canvas.height; v++) {
          for (let u = 0; u < step && px + u < canvas.width; u++) ink = Math.max(ink, data[((py + v) * canvas.width + px + u) * 4 + 3]);
        }
        if (ink < 24) continue;
        cells.push({ px, py, x: left + (px + step / 2) / ratio, y: top + (py + step / 2) / ratio, at: 0, took: 1, a: Math.random(), b: Math.random(), off: false });
      }
    }
    if (!filled) ctx.clearRect(0, 0, canvas.width, canvas.height);
    return { canvas, ctx, left, top, step, cells };
  }

  private paint(p: Picture) {
    this.ctx.drawImage(p.canvas, p.left * this.ratio, p.top * this.ratio);
  }

  /** Grains of one colour are drawn as one path. */
  private dots(groups: Map<string, number[]>) {
    const { ctx } = this;
    for (const [color, list] of groups) {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < list.length; i += 3) {
        ctx.moveTo(list[i] + list[i + 2], list[i + 1]);
        ctx.arc(list[i], list[i + 1], list[i + 2], 0, 6.2832);
      }
      ctx.fill();
    }
  }

  /** Runs `draw` with the milliseconds since the start until it says it is finished. */
  private run(draw: (t: number) => boolean) {
    this.clear();
    return new Promise<void>((done) => {
      this.ended = done;
      let start = 0;
      const tick = (now: number) => {
        start ||= now;
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        if (draw(now - start)) done();
        else this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    });
  }

  /**
   * An amount leaves the public side, goes in at the door, and becomes the new total on the
   * other side. Digits that do not change stay where they are.
   */
  cross(out: Glyph[], before: Glyph[], after: Glyph[], door: DOMRect) {
    const same = (g: Glyph, list: Glyph[]) => list.some((o) => o.char === g.char && Math.abs(o.x - g.x) < 0.5 && o.size === g.size);
    const leaving = this.picture(out)!;
    const fading = this.picture(before.filter((g) => !same(g, after)));
    const target = after.filter((g) => !same(g, before));
    const next = this.picture(target)!;
    const settled = this.picture(target, false)!;
    const { ratio } = this;

    const span = Math.max(1, door.left - leaving.left);
    for (const c of leaving.cells) {
      const far = clamp((door.left - c.x) / span);
      c.at = far * 520 + c.a * 300;
      c.took = 520 + far * 260 + c.b * 180;
    }
    for (const c of next.cells) {
      c.at = 620 + c.a * 720;
      c.took = 620 + c.b * 420;
    }
    const last = Math.max(...next.cells.map((c) => c.at + c.took));
    const mouth = door.left + door.width * 0.58;
    const sill = door.bottom;

    return this.run((t) => {
      const groups = new Map<string, number[]>();
      const put = (color: string, x: number, y: number, r: number) => {
        const list = groups.get(color) ?? groups.set(color, []).get(color)!;
        list.push(x * ratio, y * ratio, r);
      };

      for (const c of leaving.cells) {
        const p = (t - c.at) / c.took;
        if (p <= 0) continue;
        if (!c.off) {
          c.off = true;
          leaving.ctx.clearRect(c.px, c.py, leaving.step, leaving.step);
        }
        if (p >= 1) continue;
        const e = p * p * (1.6 - 0.6 * p);
        const swell = Math.sin(p * Math.PI);
        const x = c.x + (mouth + (c.a - 0.5) * door.width * 0.5 - c.x) * e;
        const y = c.y + (sill - door.height * (0.08 + c.b * 0.42) - c.y) * e - swell * (6 + c.b * 26) + Math.sin(p * 5 + c.a * 9) * swell * 7;
        put('#121311', x, y, leaving.step * (0.62 - 0.3 * p) * (0.7 + c.b * 0.5));
      }
      this.paint(leaving);

      if (fading) {
        this.ctx.globalAlpha = 1 - clamp((t - 700) / 420);
        this.paint(fading);
        this.ctx.globalAlpha = 1;
      }

      for (const c of next.cells) {
        const p = (t - c.at) / c.took;
        if (p <= 0) continue;
        if (p >= 1) {
          if (!c.off) {
            c.off = true;
            settled.ctx.drawImage(next.canvas, c.px, c.py, next.step, next.step, c.px, c.py, next.step, next.step);
          }
          continue;
        }
        // Out along the light on the floor, then across to the digit it belongs to.
        const e = 1 - (1 - p) ** 3;
        const x0 = mouth + (c.a - 0.5) * door.width * 0.62;
        const reach = door.height * (0.5 + c.b * 0.5);
        const x1 = x0 - reach * 0.6;
        const y1 = sill + reach;
        const x = (1 - e) ** 2 * x0 + 2 * (1 - e) * e * x1 + e * e * c.x;
        const y = (1 - e) ** 2 * sill + 2 * (1 - e) * e * y1 + e * e * c.y;
        put(mix(LAMP, PAPER, Math.round(clamp((p - 0.35) / 0.6) * 6) / 6), x, y, next.step * (0.34 + 0.24 * p) * (0.7 + c.b * 0.5));
      }
      this.paint(settled);
      this.dots(groups);
      return t > last;
    });
  }

  /** Takes an amount apart by hand: `at(0)` is whole, `at(1)` has left through the exit. */
  pour(glyphs: Glyph[], exit: DOMRect) {
    this.clear();
    const whole = this.picture(glyphs)!;
    const shown = this.picture(glyphs)!;
    const { ratio } = this;
    const { step, left } = whole;
    const width = whole.canvas.width / ratio;
    for (const c of shown.cells) c.at = clamp((c.x - left) / width) * 0.5 + c.a * 0.22;
    let progress = 0;
    let live = true;
    const draw = (now: number) => {
      if (!live) return;
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      const list: number[] = [];
      for (const c of shown.cells) {
        const q = clamp((progress - c.at) / 0.28);
        const off = q > 0;
        if (off !== c.off) {
          c.off = off;
          if (off) shown.ctx.clearRect(c.px, c.py, step, step);
          else shown.ctx.drawImage(whole.canvas, c.px, c.py, step, step, c.px, c.py, step, step);
        }
        if (!off || q >= 1) continue;
        const e = q * q;
        const drift = Math.sin(q * Math.PI) * 9;
        const x = c.x + (exit.left + exit.width * (0.2 + 0.6 * c.b) - c.x) * e + Math.sin(now * 0.0021 + c.a * 20) * drift;
        const y = c.y + (exit.top + 6 - c.y) * e + Math.cos(now * 0.0017 + c.b * 20) * drift;
        list.push(x * ratio, y * ratio, step * (0.6 - 0.28 * q) * (0.7 + c.b * 0.5));
      }
      this.paint(shown);
      this.dots(new Map([['#f1f1ec', list]]));
      this.frame = requestAnimationFrame(draw);
    };
    this.frame = requestAnimationFrame(draw);
    return {
      at: (p: number) => {
        progress = p;
      },
      stop: () => {
        live = false;
        this.clear();
      },
    };
  }
}
