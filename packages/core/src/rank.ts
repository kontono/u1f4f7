/**
 * Ranks are strings of digits that decide the order of items in a list, with
 * the highest first. A new item's rank is the time it was created, so the newest
 * comes first by default. Dragging an item gives it a rank between its new
 * neighbors, which changes that one record and nothing else.
 *
 * They compare like the digits after a decimal point: "15" comes before "2".
 */

/** A rank above every existing one: for new items, or a move to the top. */
export function topRank(now: Date): string {
  // Random digits keep items added in the same millisecond apart.
  return (
    now.getTime().toString().padStart(13, "0") +
    randomBelowMillion().toString().padStart(6, "0")
  );
}

/** A rank below the last item's: for adding to the bottom. */
export function bottomRank(last: string): string {
  // A small step down leaves room for many more. Its random size keeps items
  // added at the same moment apart.
  const length = Math.max(last.length, 19);
  const rank =
    BigInt(last.padEnd(length, "0")) - BigInt(randomBelowMillion() + 1);
  return rank > 0n ? rank.toString().padStart(length, "0") : rankBetween(last);
}

function randomBelowMillion(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000;
}

/**
 * A rank between two neighbors. Leave out `below` to move an item to the
 * bottom. To move one to the top, use `topRank`.
 */
export function rankBetween(above: string, below = "0"): string {
  if (!/^\d+$/.test(above) || !/^\d+$/.test(below) || above <= below) {
    throw new RangeError("Ranks must be digits, with the higher one first.");
  }
  // Add a digit whenever there is no room left between the two.
  for (let length = Math.max(above.length, below.length); ; length++) {
    const high = BigInt(above.padEnd(length, "0"));
    const low = BigInt(below.padEnd(length, "0"));
    if (high === low) {
      throw new RangeError("There is no rank between equal ranks.");
    }
    const middle = (high + low) / 2n;
    if (middle > low) return middle.toString().padStart(length, "0");
  }
}
