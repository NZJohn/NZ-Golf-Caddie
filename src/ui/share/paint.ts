/** Draws a scorecard and gives it back as a picture file. Nothing comes from the internet, so it works with no signal. */
import type { Picture } from './card.ts';
import { layOut, LOOK, type Drawing, type Op, type Weight } from './layout.ts';

const FAMILY = "-apple-system, BlinkMacSystemFont, 'Inter Variable', system-ui, sans-serif";
const font = (size: number, weight: Weight): string => `${weight} ${size}px ${FAMILY}`;

/** By hand, because older phones have no roundRect. */
function box(g: CanvasRenderingContext2D, o: Extract<Op, { op: 'box' }>): void {
  const { x, y, w, h } = o;
  const [a, b, c, d] = typeof o.r === 'number' ? [o.r, o.r, o.r, o.r] : o.r;
  g.beginPath();
  g.moveTo(x + a, y);
  g.arcTo(x + w, y, x + w, y + h, b);
  g.arcTo(x + w, y + h, x, y + h, c);
  g.arcTo(x, y + h, x, y, d);
  g.arcTo(x, y, x + w, y, a);
  g.closePath();
  if (o.fill) {
    g.fillStyle = o.fill;
    g.fill();
  }
  if (o.stroke) {
    g.strokeStyle = o.stroke;
    g.lineWidth = o.line ?? 2;
    g.stroke();
  }
}

export function paint(g: CanvasRenderingContext2D, d: Drawing): void {
  g.fillStyle = LOOK.page;
  g.fillRect(0, 0, d.width, d.height);
  g.textBaseline = 'alphabetic';
  for (const o of d.ops) {
    if (o.op === 'box') box(g, o);
    else if (o.op === 'dot') {
      g.beginPath();
      g.arc(o.x, o.y, o.r, 0, Math.PI * 2);
      g.fillStyle = o.fill;
      g.fill();
    } else {
      g.font = font(o.size, o.weight);
      g.fillStyle = o.fill;
      g.textAlign = o.align;
      // Half the height of a capital, so that numbers sit in the middle of their ring in either font.
      g.fillText(o.text, o.x, o.y + o.size * 0.36);
    }
  }
}

const FAILED = 'The phone couldn’t make the picture. Close the app fully, open it and try again.';
export async function makePicture(p: Picture, name: string): Promise<File> {
  // A canvas doesn't wait for a font. It would draw in another one, with other widths.
  await Promise.all(([400, 600, 700] as const).map((w) => document.fonts.load(font(40, w), JSON.stringify(p)))).catch(() => undefined);
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d');
  if (!g) throw new Error(FAILED);
  const drawing = layOut(p, (text, size, weight) => {
    g.font = font(size, weight);
    return g.measureText(text).width;
  });
  canvas.width = drawing.width;
  canvas.height = drawing.height;
  paint(g, drawing);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
  // Old iPhones keep a canvas's memory until it is made small.
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error(FAILED);
  return new File([blob], name, { type: 'image/png' });
}
