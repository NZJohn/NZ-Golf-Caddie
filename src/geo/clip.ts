import type { Box, Ring } from './geo.ts';

type P = [number, number];

/** Clip a closed ring to a box (Sutherland–Hodgman). Keeps lakes and forests from bloating a course file. */
export function clipRing(ring: Ring<P>, box: Box): Ring<P> {
  const cut = (pts: P[], inside: (p: P) => boolean, cross: (a: P, b: P) => P): P[] => {
    const out: P[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length]!;
      const b = pts[i]!;
      if (inside(b)) {
        if (!inside(a)) out.push(cross(a, b));
        out.push(b);
      } else if (inside(a)) out.push(cross(a, b));
    }
    return out;
  };
  const atX = (x: number) => (a: P, b: P): P => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])];
  const atY = (y: number) => (a: P, b: P): P => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y];
  let pts = ring.slice(0, -1);
  pts = cut(pts, (p) => p[0] >= box.minX, atX(box.minX));
  pts = cut(pts, (p) => p[0] <= box.maxX, atX(box.maxX));
  pts = cut(pts, (p) => p[1] >= box.minY, atY(box.minY));
  pts = cut(pts, (p) => p[1] <= box.maxY, atY(box.maxY));
  return pts.length >= 3 ? [...pts, pts[0]!] : [];
}
