/** Every screen size that matters, and what can go wrong with the layout on one. */
import type { Page } from '@playwright/test';
import { expect } from './golfer.ts';

export const SIZES = [
  [320, 568, 'the smallest phone'],
  [360, 640, 'a small Android phone'],
  [390, 844, 'an ordinary iPhone'],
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
    ({ wide }) => {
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
        target.scrollIntoView({ block: 'center' });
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

export async function check(page: Page, where: string): Promise<void> {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect.soft(await faults(page), where).toEqual([]);
}
