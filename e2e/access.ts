/** What makes a screen hard to see, hear or work, found by numbers. Each check gives the faults on the screen as it is now. */
import type { Page } from '@playwright/test';
import { goTo, sheet, sort, tap, taps } from './everywhere.ts';

// ---- Contrast ----

/** Takes the letters and icons off the screen, so what is behind them can be seen. */
const BARE = `
  *, *::before, *::after, ::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; caret-color: transparent !important; transition: none !important; }
  svg text { fill: transparent !important; stroke: transparent !important; }
`;
interface Mark {
  what: string;
  colour: [number, number, number, number];
  /** What it needs: 4.5, or 3 for big letters and icons. */
  need: number;
  box: [x: number, y: number, w: number, h: number];
  /** Which tenths of its height are in sight, from the top. */
  rows: boolean[];
  /** A halo round letters in a drawing, which is what they are read against. */
  halo?: [number, number, number, number] | undefined;
}

/** Letters and icons that don't stand out enough from what is really behind them, photos and see-through bars included. */
export async function faint(page: Page): Promise<string[]> {
  const once = await look(page);
  if (!once.length) return [];
  // Something may have moved between reading the letters and the picture. A real fault is still there.
  await page.waitForTimeout(400);
  const again = new Set((await look(page)).map((f) => f.replace(/:.*/, '')));
  return once.filter((f) => again.has(f.replace(/:.*/, '')));
}
async function look(page: Page): Promise<string[]> {
  const marks = await page.evaluate(() => {
    const root: Element = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
    const parse = (c: string): [number, number, number, number] => {
      const n = c.match(/[\d.]+/g)!.map(Number);
      const [r = 0, g = 0, b = 0, a = 1] = /^color\(srgb/.test(c) ? [n[0]! * 255, n[1]! * 255, n[2]! * 255, n[3]] : n;
      return [r, g, b, a];
    };
    const label = (el: Element, text: string) => `${el.closest('[class]')?.getAttribute('class')?.slice(0, 40) ?? el.tagName.toLowerCase()} "${text.trim().replace(/\s+/g, ' ').slice(0, 30)}"`;
    const seeThrough = (el: Element | null): number => (el ? Number(getComputedStyle(el).opacity) * seeThrough(el.parentElement) : 1);
    const marks: Mark[] = [];
    const add = (el: Element, r: DOMRect, colour: string, need: number, text: string, halo?: string) => {
      if (r.width < 2 || r.height < 4 || r.right < 0 || r.left > innerWidth) return;
      // Off means it can't be used now, and is meant to look it.
      if (el.closest(':disabled, [aria-disabled="true"], .sr') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
      // What lies under a bar isn't looked at until it has scrolled clear.
      const through = getComputedStyle(el).pointerEvents === 'none';
      const under = (x: number, y: number) => {
        const on = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y);
        // Taps go through a label on the map, so what is found there is the map, or the board over it.
        if (through) return !!on && !!el.closest('.map') && !el.closest('.map')!.contains(on);
        return !!on && !(el.contains(on) || on.contains(el) || on.closest('label') === (el.closest('label') ?? 0));
      };
      const clear = Array.from({ length: 10 }, (_, i) => ![0.03, 0.5, 0.97].some((x) => under(x, (i + 0.5) / 10)));
      // The line along the edge of a bar isn't part of it, and can be over the next two tenths.
      const rows = clear.map((c, i) => c && ![-2, -1, 1, 2].some((d) => clear[i + d] === false));
      if (r.top < 0 || r.bottom > innerHeight || rows.filter(Boolean).length < 3) return;
      const c = parse(colour);
      c[3] *= seeThrough(el);
      if (c[3] < 0.05) return;
      marks.push({ what: label(el, text), colour: c, need, rows, box: [Math.max(0, r.left), Math.max(0, r.top), Math.min(r.width, innerWidth - Math.max(0, r.left)), Math.min(r.height, innerHeight - Math.max(0, r.top))], halo: halo ? parse(halo) : undefined });
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent!;
      const el = n.parentElement!;
      if (!text.trim() || el.closest('script, style, option')) continue;
      const s = getComputedStyle(el);
      const size = parseFloat(s.fontSize);
      const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
      const range = document.createRange();
      range.selectNodeContents(n);
      const drawn = el instanceof SVGElement;
      const halo = drawn && s.paintOrder.startsWith('stroke') && parseFloat(s.strokeWidth) >= 3 ? s.stroke : undefined;
      for (const r of [...range.getClientRects()].slice(0, 3)) add(el, r, drawn ? s.fill : s.color, need, text, halo);
    }
    for (const el of root.querySelectorAll<HTMLInputElement>('input:not([type="radio"], [type="checkbox"], [type="file"]), textarea, select')) {
      const empty = 'placeholder' in el && !el.value;
      const s = getComputedStyle(el, empty ? '::placeholder' : null);
      add(el, el.getBoundingClientRect(), s.color, parseFloat(s.fontSize) >= 24 ? 3 : 4.5, el.value || (el as HTMLInputElement).placeholder || '');
    }
    for (const el of root.querySelectorAll('svg.icon')) add(el, el.getBoundingClientRect(), getComputedStyle(el).stroke, 3, el.getAttribute('class')!);
    return marks;
  });
  const style = await page.addStyleTag({ content: BARE });
  const picture = (await page.screenshot({ type: 'png', scale: 'css', animations: 'allow' })).toString('base64');
  await style.evaluate((el) => (el as Element).remove());
  return page.evaluate(
    async ([marks, picture]) => {
      const img = new Image();
      img.src = `data:image/png;base64,${picture}`;
      await img.decode();
      const g = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d', { willReadFrequently: true })!;
      g.drawImage(img, 0, 0);
      const light = (c: number[]): number => {
        const [r, gr, b] = c.slice(0, 3).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
        return 0.2126 * r + 0.7152 * gr + 0.0722 * b;
      };
      const against = (colour: number[], behind: number[]): number => {
        const a = colour[3]!;
        const [x, y] = [light(colour.slice(0, 3).map((v, i) => v * a + behind[i]! * (1 - a))), light(behind)];
        return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
      };
      const hex = (c: number[]) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
      const out: string[] = [];
      for (const m of marks) {
        const [x, y, w, h] = m.box.map(Math.round) as [number, number, number, number];
        if (w < 1 || h < 1) continue;
        let worst: [number, number[]][] = [];
        if (m.halo) worst = [[against(m.colour, m.halo), m.halo]];
        else {
          const { data } = g.getImageData(x, y, w, h);
          const step = Math.max(1, Math.floor((w * h) / 400));
          for (let i = 0; i < w * h; i += step) {
            if (!m.rows[Math.floor((Math.floor(i / w) / h) * 10)]) continue;
            const behind = [...data.slice(i * 4, i * 4 + 3)];
            worst.push([against(m.colour, behind), behind]);
          }
          worst.sort((a, b) => a[0] - b[0]);
        }
        // A tenth of it may be over an edge. More than that is a fault.
        const [ratio, behind] = worst[Math.floor(worst.length / 10)] ?? [99, [0, 0, 0]];
        if (ratio < m.need - 0.01) out.push(`${m.what}: ${ratio.toFixed(2)}, needs ${m.need} (${hex(m.colour)}${m.colour[3] < 0.99 ? ` at ${m.colour[3].toFixed(2)}` : ''} on ${hex(behind)})`);
      }
      return [...new Set(out)];
    },
    [marks, picture] as const,
  );
}

// ---- Names, roles and order ----

interface Node {
  nodeId: string;
  ignored: boolean;
  role?: { value: string };
  name?: { value: string };
  properties?: { name: string; value: { value: unknown } }[];
  parentId?: string;
  childIds?: string[];
  backendDOMNodeId?: number;
}
const NEED_NAMES = /^(button|link|textbox|searchbox|combobox|checkbox|radio|switch|slider|spinbutton|image|img|dialog|alertdialog|progressbar|radiogroup|navigation|region|ComboBoxSelect)$/i;

/** What a screen reader is told: the browser's own list of names and roles, in the order it reads them. */
export async function heard(page: Page): Promise<{ faults: string[]; order: string[] }> {
  const once = await listen(page);
  if (!once.faults.length) return once;
  // One screen may have been giving way to the next. A real fault is still there.
  await page.waitForTimeout(600);
  return listen(page);
}
async function listen(page: Page): Promise<{ faults: string[]; order: string[] }> {
  await page.waitForFunction(() => document.querySelector('h1, dialog[open]'), null, { timeout: 5000 }).catch(() => undefined);
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as unknown as { nodes: Node[] };
  await cdp.detach();
  const by = new Map(nodes.map((n) => [n.nodeId, n]));
  const faults: string[] = [];
  const order: string[] = [];
  let heading = 0;
  let under = '';
  let firsts = 0;
  const mains: string[] = [];
  /** The named parts of the page that hold what is being read. */
  const within: string[] = [];
  const told: string[] = [];
  const visit = (n: Node) => {
    const role = n.role?.value ?? '';
    const name = (n.name?.value ?? '').trim();
    const has = (p: string) => n.properties?.find((x) => x.name === p)?.value.value;
    if (!n.ignored) {
      if (NEED_NAMES.test(role) && !name) faults.push(`a ${role} has no name`);
      if (role === 'main') mains.push(name);
      if (role === 'heading') {
        const level = Number(has('level'));
        if (level === 1) firsts++;
        if (heading && level > heading + 1) faults.push(`heading "${name}" goes from level ${heading} to ${level}`);
        // A sheet starts at the second level: the page behind it has the first.
        if (!heading && level > (within.some((w) => /^(alert)?dialog/i.test(w)) ? 2 : 1)) faults.push(`the first heading, "${name}", is level ${level}`);
        if (!name) faults.push('a heading has no words');
        heading = level;
        under = name;
      }
      if (/button|link|textbox|searchbox|slider|switch|radio|heading|image|img|dialog|region|main|navigation|status|alert|group|StaticText/i.test(role) && name) order.push(`${role}: ${name}`);
      if (/^(button|link|textbox|switch)$/.test(role) && name) told.push(`${role}: ${name}${within.length ? `, in ${within.at(-1)}` : ''}${under ? `, under ${under}` : ''}`);
    } else if (has('focusable') && has('hidden') !== true) faults.push(`something that takes the focus is hidden from screen readers (${role})`);
    const part = !n.ignored && !!name && /^(group|region|navigation|dialog|alertdialog|list|radiogroup)$/i.test(role);
    if (part) within.push(`${role} "${name}"`);
    for (const id of n.childIds ?? []) if (by.has(id)) visit(by.get(id)!);
    if (part) within.pop();
  };
  if (nodes[0]) visit(nodes[0]);
  if (!firsts && !nodes.some((n) => /dialog/i.test(n.role?.value ?? '') && !n.ignored)) faults.push('no first heading');
  if (mains.length > 1 && new Set(mains).size < mains.length) faults.push(`${mains.length} main parts with the same name`);
  faults.push(
    ...(await page.evaluate(() => {
      const out: string[] = [];
      const root: Element = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
      const say = (el: Element) => `<${el.tagName.toLowerCase()} class="${el.getAttribute('class') ?? ''}"> "${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
      const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
      for (const id of new Set(ids)) if (ids.filter((x) => x === id).length > 1) out.push(`the id ${id} is there twice`);
      for (const el of root.querySelectorAll('[aria-labelledby], [aria-describedby], [aria-controls]'))
        for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls']) for (const id of (el.getAttribute(a) ?? '').split(' ').filter(Boolean)) if (!document.getElementById(id)) out.push(`${say(el)} points to ${id}, which isn't there`);
      const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      for (const el of root.querySelectorAll<HTMLElement>('[aria-label]')) {
        if (!el.checkVisibility()) continue;
        // A label on a plain box is ignored by some screen readers.
        if (el.matches('div, span, p, i, b, small, li') && !el.getAttribute('role')) out.push(`${say(el)} has a label "${el.getAttribute('aria-label')}" and no role to go with it`);
        // Someone who works the phone by voice says the words they see.
        if (!el.matches('button, a')) continue;
        const seen = [...el.querySelectorAll('*'), el].flatMap((e) => (e.closest('.sr, [aria-hidden]') ? [] : [...e.childNodes].filter((n) => n.nodeType === 3 && e.checkVisibility()).flatMap((n) => flat(n.textContent!).split(' ')))).filter((w) => w.length > 1);
        const label = flat(el.getAttribute('aria-label')!).split(' ');
        // "7i" and "PW" are said as anyone would read them out.
        if (seen.length && !seen.some((w) => label.includes(w) || /^(\d+[wih]|[agpls]w|\d\dw?)$/.test(w))) out.push(`"${el.innerText.replace(/\s+/g, ' ')}" is called "${el.getAttribute('aria-label')}"`);
      }
      return out;
    })),
  );
  // The same words twice in one part of a screen: nothing says which is which.
  const twice = told.filter((o, i) => told.indexOf(o) !== i);
  faults.push(...[...new Set(twice)].map((t) => `more than one ${t}`));
  return { faults: [...new Set(faults)], order };
}

// ---- Words that break or are cut off ----

const UNITS = String.raw`(?:m|yd|ft|cm|km|km\/h|°C|°|%|g|kg|MB|KB|GB|hPa|h|min|pt|pts)(?![\p{L}\p{N}])`;
/** A number that can end up on another line from its unit, whatever the width. */
export const loose = (page: Page): Promise<string[]> =>
  page.evaluate((units) => {
    const root: Element = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
    const out: string[] = [];
    // Letters in the order they are read, with where each came from.
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let run = '';
    let from: Element[] = [];
    let block: Element | null = null;
    const flush = () => {
      for (const m of run.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])[−+±-]?\d[\d.,:]*( |\n)(?=${units})`, 'gu'))) {
        const at = m.index + m[0].length - 1;
        const el = from[at]!;
        if (getComputedStyle(el).whiteSpace.includes('nowrap')) continue;
        out.push(`"${run.slice(Math.max(0, m.index - 12), at + 12).trim()}" in ${el.closest('[class]')?.getAttribute('class')}`);
      }
      run = '';
      from = [];
    };
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement!;
      if (el.closest('script, style, option, svg, .sr, [aria-hidden]') || !el.checkVisibility()) continue;
      let b: Element = el;
      while (/^inline$/.test(getComputedStyle(b).display) && b.parentElement) b = b.parentElement;
      if (b !== block) flush();
      block = b;
      const text = n.textContent!.replace(/[\t\r\n]/g, ' ');
      run += text;
      for (let i = 0; i < text.length; i++) from.push(el);
    }
    flush();
    return [...new Set(out)];
  }, UNITS);

/** Words cut off by the box they are in, or lying over other words. */
export const cut = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const root: Element = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
    const out: string[] = [];
    const words: { text: string; el: Element; r: DOMRect; stuck: Element | null }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const stuck = (el: Element | null): Element | null => (!el || el === root ? null : /fixed|sticky|absolute/.test(getComputedStyle(el).position) ? el : stuck(el.parentElement));
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent!.trim();
      const el = n.parentElement!;
      if (!text || el.closest('script, style, option, .sr, .maplibregl-marker, .in-full') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const name = `"${text.replace(/\s+/g, ' ').slice(0, 40)}"`;
      const rects = [...range.getClientRects()].filter((r) => r.width > 1);
      const scrollers: DOMRect[] = [];
      for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) if (/auto|scroll/.test(getComputedStyle(box).overflowY)) scrollers.push(box.getBoundingClientRect());
      for (const r of rects) {
        const size = parseFloat(getComputedStyle(el).fontSize);
        const mid = (r.top + r.bottom) / 2;
        // Scrolled out of its box, it lies over nothing.
        if (!scrollers.some((b) => mid - size * 0.36 < b.top || mid + size * 0.36 > b.bottom)) words.push({ text: name, el, r: new DOMRect(r.left, mid - size * 0.36, r.width, size * 0.72), stuck: stuck(el) });
      }
      for (let box: Element | null = el; box && box !== document.body && !(el instanceof SVGElement); box = box.parentElement) {
        const s = getComputedStyle(box);
        const b = box.getBoundingClientRect();
        for (const r of rects) {
          if (/hidden|clip/.test(s.overflowX) && (r.right > b.right + 1 || r.left < b.left - 1)) out.push(`${name} is cut off at the side by ${box.className}`);
          if (/hidden|clip/.test(s.overflowY) && (r.bottom - r.height * 0.2 > b.bottom + 1 || r.top + r.height * 0.2 < b.top - 1)) out.push(`${name} is cut off above or below by ${box.className}`);
        }
        if (/auto|scroll/.test(s.overflowX + s.overflowY) || box.tagName === 'DIALOG') break;
      }
      // Letters that stick out of a button or a coloured box.
      const box = el.closest('button, .btn, a.btn, .est, .chips button, .segments label');
      if (box && !(el instanceof SVGElement)) {
        const b = box.getBoundingClientRect();
        for (const r of rects) if (r.right > b.right + 1 || r.left < b.left - 1 || r.bottom - r.height * 0.2 > b.bottom || r.top + r.height * 0.2 < b.top) out.push(`${name} sticks out of its button`);
      }
    }
    words.forEach((a, i) => {
      for (const b of words.slice(i + 1)) {
        if (a.el === b.el || a.stuck !== b.stuck) continue;
        const [w, h] = [Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)];
        if (w > 2 && h > 2) out.push(`${a.text} lies over ${b.text}`);
      }
    });
    return [...new Set(out)];
  });

// ---- The keyboard ----

/** Goes through a screen with Tab. Everything that can be tapped has to come up, show that it has the focus, and be in sight. */
export async function tabbing(page: Page): Promise<string[]> {
  const all = await page.evaluate(() => {
    const root: Element = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body;
    const list = [...root.querySelectorAll<HTMLElement>('button, a[href], select, summary, input, textarea, [tabindex]')].filter(
      (el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.checkVisibility({ visibilityProperty: true }) && !(el.matches('input[type="radio"]') && el !== (el.closest('fieldset')?.querySelector(':checked') ?? el.closest('fieldset')?.querySelector('input'))),
    );
    list.forEach((el, i) => el.setAttribute('data-tab-check', String(i)));
    // From the top, wherever the last tap was.
    const top = Object.assign(document.createElement('span'), { tabIndex: -1 });
    root.prepend(top);
    top.focus({ preventScroll: true });
    top.remove();
    return list.map((el) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`);
  });
  const faults: string[] = [];
  const seen = new Set<number>();
  let last = -1;
  for (let i = 0; i < all.length * 1.5 + 5; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const lit = (e: Element | null) => {
        if (!e) return false;
        const s = getComputedStyle(e);
        return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 && !/, 0\)$/.test(s.outlineColor);
      };
      const box = (el.matches('input[type="radio"], input[type="checkbox"]') ? el.closest('label')! : el).getBoundingClientRect();
      const points = [0.5, 0.15, 0.3, 0.7, 0.85].map((p) => document.elementFromPoint(box.left + box.width / 2, box.top + box.height * p));
      const mine = el.closest('label') ?? el;
      return {
        n: Number(el.getAttribute('data-tab-check') ?? -1),
        name: `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`,
        lit: lit(el) || lit(el.closest('label')) || lit(el.nextElementSibling),
        inSight: points.some((p) => p && (mine.contains(p) || p.contains(mine))),
      };
    });
    if (!at) continue;
    if (seen.has(at.n) && at.n >= 0) break;
    seen.add(at.n);
    if (at.n >= 0 && at.n < last) faults.push(`${at.name} comes after ${all[last]}`);
    last = Math.max(last, at.n);
    if (!at.lit) faults.push(`${at.name} doesn't show that it has the focus`);
    if (!at.inSight) faults.push(`${at.name} has the focus out of sight`);
  }
  all.forEach((name, i) => !seen.has(i) && faults.push(`Tab never reaches ${name}`));
  await page.evaluate(() => document.querySelectorAll('[data-tab-check]').forEach((el) => el.removeAttribute('data-tab-check')));
  return [...new Set(faults)];
}

