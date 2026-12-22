import { TransactionCanceledException } from "@aws-sdk/client-dynamodb";
import {
  type DynamoDBDocumentClient,
  TransactWriteCommand,
  type TransactWriteCommandInput,
} from "@aws-sdk/lib-dynamodb";

const ATTEMPTS = 6;

/**
 * Writes all items or none. Returns false if a condition wasn't met.
 *
 * Transactions that touch the same item at the same moment cancel each other,
 * as when several uploads check the same collection, so those are retried.
 */
export async function transact(
  db: DynamoDBDocumentClient,
  items: NonNullable<TransactWriteCommandInput["TransactItems"]>,
): Promise<boolean> {
  for (let attempt = 1; ; attempt++) {
    try {
      await db.send(new TransactWriteCommand({ TransactItems: items }));
      return true;
    } catch (error) {
      if (!(error instanceof TransactionCanceledException)) throw error;
      const reasons = error.CancellationReasons?.map(({ Code }) => Code) ?? [];
      if (reasons.includes("ConditionalCheckFailed")) return false;
      if (!reasons.includes("TransactionConflict") || attempt === ATTEMPTS) {
        throw error;
      }
      // A random wait stops the same transactions from colliding again.
      await new Promise((resolve) =>
        setTimeout(resolve, Math.random() * 50 * 2 ** attempt),
      );
    }
  }
}
