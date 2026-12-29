import {
  bestClub, button, choose, closeSheet, distanceBox, expect, heading, hold, landAtTarget, less, more, openGroundAndAir, openTab, openWorking, optionRow,
  outOfReach, plays, playsLine, press, readout, scrollFrom, setUp, swingLine, tapRing, test, tooClose, typeDistance, windRing, workingFigure,
} from './golfer.ts';

test.beforeEach(async ({ page }) => {
  await setUp(page);
  await openTab(page, 'Shot');
});

test.describe('known answers on a calm, flat day', () => {
  for (const [metres, from, club] of [
    [200, 'On a tee', 'Driver'],
    [130, 'Off the ground', '7-iron'],
    [95, 'Off the ground', 'Pitching wedge'],
  ] as const) {
    test(`${metres} m is a ${club}`, async ({ page }) => {
      await landAtTarget(page);
      await choose(page, 'Playing from', from);
      await typeDistance(page, metres);
      await expect(bestClub(page)).toHaveText(club);
      await expect(swingLine(page)).toHaveText('Full swing. Aim straight at it.');
      await expect(playsLine(page)).toHaveText(`${metres} m, plays ${metres} Level, with no wind.`);
      await expect(optionRow(page, club)).toContainText('right on it');
      await expect(optionRow(page, club)).not.toContainText('est.');
    });
  }

  test('the clubs either side are listed, estimates marked', async ({ page }) => {
    await landAtTarget(page);
    await typeDistance(page, 130);
    await expect(optionRow(page, '6-iron')).toHaveText(/est\..*\d+\sm past$/);
    await expect(optionRow(page, '8-iron')).toHaveText(/est\..*\d+\sm short$/);
  });

  test('an estimated club says so when it is the answer, and links to where you confirm it', async ({ page }) => {
    await typeDistance(page, 134);
    await expect(bestClub(page)).toHaveText('7-iron');
    await expect(optionRow(page, '7-iron')).not.toContainText('est.');
    await typeDistance(page, 147);
    await expect(bestClub(page)).toHaveText('6-iron');
    await expect(optionRow(page, '6-iron')).toContainText('est.');
    const working = await openWorking(page);
    await expect(working).toContainText('Your 6-iron distance is an estimate');
    await working.getByRole('link', { name: 'Confirm it' }).tap();
    await expect(heading(page, '6-iron')).toBeVisible();
    await expect(button(page, 'That’s right')).toBeVisible();
  });
});

test('uphill into the wind asks for a longer club', async ({ page }) => {
  await typeDistance(page, 130);
  await expect(bestClub(page)).toHaveText('7-iron');
  await press(more(page, 'height'), 8);
  await expect(readout(page, 'Height')).toHaveText(/^8\s*m up$/);
  await press(more(page, 'wind'), 4);
  await expect(readout(page, 'Wind')).toHaveText(/^20\s*km\/h$/);
  await expect(playsLine(page)).toContainText('Uphill 8 m and into the wind.');
  await expect(bestClub(page)).toHaveText('5-iron');
  await expect.poll(() => plays(page)).toBeGreaterThan(145);
  expect(await plays(page)).toBeLessThan(165);
  await expect(optionRow(page, '6-iron')).toContainText('short');
});

test('downhill asks for a shorter club', async ({ page }) => {
  await typeDistance(page, 130);
  await press(less(page, 'height'), 20);
  await expect(readout(page, 'Height')).toHaveText(/^20\s*m down$/);
  await expect(playsLine(page)).toContainText('Downhill 20 m.');
  await expect(bestClub(page)).toHaveText('9-iron');
  await expect.poll(() => plays(page)).toBeLessThan(120);
});

test('downwind asks for a shorter club', async ({ page }) => {
  await typeDistance(page, 130);
  await press(more(page, 'wind'), 4);
  await tapRing(page, 180);
  await expect(playsLine(page)).toContainText('Downwind.');
  await expect(bestClub(page)).toHaveText('8-iron');
  await expect.poll(() => plays(page)).toBeLessThan(130);
});

test('a wind from the right says aim right, from the left says aim left', async ({ page }) => {
  await typeDistance(page, 130);
  await press(more(page, 'wind'), 4);
  await tapRing(page, 90);
  await expect(playsLine(page)).toContainText('Across from the right.');
  await expect(swingLine(page)).toHaveText(/Aim \d+\sm right\.$/);
  const right = await swingLine(page).innerText();
  await tapRing(page, 270);
  await expect(playsLine(page)).toContainText('Across from the left.');
  await expect(swingLine(page)).toHaveText(right.replace('right', 'left'));
});

test('out of reach says so and gives the closest club', async ({ page }) => {
  await typeDistance(page, 300);
  await expect(outOfReach(page)).toBeVisible();
  await expect(bestClub(page)).toHaveText('3-wood');
  await choose(page, 'Playing from', 'On a tee');
  await expect(bestClub(page)).toHaveText('Driver');
  await expect(outOfReach(page)).toBeVisible();
});

