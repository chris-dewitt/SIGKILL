import { blockWidth, blockWord, frame } from '@sigkill/ascii';

/**
 * The title when a chapter opens.
 *
 * There used to be a card when a piece of it closed as well -- a framed
 * `AIR  -- → 21`, or a diamond when nothing moved. It was a game congratulating
 * the player, and it went with the rest of the meta (Chris, 2026-12-20): the
 * gauges at the top already show what changed, in the place's own terms.
 *
 * Pure, so what it draws is a unit test. Every row is
 * art -- the host writes it through `writeArt`, which clips rather than
 * re-wraps, so nothing here may assume it gets more than the columns it is
 * handed.
 */

/** Two spaces of air either side, so a block word never touches the glass. */
const MARGIN = 2;

/**
 * The chapter's name, as big as the screen allows, and which chapter it is.
 *
 * Block capitals when the word fits, otherwise spelled out in a frame.
 * CONTAINMENT is eleven letters and a portrait phone is thirty-four columns;
 * squeezing the tracking to zero was tried and the letters ran into one
 * another, and a title nobody can read is worse than a smaller one.
 */
export function titleRows(title: string, caption: string, cols: number): string[] {
  const word = title.replace(/^the\s+/i, '').toUpperCase();
  const room = cols - MARGIN * 2;
  let art: string[];
  if (blockWidth(word, 1) <= room) art = blockWord(word, 1);
  else art = frame([[...word].join(' ')], { style: 'double' });
  const wide = Math.max(...art.map((row) => row.length));
  const indent = ' '.repeat(Math.max(0, Math.floor((cols - wide) / 2)));
  const line = caption.length > cols ? `${caption.slice(0, cols - 1)}…` : caption;
  const captionIndent = ' '.repeat(Math.max(0, Math.floor((cols - line.length) / 2)));
  return ['', ...art.map((row) => `${indent}${row}`.trimEnd()), '', `${captionIndent}${line}`, ''];
}

const ORDINALS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

/** `Chapter Two`, for the line under a title. */
export function chapterName(number: number): string {
  return `Chapter ${ORDINALS[number - 1] ?? String(number)}`;
}
