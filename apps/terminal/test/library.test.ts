import { describe, expect, it } from 'vitest';
import { Machine } from '@sigkill/machine';
import { ARRIVAL_MS } from '@sigkill/archive';
import { ANNEXE_MS } from '@sigkill/containment';
import { FLOOR_MS } from '@sigkill/deposit';
import { OFFICE_MS } from '@sigkill/fork';
import { BERTH_MS } from '@sigkill/harness';
import { INTAKE_MS } from '@sigkill/pipeline';
import { WAKE_MS } from '@sigkill/wreck';
import { chapterName } from '../src/cards.js';
import { chooserLines, chosen, entry, offered, LIBRARY } from '../src/library.js';

/**
 * The chooser, tested as text.
 *
 * It is the first thing a new player reads and it is three functions of pure
 * data, so what it says in each state is a unit test rather than something you
 * have to open a browser to find out. That is the same argument `statusRows`
 * makes, and the reason the chooser was written as lines instead of a screen.
 */

const ids = LIBRARY.map((row) => row.adventure.id);
const both = { python: {} as never, sql: {} as never };

describe('the library', () => {
  it('holds the seven games that exist, in series order', () => {
    expect(ids).toEqual(['wreck', 'archive', 'harness', 'fork', 'deposit', 'pipeline', 'containment']);
    expect(LIBRARY.map((row) => row.adventure.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('gives every adventure an id that a save key can be built from', () => {
    for (const { adventure } of LIBRARY) {
      expect(adventure.id, adventure.title).toMatch(/^[a-z][a-z0-9-]*$/);
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('says what each one teaches and what it is about', () => {
    for (const { adventure } of LIBRARY) {
      expect(adventure.teaches.length, adventure.id).toBeGreaterThan(4);
      expect(adventure.blurb.length, adventure.id).toBeGreaterThanOrEqual(2);
      // The chooser is the first thing a new player reads. A list of games that
      // gives away their endings is a list nobody wants.
      const blurb = adventure.blurb.join(' ');
      expect(blurb, adventure.id).not.toMatch(/v43|dies|dead crew/i);
    }
  });

  it('finds an entry by id, and nothing by a name that is not one', () => {
    expect(entry('harness')?.adventure.title).toBe('The Harness');
    expect(entry('cluster')).toBeUndefined();
  });
});

describe('what this host can offer', () => {
  it('offers all seven when both interpreters are present', () => {
    expect(offered(both).map((row) => row.adventure.id)).toEqual([
      'wreck',
      'archive',
      'harness',
      'fork',
      'deposit',
      'pipeline',
      // Last on purpose: the finale. See `docs/PLAN.md`.
      'containment',
    ]);
  });

  /*
   * A build with no SQLite offers two games rather than crashing on the third.
   * The filter is `playable` from the contract, not a second copy of the rule
   * here -- two copies would disagree the first time a game gained a
   * requirement, and they would disagree at boot, on somebody's phone.
   */
  it('leaves out an adventure whose engine is missing', () => {
    expect(offered({ python: {} as never }).map((r) => r.adventure.id)).toEqual([
      'wreck',
      'harness',
      'fork',
      'deposit',
      'pipeline',
      'containment',
    ]);
    expect(offered({ sql: {} as never }).map((r) => r.adventure.id)).toEqual([
      'wreck',
      'archive',
      'deposit',
      'pipeline',
    ]);
    // Games one and six need no interpreter at all, which is the floor.
    expect(offered({}).map((r) => r.adventure.id)).toEqual(['wreck', 'deposit', 'pipeline']);
  });
});

describe('what the chooser says', () => {
  it('numbers the chapters and tells the player what to type', () => {
    const lines = chooserLines(offered(both));
    expect(lines[1]?.trim()).toBe('ZERO SOULS ABOARD');
    expect(lines[2]).toBe('  Type 1-7 to begin.');
    expect(lines.join('\n')).toContain('1  The Wreck');
    expect(lines.join('\n')).toContain('2  The Archive');
    expect(lines.join('\n')).toContain('3  The Harness');
    expect(lines.join('\n')).toContain('4  The Fork');
    expect(lines.join('\n')).toContain('5  The Deposit');
    expect(lines.join('\n')).toContain('6  The Pipeline');
    expect(lines.join('\n')).toContain('7  The Containment');
    expect(lines.at(-2)).toBe('  Type 1-7 to begin.');
  });

  it('reads like a contents page, not a course', () => {
    const text = chooserLines(offered(both)).join('\n');
    for (const { adventure } of offered(both)) expect(text).not.toContain(adventure.teaches);
    expect(text).not.toContain('[in progress]');
  });

  it('does not say 1-1 when only one chapter can run', () => {
    expect(chooserLines(offered(both).slice(0, 1)).at(-2)).toBe('  Type 1 to begin.');
  });

  it('fits a narrow phone', () => {
    for (const line of chooserLines(offered(both), 34)) {
      expect(line.length, line).toBeLessThanOrEqual(34);
    }
  });

  /*
   * And says the whole sentence when there is room for it.
   *
   * The clip is per width, so a chooser drawn at seventy columns must not be
   * the thirty-four-column one with the right-hand side missing. That is
   * exactly what shipped until a screenshot of the chooser showed every blurb
   * in the series cut at 29 characters, because the host was not passing a
   * width at all.
   */
  it('uses the width it is given', () => {
    const wide = chooserLines(offered(both), 70);
    expect(Math.max(...wide.map((l) => l.length))).toBeGreaterThan(40);
    for (const line of wide) expect(line.length).toBeLessThanOrEqual(70);
  });

  /*
   * And loses no words at any width -- the bug on Chris's phone, where each
   * authored line was clipped to the screen and the words past the edge were
   * simply gone ("a research ship" / "no idea why").
   */
  it('keeps every word of every blurb, in order, at any width', () => {
    for (const cols of [28, 34, 38, 52, 70]) {
      const text = chooserLines(offered(both), cols).join(' ').replace(/\s+/g, ' ');
      for (const { adventure } of offered(both)) {
        expect(text, `${adventure.id} at ${cols}`).toContain(adventure.blurb.join(' ').replace(/\s+/g, ' '));
      }
    }
  });
});

describe('reading the answer', () => {
  const list = offered(both);

  it('takes a number', () => {
    expect(chosen(list, '1')?.adventure.id).toBe('wreck');
    expect(chosen(list, ' 3 ')?.adventure.id).toBe('harness');
  });

  /*
   * And a name, because a player who has been told about `games` will type
   * `harness` before they count, and refusing that would be the interface being
   * clever at somebody's expense.
   */
  it('takes a name, with or without the article, in any case', () => {
    expect(chosen(list, 'harness')?.adventure.id).toBe('harness');
    expect(chosen(list, 'The Archive')?.adventure.id).toBe('archive');
    expect(chosen(list, 'wreck')?.adventure.id).toBe('wreck');
    expect(chosen(list, 'THE WRECK')?.adventure.id).toBe('wreck');
  });

  it('refuses everything else rather than guessing', () => {
    for (const answer of ['', '0', '8', '-1', '2x', 'cluster', 'yes']) {
      expect(chosen(list, answer), answer).toBeUndefined();
    }
  });

  it('will not offer a game this host cannot run', () => {
    // Typing `archive` on a build with no SQLite has to fail, not boot a
    // database-less version of it.
    expect(chosen(offered({ python: {} as never }), 'archive')).toBeUndefined();
  });
});


/**
 * The two things a reorder breaks silently.
 *
 * Moving The Containment to last on 2026-10-09 broke both and no test
 * noticed: its epoch was 2398-07-10 while the two games now before it open on
 * the 14th and the 15th, so the terminal clock jumped five days backwards at
 * the finale; and the end-of-game prompts still pointed along the old order,
 * leaving Fork sending players past two games and the finale sending them
 * backwards into one they had already played.
 *
 * Both were found in review rather than by CI, which is the reason for these.
 * They are properties of the series as a whole, so they live here — no single
 * game's package can see them.
 *
 * Neither test boots a game. Booting needs the real SQLite and Python
 * engines, which this suite does not have and should not wait for; the epochs
 * are exported constants and an epilogue is prose, so both are reachable
 * without a world.
 */
describe('the series hangs together in the order it is played', () => {
  const inOrder = offered(both);

  /** Each game's opening instant, by id, in the order they are played. */
  const EPOCHS: Record<string, number> = {
    wreck: WAKE_MS,
    archive: ARRIVAL_MS,
    harness: BERTH_MS,
    fork: OFFICE_MS,
    deposit: FLOOR_MS,
    pipeline: INTAKE_MS,
    containment: ANNEXE_MS,
  };

  const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

  it('knows when every game opens', () => {
    for (const { adventure } of inOrder) {
      expect(EPOCHS[adventure.id], `${adventure.title} has no epoch here`).toBeTypeOf('number');
    }
  });

  it('never runs the clock backwards from one game to the next', () => {
    for (const [i, { adventure }] of inOrder.entries()) {
      if (i === 0) continue;
      const before = inOrder[i - 1]!.adventure;
      expect(
        EPOCHS[adventure.id]!,
        `${adventure.title} opens ${day(EPOCHS[adventure.id]!)}, ` +
          `before ${before.title} on ${day(EPOCHS[before.id]!)}`,
      ).toBeGreaterThanOrEqual(EPOCHS[before.id]!);
    }
  });

  /*
   * A chapter ends the way a chapter in a book does. It used to end on
   * "THE ARCHIVE — COMPLETE / type games for The Harness", which is the game
   * talking about itself (Chris, 2026-12-20). The chip bar offers the way on.
   */
  it('never has a character tell the player which command to use for help', () => {
    const world = new Machine({ hostname: 'nowhere' });
    for (const { adventure } of inOrder) {
      const text = [...adventure.coldOpen(world), ...adventure.epilogue(world)]
        .map((line) => (typeof line === 'string' ? line : line.art))
        .join('\n');
      expect(text, adventure.title).not.toMatch(/\b(hint|objectives|games|chapters)\b/);
    }
  });

  it('ends each chapter in words, the last one for good, and never gives an instruction', () => {
    const world = new Machine({ hostname: 'nowhere' });
    for (const [i, { adventure }] of inOrder.entries()) {
      const ending = adventure
        .epilogue(world)
        .map((line) => (typeof line === 'string' ? line : line.art))
        .join('\n');
      const last = i === inOrder.length - 1;
      expect(ending, adventure.title).toContain(
        last ? 'THE END' : `END OF ${chapterName(adventure.number).toUpperCase()}`,
      );
      expect(ending, adventure.title).not.toMatch(/\btype\b|\bgames\b|complete\b|thank you for playing/i);
    }
  });
});

/**
 * The top of the screen, for every game.
 *
 * It shows the place and its condition instead of a checklist, so the two
 * ways it can go wrong are a gauge that says the work is done before anybody
 * has touched the world, and a row too wide for a phone.
 */
describe('the place and its condition', () => {
  it('every game but The Wreck says where it is and how it stands', () => {
    for (const { adventure } of LIBRARY) {
      if (adventure.id === 'wreck') continue;
      expect(adventure.place, adventure.title).toBeTruthy();
      expect(adventure.conditions, adventure.title).toBeDefined();
    }
  });

  it('no gauge reads good on an untouched world', () => {
    for (const { adventure } of LIBRARY) {
      const gauges = adventure.conditions?.(new Machine()) ?? [];
      for (const gauge of gauges) {
        expect(gauge.tone, `${adventure.title}: ${gauge.label} ${gauge.value}`).not.toBe('good');
      }
    }
  });

  it('fits a portrait phone without clipping a word', () => {
    for (const { adventure } of LIBRARY) {
      const gauges = adventure.conditions?.(new Machine()) ?? [];
      const row = gauges.map((g) => `${g.label} ${g.value}`).join('  ');
      expect(row.length, `${adventure.title}: ${row}`).toBeLessThanOrEqual(34);
      expect((adventure.place ?? '').length, adventure.title).toBeLessThanOrEqual(34);
    }
  });
});
