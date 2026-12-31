import { BaseError } from 'viem';

/** What went wrong, in one line. */
export function why(error: unknown) {
  if (!(error instanceof Error)) return String(error);
  const said = error instanceof BaseError ? `${error.shortMessage} ${error.details ?? ''}` : error.message.split('\n')[0];
  // Some nodes put a number of its own in every answer. Without it the same trouble reads the same each time.
  return said.replace(/\b[\da-f]{24,}\b/g, '…').replace(/\s+/g, ' ').trim().slice(0, 200);
}
