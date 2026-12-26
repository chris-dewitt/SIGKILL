import { describe, expect, it } from 'vitest';
import { Machine, ROOT_USER } from '@sigkill/machine';
import { Questbook } from '../src/book.js';
import { questCommands } from '../src/commands.js';
import type { Objective, World } from '../src/types.js';

/**
 * The schema fields every objective must declare, stubbed.
 *
 * These fixtures exist to exercise the questbook -- hint ladders, blocking,
 * completion -- not the route harness, which has its own tests. Spread this
 * in so the type is satisfied without burying what each fixture is about.
 */
const SCHEMA = {
  teaches: ['touch'],
  routes: [
    { name: 'one', commands: ['touch /unused-one'] },
    { name: 'two', commands: ['touch /unused-two'] },
    { name: 'three', commands: ['touch /unused-three'] },
  ],
  nearMisses: [
    { name: 'nothing', commands: ['true'], because: 'does not touch anything' },
    { name: 'wrong place', commands: ['touch /elsewhere'], because: 'wrong path' },
  ],
} as const;

/** A two-step objective over a filesystem, which is all a World needs to be. */
const OBJECTIVES: readonly Objective[] = [
  {
    ...SCHEMA,
    id: 'door',
    title: 'Open the door',
    done: (w) => w.vfs.exists('/open', ROOT_USER),
    steps: [
      {
        id: 'find-key',
        label: 'find the key',
        pending: (w) => !w.vfs.exists('/key', ROOT_USER),
        rungs: [
          { tier: 'nudge', lines: ['something is missing'] },
          { tier: 'direction', track: 'cadet', lines: ['a file is a thing you can create'] },
          { tier: 'direction', lines: ['you need a key'] },
          { tier: 'command', lines: ['    touch /key'], command: 'touch /key' },
        ],
      },
      {
        id: 'use-key',
        pending: (w) => !w.vfs.exists('/open', ROOT_USER),
        rungs: [
          { tier: 'nudge', lines: ['you are holding it'] },
          { tier: 'command', lines: ['    touch /open'], command: 'touch /open' },
        ],
      },
    ],
  },
  {
    ...SCHEMA,
    id: 'leave',
    title: 'Walk out',
    requires: ['door'],
    done: (w) => w.vfs.exists('/gone', ROOT_USER),
    steps: [
      {
        id: 'go',
        pending: () => true,
        rungs: [{ tier: 'command', lines: ['    touch /gone'], command: 'touch /gone' }],
      },
    ],
  },
];

const world = (): World => new Machine({ user: ROOT_USER });
const tiers = (book: Questbook, w: World, times: number): string[] =>
  Array.from({ length: times }, () => {
    const outcome = book.hint(w);
    return outcome.kind === 'hint' ? outcome.tier : outcome.kind;
  });

describe('asking for a hint', () => {
  it('starts with a nudge, not the answer', () => {
    const book = new Questbook(OBJECTIVES);
    const outcome = book.hint(world());
    expect(outcome.kind === 'hint' && outcome.tier).toBe('nudge');
  });

  it('escalates one rung at a time and stops at the command', () => {
    const book = new Questbook(OBJECTIVES);
    const w = world();
    expect(tiers(book, w, 4)).toEqual(['nudge', 'direction', 'command', 'command']);
  });

  it('says when it has nothing further, and keeps repeating rather than refusing', () => {
    const book = new Questbook(OBJECTIVES);
    const w = world();
    book.hint(w);
    book.hint(w);
    const last = book.hint(w);
    const again = book.hint(w);
    expect(last.kind === 'hint' && last.last).toBe(true);
    expect(again.kind === 'hint' && again.repeated).toBe(true);
    expect(again.kind === 'hint' && again.lines).toEqual(last.kind === 'hint' ? last.lines : []);
  });

  it('gives the cadet an extra rung the operator never sees', () => {
    const cadet = new Questbook(OBJECTIVES, { track: 'cadet' });
    expect(tiers(cadet, world(), 4)).toEqual(['nudge', 'direction', 'direction', 'command']);
  });

  // The behaviour that separates a hint from a walkthrough: progress is met
  // with a fresh nudge, not with the answer to the next thing.
  it('drops back to a nudge when the player makes progress', async () => {
    const book = new Questbook(OBJECTIVES);
    const m = new Machine({ user: ROOT_USER });
    expect(tiers(book, m, 3)).toEqual(['nudge', 'direction', 'command']);

    await m.exec('touch /key');
    const next = book.hint(m);
    expect(next.kind === 'hint' && next.step.id).toBe('use-key');
    expect(next.kind === 'hint' && next.tier).toBe('nudge');
  });

  it('moves on once an objective is finished', async () => {
    const book = new Questbook(OBJECTIVES);
    const m = new Machine({ user: ROOT_USER });
    await m.exec('touch /key && touch /open');
    const outcome = book.hint(m);
    expect(outcome.kind === 'hint' && outcome.objective.id).toBe('leave');
  });

  it('has nothing to say when everything is done', async () => {
    const book = new Questbook(OBJECTIVES);
    const m = new Machine({ user: ROOT_USER });
    await m.exec('touch /key && touch /open && touch /gone');
    expect(book.hint(m).kind).toBe('all-done');
  });

  it('refuses a locked objective by name instead of leaking its ladder', () => {
    const book = new Questbook(OBJECTIVES);
    const outcome = book.hint(world(), 'leave');
    expect(outcome.kind).toBe('locked');
    expect(outcome.kind === 'locked' && outcome.blockedBy).toEqual(['door']);
  });

  it('says so for an objective that does not exist', () => {
    expect(new Questbook(OBJECTIVES).hint(world(), 'nope').kind).toBe('unknown');
  });
});