test('out of reach in a crosswind still says where to aim', async ({ page }) => {
  await typeDistance(page, 300);
  await press(more(page, 'wind'), 4);
  await tapRing(page, 90);
  await expect(page.getByText(/^Out of reach\. Aim \d+\sm right\.$/)).toBeVisible();
});

test('too short for any swing says so', async ({ page }) => {
  await typeDistance(page, 15);
  await expect(tooClose(page)).toBeVisible();
  await expect(bestClub(page)).toHaveText('Sand wedge');
  await expect(optionRow(page, 'Sand wedge, half swing')).toHaveText(/\sm past$/);
});

test('a target too high up says so', async ({ page }) => {
  await typeDistance(page, 20);
  await hold(page, more(page, 'height'), () => expect(readout(page, 'Height')).toHaveText(/^80\s*m up$/, { timeout: 15_000 }));
  await expect(page.getByText('Too high to reach')).toBeVisible();
});

test('the driver is only offered on a tee', async ({ page }) => {
  await typeDistance(page, 215);
  await expect(bestClub(page)).toHaveText('3-wood');
  await expect(optionRow(page, 'Driver')).toHaveCount(0);
  await choose(page, 'Playing from', 'On a tee');
  await expect(bestClub(page)).toHaveText('Driver');
});

test.describe('buttons', () => {
  test('one tap is one step, and quick taps all count', async ({ page }) => {
    await typeDistance(page, 130);
    await press(more(page, 'distance'), 7);
    await expect(distanceBox(page)).toHaveValue('137');
    await press(less(page, 'distance'), 9);
    await expect(distanceBox(page)).toHaveValue('128');
    await press(more(page, 'wind'), 3);
    await expect(readout(page, 'Wind')).toHaveText(/^15\s*km\/h$/);
    await press(less(page, 'wind'), 3);
    await expect(readout(page, 'Wind')).toHaveText(/^0\s*km\/h$/);
    await expect(less(page, 'wind')).toBeDisabled();
  });

  test('holding a button runs on until you let go', async ({ page }) => {
    await typeDistance(page, 100);
    const shown = async () => Number(await distanceBox(page).inputValue());
    // However slow the machine, it must get here in the end, and stop where it was let go.
    await hold(page, more(page, 'distance'), () => expect.poll(shown, { timeout: 15_000 }).toBeGreaterThan(110));
    const after = await shown();
    await page.waitForTimeout(600);
    await expect(distanceBox(page)).toHaveValue(String(after));
    // The answer has kept up.
    await expect(playsLine(page)).toContainText(`${after} m, plays ${after}`);
  });

  test('holding a button to the end of its range lets you come straight back', async ({ page }) => {
    await hold(page, more(page, 'wind'), () => expect(readout(page, 'Wind')).toHaveText(/^90\s*km\/h$/, { timeout: 15_000 }));
    await expect(more(page, 'wind')).toBeDisabled();
    await less(page, 'wind').tap();
    await page.waitForTimeout(600);
    await expect(readout(page, 'Wind')).toHaveText(/^85\s*km\/h$/);
  });

  test('scrolling with a thumb that lands on a button changes nothing', async ({ page }) => {
    await typeDistance(page, 130);
    for (const name of ['distance', 'height', 'wind']) await scrollFrom(page, more(page, name));
    await expect(distanceBox(page)).toHaveValue('130');
    await expect(readout(page, 'Height')).toHaveText('Level');
    await expect(readout(page, 'Wind')).toHaveText(/^0\s*km\/h$/);
  });

  test('a keyboard or screen reader can press them too', async ({ page }) => {
    await typeDistance(page, 130);
    await more(page, 'distance').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await expect(distanceBox(page)).toHaveValue('132');
  });

  test('clear puts wind and height back and keeps the distance', async ({ page }) => {
    await typeDistance(page, 142);
    await press(more(page, 'height'), 5);
    await press(more(page, 'wind'), 2);
    await button(page, 'Clear wind and height').tap();
    await expect(readout(page, 'Height')).toHaveText('Level');
    await expect(readout(page, 'Wind')).toHaveText(/^0\s*km\/h$/);
    await expect(distanceBox(page)).toHaveValue('142');
    await expect(playsLine(page)).toHaveText('142 m, plays 142 Level, with no wind.');
  });
});

