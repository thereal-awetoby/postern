import { Grains, read } from '../grains';
import { leaf, type Leaf } from '../leaf';
import { Light } from '../light';
import { find } from './find';
import { EYE, Picture, Wall, type View } from './wall';
import usdc from '../tokens/usdc.svg';
import usdt from '../tokens/usdt.svg';

const $ = <T extends Element = HTMLElement>(what: string, from: ParentNode = document) => from.querySelector<T>(what)!;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (n: number) => Math.min(1, Math.max(0, n));
/** 0 before `from`, 1 after `to`, and smooth in between. */
const ramp = (from: number, to: number, n: number) => {
  const t = clamp((n - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/** Runs `draw` while the element can be seen. It gets the seconds since the page was opened. */
function whileSeen(element: Element, draw: (now: number) => void) {
  let frame = 0;
  const loop = (now: number) => {
    draw(now / 1000);
    frame = requestAnimationFrame(loop);
  };
  new IntersectionObserver(([{ isIntersecting }]) => {
    cancelAnimationFrame(frame);
    if (!isIntersecting) return;
    if (still) draw(1);
    else frame = requestAnimationFrame(loop);
  }).observe(element);
}

/** Nothing, where there is no WebGL. */
function lit<T>(make: () => T): T | null {
  try {
    return make();
  } catch {
    return null;
  }
}

const top = $('.top');
const walk = $('.walk');
const view = $('.view');
const painted = $('.painted');
const says = [...document.querySelectorAll<HTMLElement>('.says')];

/** Payments that people make while we look, on their way over the ground and in at the door. */
const paid = [
  [250, usdt],
  [80, usdc],
  [1450, usdt],
  [600, usdc],
  [340, usdt],
] as const;
const EVERY = 2.5;
const TAKES = 3.4;
const coins = Array.from({ length: 2 }, () => {
  const coin = document.createElement('span');
  coin.append(new Image(), new Text());
  $('.coins').append(coin);
  return { coin, turn: NaN };
});

/** Where the door stands in a screen: next to the words, or below them where there is no room for that. */
function stand(screen: HTMLElement, words: HTMLElement, low: number) {
  const { clientWidth: w, clientHeight: h } = screen;
  const wide = w >= 900 || w > h * 1.3;
  const ground = h * (wide ? 0.815 : low);
  const free = ground - words.offsetTop - words.offsetHeight - 16;
  const unit = wide ? Math.min(w * 0.15, h * 0.27) : Math.min(w * 0.42, h * 0.23, free / 1.7);
  return { w, h, unit, x: w * (wide ? 0.755 : 0.5), y: ground - EYE * unit };
}

/** The same before anyone moves, and how close the door gets. */
function layout() {
  const { w, h, unit, x, y } = stand(view, painted.lastElementChild as HTMLElement, 0.895);
  painted.style.setProperty('--x0', `${x}px`);
  painted.style.setProperty('--y0', `${y}px`);
  return { w, h, x, y, unit, close: 3.6 * Math.max(h, w * 0.58) };
}

function outside() {
  const canvas = $<HTMLCanvasElement>('.wall', view);
  const drawn = lit(() => new Wall(canvas));
  const wall = drawn ?? new Picture(canvas);
  // A picture cannot open its door, so there is no walk up to it.
  walk.toggleAttribute('data-short', !drawn);
  const short = still || !drawn;
  let at = layout();
  let flare = 0;
  addEventListener('resize', () => {
    at = layout();
    wall.fit();
  });

  whileSeen(view, (now) => {
    const { w, h } = at;
    const gone = short ? 0 : clamp(-walk.getBoundingClientRect().top / (walk.offsetHeight - h));
    const zoom = ramp(0.03, 0.9, gone);
    const unit = at.unit * (at.close / at.unit) ** zoom;
    // As it gets closer, the door moves to the middle of what we see.
    const middle = (1 - at.unit / unit) / (1 - at.unit / at.close);
    const eye: View = {
      x: at.x + (w / 2 - at.x) * middle,
      y: at.y + (h * 0.52 - at.y) * middle,
      unit,
      open: 0.13 + 0.87 * ramp(0, 0.42, gone),
      dark: ramp(0.84, 1, gone),
      flare,
    };
    flare *= 0.94;
    if (!still) pay(now, gone, eye, wall.lens);
    wall.draw(now, eye);

    const k = unit / at.unit;
    const set = (name: string, value: string | number) => painted.style.setProperty(name, String(value));
    set('--k', k.toFixed(4));
    set('--dx', `${(eye.x - at.x).toFixed(1)}px`);
    set('--dy', `${(eye.y - at.y).toFixed(1)}px`);
    set('--seen', (1 - ramp(1.04, 1.36, k)).toFixed(3));
    painted.inert = k > 1.36;
    const step = gone < 0.18 || gone > 0.86 ? -1 : gone < 0.32 ? 0 : gone < 0.42 ? -1 : gone < 0.66 ? 1 : 2;
    says.forEach((s, i) => s.toggleAttribute('data-now', i === step));
  });

  function pay(now: number, gone: number, eye: View, lens: number) {
    const far = lens / eye.unit;
    coins.forEach((c, i) => {
      const clock = now / EVERY + 0.35 + i;
      const turn = Math.floor(clock / coins.length) * coins.length;
      const t = (clock - turn) * (EVERY / TAKES);
      if (c.turn !== turn) {
        c.turn = turn;
        const [usd, logo] = paid[(turn + i) % paid.length];
        ($('img', c.coin) as HTMLImageElement).src = logo;
        c.coin.lastChild!.textContent = `${usd.toLocaleString('en-US')} ${logo === usdt ? 'USDT' : 'USDC'}`;
      }
      if (t >= 1 || t < 0 || gone > 0.4) return void (c.coin.style.opacity = '0');
      // From somewhere behind us, over the ground, and in at the door.
      const e = t * t * (1.7 - 0.7 * t);
      const z = (1 - e) * Math.min(3.1, far * 0.62) - 0.4 * e;
      const luck = ((turn + i) * 0.37) % 1;
      // Not over the words, which stand on the left of a wide screen.
      const side = at.x > at.w * 0.6 ? luck - 0.35 : (i ? 1 : -1) * (0.55 + luck * 0.7);
      const x = side * (1 - e) ** 1.4;
      const height = 0.2 + 0.12 * Math.sin(t * Math.PI) + e * 0.12;
      const near = lens / (far - z);
      const size = near / at.unit;
      if (t > 0.93) flare = Math.max(flare, 1);
      c.coin.style.opacity = String(Math.min(1, t * 9) * (1 - clamp((t - 0.9) / 0.1)) * (1 - ramp(0.3, 0.4, gone)));
      c.coin.style.transform = `translate(${eye.x + x * near}px, ${eye.y + (EYE - height) * near}px) translate(-50%, -50%) scale(${(size / 3).toFixed(4)})`;
    });
  }
}

/** The light that comes in with us, and a balance that only its owner can read. */
function inside() {
  const canvas = $<HTMLCanvasElement>('.beam');
  const beam = lit(() => new Light(canvas));
  canvas.toggleAttribute('data-still', !beam);
  addEventListener('resize', () => beam?.fit());
  whileSeen(canvas, (now) => {
    const w = canvas.clientWidth;
    beam?.draw(now, { open: 1, flare: 0, width: Math.min(230, w * 0.34), at: w / 2 });
  });

  const sum = $('.sum');
  const figure = $('[aria-hidden]', sum);
  const glyph = (c: string) => {
    const g = Object.assign(document.createElement('span'), { textContent: c });
    g.dataset.g = '';
    return g;
  };
  const cents = document.createElement('small');
  cents.append(...[...'.90'].map(glyph));
  figure.append(...[...'$3,479'].map(glyph), cents);

  const grains = new Grains($<HTMLCanvasElement>('.grains'));
  addEventListener('resize', () => grains.fit());
  const [you, stranger] = document.querySelectorAll<HTMLButtonElement>('.sides button');
  let gather: (() => Promise<void>) | undefined;
  const look = async (outsider: boolean) => {
    if (outsider === !!gather) return;
    you.ariaPressed = String(!outsider);
    stranger.ariaPressed = String(outsider);
    if (outsider) {
      gather = grains.cover(read(figure), figure, !still);
      sum.dataset.dust = '';
      $('.sr', sum).textContent = 'Nothing a stranger can read';
    } else {
      const done = gather!;
      gather = undefined;
      await done();
      delete sum.dataset.dust;
      grains.clear();
      $('.sr', sum).textContent = '$3,479.90';
    }
  };
  you.onclick = () => look(false);
  stranger.onclick = () => look(true);
}

/** Doors that say how much someone may do. Without one, there is only wall. */
function arches() {
  const shape = (grow: number) => {
    const w = 78 + grow;
    const h = 116 + grow / 2;
    return `M${-w / 2} 0V${-(h - w / 2)}a${w / 2} ${w / 2} 0 0 1 ${w} 0V0z`;
  };
  document.querySelectorAll<SVGSVGElement>('.arch').forEach((svg, i) => {
    if (svg.dataset.open === undefined) {
      svg.innerHTML = `<path d="${shape(12)}" fill="#e6e3dc"/><path d="${shape(0)}" fill="#eeece7"/>`;
      return;
    }
    const l: Leaf = leaf(Number(svg.dataset.open));
    svg.innerHTML = `<defs>
      <radialGradient id="room${i}" gradientUnits="userSpaceOnUse" cx="0" cy="4" r="126" gradientTransform="scale(.74 1)"><stop stop-color="#fff8e8"/><stop offset=".25" stop-color="#ffe7b4"/><stop offset=".5" stop-color="#ffc75f"/><stop offset=".8" stop-color="#ffa91f"/><stop offset="1" stop-color="#ee9410"/></radialGradient>
      <linearGradient id="skin${i}" gradientUnits="userSpaceOnUse" x1="${l.from}" x2="${l.to}">${l.outer ? '<stop stop-color="#34353a"/><stop offset="1" stop-color="#141517"/>' : '<stop stop-color="#ffbf55"/><stop offset="1" stop-color="#8f5a10"/>'}</linearGradient>
    </defs>
    <path d="${shape(12)}" fill="#fff"/><path d="${shape(0)}" fill="url(#room${i})"/>
    <path d="${l.back}" fill="#5c3a0a"/><path d="${l.edge}" fill="#ffc261"/><path d="${l.face}" fill="url(#skin${i})"/>
    <path d="${l.panels}" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="1.2"/>
    ${l.outer ? `<ellipse cx="${l.knob.x}" cy="${l.knob.y}" rx="${l.knob.rx}" ry="3.7" fill="#dba63e"/>` : ''}`;
  });
}

/** The door at the end. It opens for whoever wants to go in. */
function end() {
  const foot = $('.end');
  const canvas = $<HTMLCanvasElement>('.wall', foot);
  const wall = lit(() => new Wall(canvas)) ?? new Picture(canvas);
  let open = 0.06;
  let wants = 0.06;
  const go = $('.open', foot);
  const near = (yes: boolean) => () => (wants = yes ? 0.62 : 0.06);
  go.onpointerenter = go.onfocus = near(true);
  go.onpointerleave = go.onblur = near(false);
  addEventListener('resize', () => wall.fit());
  whileSeen(foot, (now) => {
    open += (wants - open) * 0.07;
    const { x, y, unit } = stand(foot, go, 0.815);
    wall.draw(now, { x, y, unit, open, dark: 0, flare: 0 });
  });
}

/** The bar on top takes the colour of what is under it. Its button comes once the big one is gone. */
function bar() {
  const dark = $('.inside');
  const beam = $('.beam');
  const foot = $('.end');
  const paint = () => {
    const under = (e: Element) => e.getBoundingClientRect().top < 48;
    const left = dark.getBoundingClientRect().bottom < 92;
    const short = still || walk.hasAttribute('data-short');
    const dusk = short ? under(dark) : walk.getBoundingClientRect().bottom < innerHeight + (walk.offsetHeight - innerHeight) * 0.125;
    // Without the walk, the words and the door go up under the bar.
    const day = left || (short && !dusk && scrollY > 24);
    top.dataset.over = under(foot) ? 'wall' : day ? 'day' : beam.getBoundingClientRect().bottom < 90 ? 'night' : dusk ? 'beam' : 'wall';
    top.toggleAttribute('data-past', scrollY > innerHeight * 0.7);
    top.toggleAttribute('data-end', foot.getBoundingClientRect().top < innerHeight * 0.45);
  };
  addEventListener('scroll', paint, { passive: true });
  paint();
}

outside();
inside();
arches();
find($('.find'));
end();
bar();
