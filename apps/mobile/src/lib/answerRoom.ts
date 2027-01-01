/** How large the words on Done, Semi and Miss can be. Worked out from the width, as Android's own shrinking does not grow back. Free of React Native, so it runs under `node --test`. */

/** On a button of the approved picture: the icon, its word and two gaps, and a digit or sign of its points. */
const WORD = 68;
const LETTER = 9;
/** The button's own edge, on both sides. */
const EDGE = 4;

export interface AnswerRoom {
  padding: number;
  /** Times the sizes of the picture; 1 or less. */
  scale: number;
  /** How far the words may follow the phone's text size. */
  growth: number;
}

/** `row` is the width the three buttons share, `gap` what is between them, `letters` the longest points, such as 3 for "−10". */
export function answerRoom(row: number, gap: number, letters: number): AnswerRoom {
  const button = (row - 2 * gap) / 3;
  const padding = button < 108 ? 6 : 10;
  const room = (button - EDGE - 2 * padding) / (WORD + LETTER * letters);
  return { padding, scale: Math.min(1, room), growth: Math.max(1, Math.min(1.15, room)) };
}