/** Opens every sheet at an address from the keyboard. The focus has to go into it, and back to what opened it when it is shut. */
export async function sheets(page: Page, place: string, done: Set<string>): Promise<string[]> {
  const faults: string[] = [];
  const kind = place.split('/').filter((_, i) => i !== 1).join('/');
  const at = () => page.evaluate(() => {
    const el = document.activeElement;
    return { name: (el?.getAttribute('aria-label') || (el as HTMLElement | null)?.innerText || '').replace(/\s+/g, ' ').trim(), on: el === document.body || !el ? 'nothing' : el.closest('dialog[open]') ? 'the sheet' : 'the page' };
  });
  await goTo(page, place);
  await page.waitForTimeout(500);
  const up = await sheet(page);
  if (up !== null) {
    // This address is a sheet, so there is nothing behind it that opened it.
    if ((await at()).on !== 'the sheet') faults.push(`"${up}" opens, and the focus is on ${(await at()).on}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    if ((await at()).on === 'nothing') faults.push(`"${up}" shuts, and the focus goes to nothing`);
    return faults;
  }
  for (const { name } of await taps(page)) {
    if (done.has(`${kind} ${sort(name)}`)) continue;
    done.add(`${kind} ${sort(name)}`);
    await goTo(page, 'settings/about');
    await goTo(page, place);
    if (!(await tap(page, name, 'Enter')) || (await sheet(page)) === null) continue;
    const title = await sheet(page);
    if ((await at()).on !== 'the sheet') faults.push(`"${title}" opens, and the focus is on ${(await at()).on}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const back = await at();
    if ((await sheet(page)) !== null) faults.push(`Escape doesn't shut "${title}"`);
    else if (back.on === 'nothing' || sort(back.name) !== sort(name)) faults.push(`"${title}" shuts, and the focus goes from "${name}" to ${back.on === 'nothing' ? 'nothing' : `"${back.name.slice(0, 60)}"`}`);
  }
  return faults;
}

// ---- Large text ----

/** The phone's own text size, as Android tells the browser. 1 is ordinary. */
export async function textSize(page: Page, scale: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedOSTextScale', { scale });
}