test.describe('typing a distance', () => {
  test('tapping the number selects it, so typing replaces it', async ({ page }) => {
    await distanceBox(page).tap();
    await page.keyboard.type('97');
    await page.keyboard.press('Enter');
    await expect(distanceBox(page)).toHaveValue('97');
    await expect(distanceBox(page)).not.toBeFocused();
    await expect(bestClub(page)).toHaveText('Pitching wedge');
  });

  test('emptying the box and leaving it keeps the last distance', async ({ page }) => {
    await typeDistance(page, 130);
    await distanceBox(page).fill('');
    await distanceBox(page).blur();
    await expect(distanceBox(page)).toHaveValue('130');
    await expect(playsLine(page)).toContainText('130 m');
  });

  test('a long par 5 can be typed', async ({ page }) => {
    await typeDistance(page, 520);
    await expect(playsLine(page)).toContainText('520 m');
    await expect(outOfReach(page)).toBeVisible();
  });

  test('a distance over the limit is never answered as a different, shorter one', async ({ page }) => {
    await typeDistance(page, 130);
    await distanceBox(page).tap();
    await page.keyboard.type('750');
    // Not 75 m, which is what is left if the last digit is dropped without a word.
    await expect(playsLine(page)).toContainText('600 m');
    await page.keyboard.press('Enter');
    await expect(distanceBox(page)).toHaveValue('600');
  });
});

test.describe('wind ring', () => {
  test('tapping it sets where the wind comes from, and starts a wind if there was none', async ({ page }) => {
    await expect(readout(page, 'Wind')).toHaveText(/^0\s*km\/h$/);
    await tapRing(page, 90);
    await expect(readout(page, 'Wind')).toHaveText(/^10\s*km\/h$/);
    await expect(windRing(page)).toHaveAttribute('aria-valuenow', '90');
    for (const [angle, words] of [
      [0, 'into the wind'],
      [45, 'into the wind from the right'],
      [135, 'downwind from the right'],
      [180, 'downwind'],
      [225, 'downwind from the left'],
      [270, 'across from the left'],
      [315, 'into the wind from the left'],
    ] as const) {
      await tapRing(page, angle);
      await expect(windRing(page)).toHaveAttribute('aria-valuenow', String(angle));
      await expect(windRing(page)).toHaveAttribute('aria-valuetext', words);
      await expect(playsLine(page)).toContainText(new RegExp(`${words}\\.$`, 'i'));
    }
  });

  test('works from a keyboard, all the way round', async ({ page }) => {
    await press(more(page, 'wind'), 2);
    await windRing(page).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(windRing(page)).toHaveAttribute('aria-valuenow', '345');
    for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight');
    await expect(windRing(page)).toHaveAttribute('aria-valuenow', '90');
    await expect(swingLine(page)).toContainText('right.');
  });

  test('says there is no wind when there is none', async ({ page }) => {
    await expect(readout(page, 'Wind')).toHaveText(/^0\s*km\/h$/);
    await expect(windRing(page)).toHaveAttribute('aria-valuetext', /no wind|calm/i);
  });
});

test('ground and air change the answer', async ({ page }) => {
  const past = async () => {
    const [, n = '0', way = 'past'] = /(\d+)\sm (past|short)$/.exec(await optionRow(page, '7-iron').innerText()) ?? [];
    return Number(n) * (way === 'past' ? 1 : -1);
  };
  const landsOn = async (ground: string) => {
    await openGroundAndAir(page);
    await choose(page, 'Where it lands is', ground);
    await closeSheet(page);
  };
  await typeDistance(page, 130);
  await expect.poll(past).toBe(4);
  await landsOn('Firm');
  await expect.poll(past).toBeGreaterThan(5);
  await landsOn('Soft');
  await expect.poll(past).toBeLessThan(4);
  // A cold morning makes it play longer.
  await openGroundAndAir(page);
  await press(less(page, 'temperature'), 15);
  await expect(readout(page, 'Temperature')).toHaveText(/^0\s*°C$/);
  await closeSheet(page);
  await expect(playsLine(page)).toContainText(/heavy, cold air/i);
  await expect.poll(() => plays(page)).toBeGreaterThan(130);
});

test('the working adds up to the plays-like distance', async ({ page }) => {
  await typeDistance(page, 128);
  await press(more(page, 'height'), 6);
  await press(more(page, 'wind'), 3);
  await openGroundAndAir(page);
  await press(less(page, 'temperature'), 10);
  await closeSheet(page);
  await expect(playsLine(page)).toContainText(/heavy, cold air/i);
  await openWorking(page);
  const total = await workingFigure(page, 'Plays like');
  let sum = 0;
  for (const part of ['Distance', 'Uphill', 'Wind', 'Air temperature and altitude']) sum += await workingFigure(page, part);
  expect(sum).toBe(total);
  await expect(page.getByRole('img', { name: /Side view of a .* 128\sm away/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await plays(page)).toBe(total);
});

test('the distance box follows plus and minus while the cursor is still in it, as on an iPhone', async ({ page }) => {
  await typeDistance(page, 135);
  // Safari doesn't move the cursor out of the box when a button is tapped. A click from code does the same.
  const click = (name: string) => button(page, name).evaluate((b: HTMLElement) => b.click());
  await click('More distance');
  await distanceBox(page).focus();
  await expect(distanceBox(page)).toHaveValue('136');
  await click('Less distance');
  await expect(distanceBox(page)).toHaveValue('135');
  await expect(playsLine(page)).toContainText('135 m, plays 135');
});
