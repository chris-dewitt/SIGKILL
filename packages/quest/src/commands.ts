import type { CommandSpec } from '@sigkill/machine';
import type { Questbook } from './book.js';
import type { World } from './types.js';

export interface QuestCommandOptions {
  /**
   * Who the hints come from.
   *
   * Hints are diegetic: the ship's daemon is talking, not a tooltip. Keeping
   * the name here means the voice can be recast without touching a ladder.
   */
  speaker?: string;
  /**
   * A second voice, called after a hint has been given.
   *
   * `turn` is how many rungs have been taken across the adventure, so an
   * adventure that wants two characters taking turns can decide from its
   * parity -- which means the alternation is carried by the questbook's own
   * snapshot and a restored save picks up where it left off. Returning an
   * empty array is the normal answer and costs nothing.
   *
   * The aside never carries the answer. The ladder does that; this is the
   * thing somebody says while somebody else is explaining.
   */
  aside?: (world: World, turn: number) => readonly string[];
}

const DEFAULT_SPEAKER = 'ORACLE';

/**
 * `objectives` and `hint`.
 *
 * They are ordinary commands rather than a menu, because everything the
 * player learns here should be a thing they typed. A menu would also have to
 * exist twice once the game is on a phone.
 */
export function questCommands(book: Questbook, opts: QuestCommandOptions = {}): CommandSpec[] {
  const speaker = opts.speaker ?? DEFAULT_SPEAKER;
  const say = (lines: readonly string[]): string =>
    lines.map((line) => (line === '' ? '' : `${speaker}: ${line}`)).join('\n') + '\n';
  // Already attributed by whoever wrote them: an aside is a different voice,
  // so it cannot go through the prefix the ladder uses.
  const aside = (world: World): string => {
    const lines = opts.aside?.(world, book.hintsTaken) ?? [];
    return lines.length === 0 ? '' : lines.join('\n') + '\n';
  };

  return [
    {
      name: 'objectives',
      summary: 'what is still open, and what is settled',
      manual:
        'objectives\n\n' +
        'Print what is still open and what is settled. The one in hand is\n' +
        'marked with >.',
      plain:
        'Shows what is still open, and what you have already settled.\n' +
        'The one in front of you is marked with >.',
      run: (ctx, _argv, io) => {
        book.track = ctx.track;
        io.out(board(book, ctx));
        return 0;
      },
    },
    {
      name: 'hint',
      summary: 'ask for help with the current objective',
      manual:
        'hint [objective]\n\n' +
        'Ask for help. Each hint is a little more specific than the last, and\n' +
        'the last one in a ladder is the command itself. Hints cost nothing.\n' +
        'With no argument, asks about the objective you are on.\n\n' +
        'To ask about a different one, name it the way the board does -- the\n' +
        'title, or enough of the start of it to be unambiguous:\n' +
        '  hint Get the hull monitor running\n' +
        '  hint Get the hull\n' +
        'See the board with:  objectives',
      plain:
        'Ask for help when you are stuck.\n' +
        'Type it again for a bigger hint. Keep going and it will eventually\n' +
        'just tell you the command. That is allowed -- you still have to\n' +
        'understand it to do the next one.\n\n' +
        'It asks about whatever you are on. To ask about something else,\n' +
        'type its name from the  objectives  list after it.',
      run: (ctx, argv, io) => {
        book.track = ctx.track;
        // Joined, not argv[1]: the board shows titles and a title has spaces
        // in it. Taking only the first word made the displayed name unusable.
        const asked = argv.slice(1).join(' ').trim();
        const outcome = book.hint(ctx, asked.length > 0 ? asked : undefined);

        switch (outcome.kind) {
          case 'hint':
            io.out(say(outcome.lines));
            io.out(aside(ctx));
            return 0;

          case 'all-done':
            io.out(say(['Nothing left that I know of. Whatever comes next, we find together.']));
            return 0;

          case 'locked': {
            const titles = new Map(book.objectives.map((o) => [o.id, o.title]));
            const first = outcome.blockedBy.map((id) => titles.get(id) ?? id).join(', and ');
            io.out(say([`Not that one yet. First: ${first}.`]));
            return 1;
          }

          case 'unknown': {
            // In the speaker's voice, and still naming what *can* be asked
            // about: a help command that only says no is another dead end.
            const open = book.objectives
              .filter((o) => !o.done(ctx) && !o.optional)
              .map((o) => `  ${o.title}`);
            io.out(
              say([
                `I don't know what you mean by '${outcome.id}'.`,
                ...(open.length > 0 ? ['What is still open:'] : []),
              ]) + (open.length > 0 ? open.join('\n') + '\n' : ''),
            );
            return 1;
          }

          // Not reachable from well-formed content, which is why it names the
          // objective: whoever sees this is the one who can fix it.
          case 'stuck':
            io.err(
              `hint: objective '${outcome.objective.id}' has no step matching the current state.\n` +
                `This is a content bug, not something you did.\n`,
            );
            return 1;
        }
      },
    },
  ];
}

/**
 * What is open and what is settled.
 *
 * Written like somebody's own list rather than a game's progress screen:
 * no count, no tally of hints taken, no "stuck? type hint" (Chris,
 * 2026-12-20: not one ounce of meta). And nothing the story has not raised
 * yet: an objective still waiting on another is left off, because listing
 * the whole chapter ahead of time is a spoiler and a syllabus. A side
 * thread appears once it is settled, because by then the player found it.
 *
 * Deliberately not boxed. A frame would have to fit the narrowest phone, and
 * an objective's title does not. Plain wrapped lines with a strong left edge
 * survive any width.
 */
export function board(book: Questbook, world: World): string {
  const rows = book
    .status(world)
    .filter((row) => row.done || (!row.optional && row.blockedBy.length === 0));
  if (rows.length === 0) return 'Nothing open.\n';

  const current = book.current(world);
  const open = rows.filter((row) => !row.done);
  const settled = rows.filter((row) => row.done);
  const lines: string[] = [''];

  if (open.length > 0) lines.push('-- Open', '');
  for (const row of open) {
    const here = row.id === current?.id;
    lines.push(`${here ? '>' : ' '} ${row.title}`);
    if (!here || current === undefined) continue;
    const step = book.step(world, current);
    if (step?.label !== undefined) lines.push(`      ${step.label}`);
  }

  if (settled.length > 0) {
    lines.push(...(open.length > 0 ? [''] : []), '-- Settled', '');
    for (const row of settled) lines.push(`  ${row.title}`);
  }
  lines.push('');
  return lines.join('\n');
}