describe('the board', () => {
  it('marks done, open and blocked', async () => {
    const book = new Questbook(OBJECTIVES);
    const m = new Machine({ user: ROOT_USER });

    let rows = book.status(m);
    expect(rows.map((r) => [r.id, r.done, r.blockedBy.length > 0])).toEqual([
      ['door', false, false],
      ['leave', false, true],
    ]);

    await m.exec('touch /key && touch /open');
    rows = book.status(m);
    expect(rows.map((r) => [r.id, r.done, r.blockedBy.length > 0])).toEqual([
      ['door', true, false],
      ['leave', false, false],
    ]);
  });

  it('hides a secret objective until it is unlocked', async () => {
    const secret: Objective = {
      ...SCHEMA,
      id: 'secret',
      title: 'The thing you were not told about',
      requires: ['door'],
      secret: true,
      done: () => false,
      steps: [{ id: 'a', pending: () => true, rungs: [{ tier: 'command', lines: ['x'], command: 'true' }] }],
    };
    const book = new Questbook([...OBJECTIVES, secret]);
    const m = new Machine({ user: ROOT_USER });
    expect(book.status(m).map((r) => r.id)).not.toContain('secret');

    await m.exec('touch /key && touch /open');
    expect(book.status(m).map((r) => r.id)).toContain('secret');
  });

  it('counts hints so a run that never asked can be recognised', () => {
    const book = new Questbook(OBJECTIVES);
    const w = world();
    expect(book.hintsTaken).toBe(0);
    book.hint(w);
    book.hint(w);
    expect(book.hintsTaken).toBe(2);
    expect(book.status(w).find((r) => r.id === 'door')?.hintsTaken).toBe(2);
  });
});

describe('hint state is save data like any other', () => {
  it('restores exactly where it was', () => {
    const book = new Questbook(OBJECTIVES);
    const w = world();
    book.hint(w);
    book.hint(w);

    const restored = new Questbook(OBJECTIVES);
    restored.restore(book.snapshot());
    expect(restored.hintsTaken).toBe(2);

    // Picks up at the third rung rather than starting the ladder over.
    const outcome = restored.hint(w);
    expect(outcome.kind === 'hint' && outcome.tier).toBe('command');
    expect(restored.hintsTaken).toBe(3);
  });

  it('is deterministic: the same asks give the same hints', () => {
    const a = new Questbook(OBJECTIVES);
    const b = new Questbook(OBJECTIVES);
    expect(tiers(a, world(), 5)).toEqual(tiers(b, world(), 5));
  });
});

