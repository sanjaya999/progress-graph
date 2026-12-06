/**
 * Serializes a tool result for the model: deterministic (sorted keys, rounded
 * numbers) so identical data always yields identical bytes, stripped of
 * bookkeeping fields, and capped in size by trimming the longest arrays.
 */
const DROPPED_KEYS = new Set(['userId', 'updatedAt', 'sortOrder', 'createdAt', 'lastDismissedDate']);

export const MAX_RESULT_CHARS = 6_000;

function clean(value: unknown): unknown {
  if (typeof value === 'number') return Number.isInteger(value) ? value : Math.round(value * 100) / 100;
  if (Array.isArray(value)) return value.map(clean).filter((item) => item !== undefined);
  if (typeof value !== 'object' || value === null) return value ?? undefined;
  const entries = Object.keys(value).sort()
    .filter((key) => !DROPPED_KEYS.has(key))
    .map((key) => [key, clean((value as Record<string, unknown>)[key])] as const)
    .filter(([, item]) => item !== undefined);
  return Object.fromEntries(entries);
}

/** Every array in the value, so the longest can be trimmed first. */
function arrays(value: unknown, found: unknown[][] = []): unknown[][] {
  if (Array.isArray(value)) {
    found.push(value);
    value.forEach((item) => arrays(item, found));
  } else if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach((item) => arrays(item, found));
  }
  return found;
}

export function compactResult(value: unknown, maxChars = MAX_RESULT_CHARS): string {
  const cleaned = clean(value) ?? null;
  let text = JSON.stringify(cleaned);
  if (text.length <= maxChars) return text;

  let omitted = 0;
  while (text.length > maxChars) {
    const longest = arrays(cleaned).reduce<unknown[] | undefined>(
      (best, array) => (array.length > 1 && (!best || array.length > best.length) ? array : best),
      undefined,
    );
    if (!longest) break;
    const keep = Math.floor(longest.length / 2);
    omitted += longest.length - keep;
    longest.length = keep;
    text = JSON.stringify(cleaned);
  }
  const note = `"note":"${omitted} older or lower-ranked items omitted to fit"`;
  if (text.length <= maxChars && omitted && text.startsWith('{')) return `{${note}${text === '{}' ? '' : ','}${text.slice(1)}`;
  if (text.length <= maxChars) return text;
  return JSON.stringify({ note: 'Result truncated', partial: text.slice(0, maxChars - 60) });
}
