/** The outline of a door leaf in perspective, for any angle it is open at. */

export const WIDTH = 78;
export const HEIGHT = 116;
const THICK = 4;
const RAIL = HEIGHT * 0.44;

type Point = [number, number];

/** Points up one side of an arch, over the top and down the other. */
function arch(inset = 0, from = inset): Point[] {
  const r = WIDTH / 2 - inset;
  const top = HEIGHT - WIDTH / 2;
  const curve = Array.from({ length: 27 }, (_, i): Point => {
    const a = Math.PI * (1 - i / 26);
    return [WIDTH / 2 + r * Math.cos(a), top + r * Math.sin(a)];
  });
  return [[inset, from], ...curve, [WIDTH - inset, from]];
}

const outline = arch();
const latch = outline.slice(14);
const upper = arch(9, RAIL);
const lower: Point[] = [[9, 9], [9, RAIL - 8], [WIDTH - 9, RAIL - 8], [WIDTH - 9, 9]];
const path = (points: Point[]) => `M${points.map((p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join('L')}Z`;

export interface Leaf {
  /** true while its outer face is the one we see */
  outer: boolean;
  face: string;
  back: string;
  edge: string;
  panels: string;
  knob: { x: number; y: number; rx: number };
  /** where the face starts and ends, for shading it */
  from: number;
  to: number;
}

/** `open` is 0 to 1. The leaf hangs on the left and swings towards us, a little past the wall. */
export function leaf(open: number): Leaf {
  const angle = open * Math.PI * 0.63;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  // The eye is 430 away, level with the middle of the door.
  const see = (depth: number) => ([along, up]: Point): Point => {
    const x = along * cos - depth * sin;
    const near = 430 / (430 - (along * sin - depth * cos));
    return [(x - WIDTH / 2) * near, -HEIGHT * 0.56 + (HEIGHT * 0.56 - up) * near];
  };
  const front = outline.map(see(0));
  const rear = outline.map(see(THICK));
  const outer = angle < Math.PI / 2 - 0.03;
  const [x, y] = see(-3.2)([WIDTH - 9.5, HEIGHT * 0.41]);
  const visible = see(outer ? 0 : THICK);
  return {
    outer,
    face: path(outer ? front : rear),
    back: path(outer ? rear : front),
    edge: path([...latch.map(see(0)), ...latch.map(see(THICK)).reverse()]),
    panels: path(upper.map(visible)) + path(lower.map(visible)),
    knob: { x, y, rx: 3.7 * Math.max(0.45, cos) },
    from: visible([0, 0])[0],
    to: visible([WIDTH, 0])[0],
  };
}