describe('the commands', () => {
  const boot = (track: 'cadet' | 'operator' = 'operator'): { m: Machine; book: Questbook } => {
    const book = new Questbook(OBJECTIVES, { track });
    const m = new Machine({ user: ROOT_USER, track, commands: questCommands(book, { speaker: 'ORACLE' }) });
    return { m, book };
  };

  /*
   * The board shows titles rather than ids, because an id is a name for the
   * content and a title is a name for what the player is doing.
   */
  it('prints the board in the player\'s words, not the content\'s', async () => {
    const { m } = boot();
    const r = await m.exec('objectives');
    expect(r.stdout).toContain('-- Open');
    expect(r.stdout).toContain('Open the door');
    expect(r.stdout).not.toMatch(/^\s*>?\s*door$/m);
  });

  /*
   * Not one ounce of meta (Chris, 2026-12-20): no count, no checkbox, no
   * tally of hints taken, and no line telling the player to type a command.
   */
  it('reads like somebody\'s own list, not a game\'s progress screen', async () => {
    const { m } = boot();
    await m.exec('hint');
    const r = (await m.exec('objectives')).stdout;
    expect(r).not.toMatch(/\d+ of \d+/);
    expect(r).not.toMatch(/\[[ x-]\]/);
    expect(r).not.toMatch(/hints? taken/i);
    expect(r).not.toMatch(/type:?\s+hint/i);
    expect(r).not.toContain('optional');
  });

  it('leaves off what the story has not raised yet', async () => {
    const { m } = boot();
    const board = (await m.exec('objectives')).stdout;
    expect(board).not.toContain('Walk out');
    await m.exec('touch /key');
    await m.exec('touch /open');
    expect((await m.exec('objectives')).stdout).toContain('Walk out');
  });

  it('marks which objective the player is actually on', async () => {
    const { m } = boot();
    const r = await m.exec('objectives');
    expect(r.stdout).toContain('> Open the door');
    expect(r.stdout).not.toContain('> Walk out');
  });

  it('says what is in front of them right now, not just where they are going', async () => {
    const { m } = boot();
    expect((await m.exec('objectives')).stdout).toContain('      find the key');
  });

  it('moves the marker along as objectives close, and files the closed one', async () => {
    const { m } = boot();
    await m.exec('touch /key');
    await m.exec('touch /open');
    const r = (await m.exec('objectives')).stdout;
    expect(r).toContain('> Walk out');
    expect(r.indexOf('-- Settled')).toBeGreaterThan(r.indexOf('Walk out'));
    expect(r.slice(r.indexOf('-- Settled'))).toContain('Open the door');
  });

  it('has nothing open once everything is settled', async () => {
    const { m } = boot();
    for (const c of ['touch /key', 'touch /open', 'touch /gone']) await m.exec(c);
    const r = (await m.exec('objectives')).stdout;
    expect(r).not.toContain('-- Open');
    expect(r).toContain('-- Settled');
  });

  it('speaks the hint in the adventure voice', async () => {
    const { m } = boot();
    const r = await m.exec('hint');
    expect(r.stdout).toBe('ORACLE: something is missing\n');
    expect(r.code).toBe(0);
  });

  it('follows the track the machine was booted with', async () => {
    const { m } = boot('cadet');
    await m.exec('hint');
    const r = await m.exec('hint');
    expect(r.stdout).toContain('a file is a thing you can create');
  });

  it('answers an unknown name in the speaker\'s voice rather than staying silent', async () => {
    const { m } = boot();
    const r = await m.exec('hint nope');
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("ORACLE: I don't know what you mean by 'nope'.");
  });

  it('does not tell the player how to use the hint system', async () => {
    const { m } = boot();
    let r = await m.exec('hint');
    for (let i = 0; i < 6; i++) r = await m.exec('hint');
    expect(r.stdout).not.toMatch(/type `?hint`?|whole hint/i);
  });

  // Content that hints at a state no step claims would otherwise print
  // nothing at all, which reads to a player as a broken command.
  it('names a content bug instead of going quiet', async () => {
    const broken: Objective = {
      ...SCHEMA,
      id: 'broken',
      title: 'Impossible',
      done: () => false,
      steps: [{ id: 'never', pending: () => false, rungs: [{ tier: 'command', lines: ['x'], command: 'true' }] }],
    };
    const book = new Questbook([broken]);
    const m = new Machine({ user: ROOT_USER, commands: questCommands(book) });
    const r = await m.exec('hint');
    expect(r.code).toBe(1);
    expect(r.stderr).toContain('content bug');
  });
});


/**
 * The board shows titles, so titles have to be typeable.
 *
 * Found by Codex: printing only titles left `hint <id>` addressable by a name
 * the player had never been shown, while the unknown-name error pointed them
 * back at the very board that no longer contained it. What is on screen is
 * what you can type, or it is not an address.
 */
describe('asking about a particular objective', () => {
  const boot = (): { m: Machine; book: Questbook } => {
    const book = new Questbook(OBJECTIVES);
    const m = new Machine({ user: ROOT_USER, commands: questCommands(book, { speaker: 'ORACLE' }) });
    return { m, book };
  };

  it('takes the title exactly as the board prints it', async () => {
    const { m } = boot();
    const r = await m.exec('hint Open the door');
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('ORACLE:');
  });

  it('takes enough of the start of a title to be unambiguous', async () => {
    const { m } = boot();
    expect((await m.exec('hint Open the')).code).toBe(0);
  });

  it('is not case sensitive', async () => {
    const { m } = boot();
    expect((await m.exec('hint open THE DOOR')).code).toBe(0);
  });

  it('still takes the id, for anything that already used one', async () => {
    const { m } = boot();
    expect((await m.exec('hint door')).code).toBe(0);
  });

  it('still respects locks when asked by title, and says what comes first', async () => {
    const { m } = boot();
    const r = await m.exec('hint Walk out');
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('ORACLE: Not that one yet. First: Open the door.');
  });

  it('names what is addressable when the name is wrong', async () => {
    const { m } = boot();
    const r = await m.exec('hint nonsense');
    expect(r.stdout).toContain('What is still open:');
    expect(r.stdout).toContain('  Open the door');
  });

  it('falls back to the current objective for an empty argument', async () => {
    const { m } = boot();
    expect((await m.exec('hint    ')).code).toBe(0);
  });

  it('does not match a title fragment from the middle', async () => {
    // A prefix is a shorthand somebody can predict; a substring match would
    // pick a different objective than the one they meant.
    const { m } = boot();
    expect((await m.exec('hint the door')).code).toBe(1);
  });
});

