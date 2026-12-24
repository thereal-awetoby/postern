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
const INK = [23, 23, 26];
const FLAME = [214, 122, 0];
const HOT = [255, 206, 104];
const PAPER = [247, 245, 239];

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
  private ended = (_whole: boolean) => {};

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
    this.ended(false);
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
        const [x, y, r] = [list[i], list[i + 1], list[i + 2]];
        // At this size nobody can tell a circle from a square, and squares are far cheaper.
        if (r < 1.3) ctx.rect(x - r * 0.89, y - r * 0.89, r * 1.78, r * 1.78);
        else {
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, 6.2832);
        }
      }
      ctx.fill();
    }
  }

  /** Runs `draw` with the milliseconds since the start until it says it is finished. False if it was cut short. */
  private run(draw: (t: number) => boolean) {
    this.clear();
    return new Promise<boolean>((done) => {
      this.ended = done;
      let start = 0;
      const tick = (now: number) => {
        start ||= now;
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        if (draw(now - start)) done(true);
        else this.frame = requestAnimationFrame(tick);
      };
      this.frame = requestAnimationFrame(tick);
    });
  }

  /**
   * An amount leaves the public side, falls in at the door, and becomes the new total on the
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

    const middle = door.left + door.width / 2;
    const sill = door.bottom;
    const span = leaving.canvas.width / ratio / 2;
    const tall = leaving.canvas.height / ratio;
    for (const c of leaving.cells) {
      // The bottom of the middle goes first, and the ends are drawn in after it.
      const far = clamp(Math.abs(c.x - middle) / span);
      c.at = far * 340 + (1 - (c.y - leaving.top) / tall) * 170 + c.a * 230;
      c.took = 560 + far * 200 + c.b * 200;
    }
    for (const c of next.cells) {
      c.at = 640 + c.a * 700;
      c.took = 640 + c.b * 420;
    }
    const last = Math.max(...next.cells.map((c) => c.at + c.took));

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
        const swell = Math.sin(p * Math.PI);
        const across = p * p * (3 - 2 * p);
        const down = p * p * (1.7 - 0.7 * p);
        const x = c.x + (middle + (c.a - 0.5) * door.width * 0.66 - c.x) * across + Math.sin(p * 6 + c.b * 9) * swell * 9;
        const y = c.y + (sill - door.height * (0.03 + c.b * 0.3) - c.y) * down - swell * c.a * 16;
        const inside = Math.round(clamp((p - 0.66) / 0.3) * 5) / 5;
        put(mix(INK, FLAME, inside), x, y, leaving.step * (0.62 - 0.34 * p) * (0.7 + c.b * 0.5));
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
        // Down the light on the floor, past the digit it belongs to, and back up into place.
        const e = 1 - (1 - p) ** 3;
        const x0 = middle + (c.a - 0.5) * door.width * 0.8;
        const x1 = x0 + (c.x - x0) * 0.4;
        const y1 = c.y + 30 + c.b * 60;
        const x = (1 - e) ** 2 * x0 + 2 * (1 - e) * e * x1 + e * e * c.x;
        const y = (1 - e) ** 2 * sill + 2 * (1 - e) * e * y1 + e * e * c.y;
        put(mix(HOT, PAPER, Math.round(clamp((p - 0.3) / 0.6) * 6) / 6), x, y, next.step * (0.34 + 0.24 * p) * (0.7 + c.b * 0.5));
      }
      this.paint(settled);
      this.dots(groups);
      return t > last;
    });
  }

  /**
   * Turns an amount into drifting dust, for people who may not read it. The dust follows
   * `anchor` as it moves. The function it returns gathers it into the amount again.
   */
  cover(glyphs: Glyph[], anchor: Element, moves: boolean) {
    this.clear();
    const whole = this.picture(glyphs)!;
    const start = anchor.getBoundingClientRect();
    const { ratio } = this;
    let began = 0;
    let gathered = 0;
    let last = 0;
    let done = () => {};
    const draw = (now: number) => {
      began ||= now;
      // It drifts slowly, so thirty times a second is enough once it is loose.
      if (moves && !gathered && now - began > 1400 && now - last < 30) {
        this.frame = requestAnimationFrame(draw);
        return;
      }
      last = now;
      const t = now / 1000;
      const loose = !moves ? 1 : gathered ? 1 - clamp((now - gathered) / 420) : clamp((now - began) / 620);
      const e = loose * loose * (3 - 2 * loose);
      const rect = anchor.getBoundingClientRect();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      const groups = [[], [], []] as number[][];
      for (const c of whole.cells) {
        const turn = t * (0.5 + c.b) + c.a * 40;
        const x = c.x + rect.left - start.left + Math.sin(turn * 1.3) * e * (3 + c.a * 9);
        const y = c.y + rect.top - start.top + Math.cos(turn) * e * (2 + c.b * 7);
        const shine = 0.5 + 0.5 * Math.sin(t * (1.5 + c.a * 3) + c.b * 60);
        groups[shine > 0.8 ? 2 : shine > 0.4 ? 1 : 0].push(x * ratio, y * ratio, whole.step * (0.62 - 0.32 * e) * (0.7 + c.b * 0.4));
      }
      const faint = [0.2, 0.45, 0.95];
      this.dots(new Map(groups.map((list, i) => [`rgb(247 245 239 / ${(1 - e + faint[i] * e).toFixed(2)})`, list])));
      if (gathered && loose <= 0) return done();
      if (!moves) return;
      this.frame = requestAnimationFrame(draw);
    };
    this.frame = requestAnimationFrame(draw);
    return () =>
      new Promise<void>((resolve) => {
        if (!moves) return resolve();
        done = resolve;
        this.ended = () => resolve();
        gathered = performance.now();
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
        const y = c.y + (exit.top + exit.height / 2 - c.y) * e + Math.cos(now * 0.0017 + c.b * 20) * drift;
        list.push(x * ratio, y * ratio, step * (0.6 - 0.28 * q) * (0.7 + c.b * 0.5));
      }
      this.paint(shown);
      this.dots(new Map([['#f7f5ef', list]]));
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
