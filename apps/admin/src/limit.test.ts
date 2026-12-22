import { expect, test } from "bun:test";
import { createLimit } from "./limit.ts";

test("runs every task in order, a few at a time, even if some fail", async () => {
  const limit = createLimit(3);
  const started: number[] = [];
  let running = 0;
  let most = 0;

  const results = await Promise.allSettled(
    Array.from({ length: 10 }, (_, i) =>
      limit(async () => {
        started.push(i);
        most = Math.max(most, ++running);
        await Bun.sleep(1);
        running--;
        if (i % 4 === 0) throw new Error("failed");
        return i;
      }),
    ),
  );

  expect(started).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  expect(most).toBe(3);
  expect(results.filter(({ status }) => status === "rejected")).toHaveLength(3);
});
