/** Every screen size that matters, and what can go wrong with the layout on one. */
import type { Page } from '@playwright/test';
import { expect } from './golfer.ts';

export const SIZES = [
  [320, 568, 'the smallest phone'],
  [360, 640, 'a small Android phone'],
  [390, 844, 'an ordinary iPhone'],
  [393, 700, 'the owner’s phone, in a browser with its bars showing'],
  [382, 600, 'an iPhone Duo closed, in Safari'],
  [466, 678, 'an iPhone Duo closed, full screen'],
  [669, 902, 'an iPhone Duo open, upright'],
  [951, 620, 'an iPhone Duo open, sideways'],
  [852, 393, 'an ordinary phone on its side'],
  [640, 360, 'a small phone on its side'],
] as const;
/** From here up the app shows two halves. */
export const WIDE = 700;

/** Everything wrong with the layout of what is on screen now. */
export const faults = (page: Page) =>
  page.evaluate(
    async ({ wide }) => {
      const out: string[] = [];
      const name = (el: Element) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`;
      const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 1;
      const root: Element = document.querySelector('dialog[open]') ?? document.body;

      // Sideways scrolling: the page itself, or any part of it. Only a table may scroll inside its own box.
      if (document.documentElement.scrollWidth > innerWidth) out.push(`the page is ${document.documentElement.scrollWidth} wide on a ${innerWidth} screen`);
      for (const el of root.querySelectorAll('*')) {
        if (!shown(el) || el instanceof SVGElement) continue;
        const scrolls = /auto|scroll/.test(getComputedStyle(el).overflowX);
        if (scrolls && el.scrollWidth > el.clientWidth + 1 && !el.querySelector(':scope > table')) out.push(`${name(el)} scrolls sideways`);
        const r = el.getBoundingClientRect();
        // Things stuck to places on the map go off the edge of it with those places.
        if ((r.right > innerWidth + 1 || r.left < -1) && !el.closest('table, .maplibregl-marker') && r.height > 1) out.push(`${name(el)} runs off the side`);
      }

      for (const el of root.querySelectorAll<HTMLElement>('button, a[href], select, summary, input, [role="slider"]')) {
        if (!shown(el) || el.tabIndex < 0) continue;
        // A tick box, switch or choice is as big as the words around it that work it.
        const target = el.matches('input[type="radio"], input[type="checkbox"]') ? el.closest('label')! : el;
        // A link in the middle of a sentence is as tall as its line.
        const inSentence = el.matches('p a');
        const at = scrollY;
        const inside = target.closest('.hole-scroll');
        const was = inside?.scrollTop;
        target.scrollIntoView({ block: 'center' });
        // What says that there is more goes away as soon as it scrolls.
        if (scrollY !== at || inside?.scrollTop !== was) await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const r = target.getBoundingClientRect();
        if (!inSentence && (r.width < 43.5 || r.height < 43.5)) out.push(`${name(target)} is ${Math.round(r.width)}x${Math.round(r.height)}`);
        // The fold runs down the middle.
        if (wide && !target.closest('dialog') && r.left < innerWidth / 2 && r.right > innerWidth / 2) out.push(`${name(target)} crosses the fold`);
        // Scrolled to the middle or as near as it goes, a thumb on it must hit it and not a bar on top of it.
        const on = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!on || !(target.contains(on) || on.contains(el))) out.push(`${name(target)} is covered by ${on ? name(on) : 'nothing, it is off screen'}`);
      }
      window.scrollTo(0, 0);
      return [...new Set(out)];
    },
    { wide: page.viewportSize()!.width >= WIDE },
  );

/** Lines of the round's board that are cut across their letters, top or bottom, as it stands still. */
export const cutLines = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const el = document.querySelector('.hole-scroll');
    if (!el) return [];
    const box = el.getBoundingClientRect();
    const covers = [...document.querySelectorAll('.line-cover:not([hidden])')].map((c) => c.getBoundingClientRect());
    const lies = el.querySelector('.advice-lies');
    if (lies && getComputedStyle(lies).position === 'sticky') covers.push(lies.getBoundingClientRect());
    const range = document.createRange();
    const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const out: string[] = [];
    /** Only for a screen reader. */
    const clipped = (x: Element | null): boolean => !!x && x !== el && (getComputedStyle(x).clipPath !== 'none' || x.matches('.sr') || clipped(x.parentElement));
    for (let n = words.nextNode(); n; n = words.nextNode()) {
      const p = n.parentElement!;
      if (!n.nodeValue!.trim() || !p.checkVisibility() || clipped(p)) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        // The letters themselves are inside their line, with some air above and below.
        const [top, bottom] = [r.top + r.height * 0.17, r.bottom - r.height * 0.05];
        if (r.width < 2) continue;
        const hidden = (y: number) => y < box.top || y > box.bottom || covers.some((c) => !(p.closest('.advice-lies') && c.top === lies?.getBoundingClientRect().top) && y > c.top && y < c.bottom);
        if (hidden(top) !== hidden(bottom)) out.push(`“${n.nodeValue!.trim().slice(0, 40)}” from ${Math.round(r.top)} to ${Math.round(r.bottom)}, board to ${Math.round(box.bottom)}`);
      }
    }
    // A bar for scrolling sideways goes over the last line on a phone.
    if (el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX)) out.push(`${el.scrollWidth - el.clientWidth} px too wide: ${[...el.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > box.right + 0.1).map((x) => x.className || x.tagName).slice(0, 4).join(', ')}`);
    return out;
  });

export async function check(page: Page, where: string): Promise<void> {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect.soft(await faults(page), where).toEqual([]);
}