describe('beats play in the order the story needs them', () => {
  /** A one-step objective satisfied by a file existing. */
  const objective = (id: string, path: string, requires?: string[]): Objective => ({
    ...SCHEMA,
    id,
    title: id,
    ...(requires ? { requires } : {}),
    done: (w) => w.vfs.exists(path, ROOT_USER),
    steps: [
      {
        id: 'do-it',
        label: `create ${path}`,
        pending: (w) => !w.vfs.exists(path, ROOT_USER),
        rungs: [{ tier: 'command', lines: [`    touch ${path}`], command: `touch ${path}` }],
      },
    ],
  });

  it('holds a finished objective back while it is still blocked, then plays it', () => {
    const book = new Questbook([objective('first', '/a'), objective('second', '/b', ['first'])]);
    const w = world();

    // Solution-agnostic goals mean this is legal: the player satisfied the
    // second objective before the first was even offered to them.
    w.vfs.writeText('/b', '', ROOT_USER);
    expect(book.drainCompleted(w).map((o) => o.id)).toEqual([]);

    w.vfs.writeText('/a', '', ROOT_USER);
    expect(book.drainCompleted(w).map((o) => o.id)).toEqual(['first', 'second']);
    // And exactly once, however it got there.
    expect(book.drainCompleted(w)).toEqual([]);
  });
});

/**
 * Optional objectives: offered, hinted and celebrated, but never load-bearing.
 *
 * The failure this guards against is an act that will not end until the player
 * has read every file, which teaches people to stop reading.
 */
describe('optional objectives', () => {
  const side = (id: string, path: string, optional: boolean): Objective => ({
    ...SCHEMA,
    id,
    title: id,
    optional,
    done: (w) => w.vfs.exists(path, ROOT_USER),
    steps: [
      {
        id: 'do-it',
        label: `touch ${path}`,
        pending: (w) => !w.vfs.exists(path, ROOT_USER),
        rungs: [{ tier: 'command', lines: [`    touch ${path}`], command: `touch ${path}` }],
      },
    ],
  });

  const book = (): Questbook =>
    new Questbook([side('spine', '/a', false), side('aside', '/b', true)]);

  it('does not hold the act open', () => {
    const b = book();
    const w = world();
    expect(b.complete(w)).toBe(false);

    w.vfs.writeText('/a', '', ROOT_USER);
    expect(b.complete(w), 'the spine alone should finish it').toBe(true);
    expect(b.status(w).find((o) => o.id === 'aside')?.done).toBe(false);
  });

  it('does not finish the act on its own either', () => {
    const b = book();
    const w = world();
    w.vfs.writeText('/b', '', ROOT_USER);
    expect(b.complete(w)).toBe(false);
  });

  it('is reported as optional, and counted out of the board total', () => {
    const b = book();
    const w = world();
    expect(b.required.map((o) => o.id)).toEqual(['spine']);
    expect(b.status(w).find((o) => o.id === 'aside')?.optional).toBe(true);
    expect(b.status(w).find((o) => o.id === 'spine')?.optional).toBe(false);
  });

  it('never steers a bare hint off required work, and picks it up afterwards', () => {
    const b = book();
    const w = world();
    expect(b.current(w)?.id).toBe('spine');

    w.vfs.writeText('/a', '', ROOT_USER);
    // The act is over, so a bare `hint` may now offer the side thread rather
    // than claiming there is nothing left to do.
    expect(b.current(w)?.id).toBe('aside');

    w.vfs.writeText('/b', '', ROOT_USER);
    expect(b.current(w)).toBeUndefined();
  });
});

describe('the command a phone may put on a chip', () => {
  it('is nothing until the ladder has given it, then the command it gave', () => {
    const book = new Questbook(OBJECTIVES);
    const w = world();
    expect(book.offered(w)).toBeUndefined();
    book.hint(w);
    book.hint(w);
    expect(book.offered(w)).toBeUndefined();
    book.hint(w);
    expect(book.offered(w)).toBe('touch /key');
  });

  it('is withdrawn the moment the step moves on', async () => {
    const book = new Questbook(OBJECTIVES);
    const w = world();
    for (let i = 0; i < 3; i++) book.hint(w);
    w.vfs.writeText('/key', '', ROOT_USER);
    expect(book.offered(w)).toBeUndefined();
  });
});
