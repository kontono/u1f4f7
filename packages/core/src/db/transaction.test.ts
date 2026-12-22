import { expect, test } from "bun:test";
import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { transact } from "./transaction.ts";

/** A database that cancels with each code in turn, then succeeds. */
function cancelsWith(...codes: string[]) {
  let calls = 0;
  const db = {
    send: async () => {
      const Code = codes[calls++];
      if (Code) {
        throw new TransactionCanceledException({
          message: Code,
          $metadata: {},
          CancellationReasons: [{ Code: "None" }, { Code }],
        });
      }
    },
  } as unknown as DynamoDBDocumentClient;
  return { db, calls: () => calls };
}

test("a collision with another transaction is retried", async () => {
  const { db, calls } = cancelsWith("TransactionConflict");
  expect(await transact(db, [])).toBe(true);
  expect(calls()).toBe(2);
});

test("an unmet condition is reported without retrying", async () => {
  const { db, calls } = cancelsWith("ConditionalCheckFailed");
  expect(await transact(db, [])).toBe(false);
  expect(calls()).toBe(1);
});

test("other cancellations are thrown", async () => {
  const { db } = cancelsWith("ValidationError");
  await expect(transact(db, [])).rejects.toThrow(TransactionCanceledException);
});
