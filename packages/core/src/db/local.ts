import {
  CreateTableCommand,
  type KeySchemaElement,
  ResourceInUseException,
} from "@aws-sdk/client-dynamodb";
import type { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { createDb } from "./client.ts";
import { TABLE } from "./table.ts";

/** Connects to DynamoDB Local, which `compose.yml` runs. */
export function createLocalDb(): DynamoDBDocumentClient {
  return createDb({
    endpoint: "http://localhost:8000",
    region: "local",
    // DynamoDB Local requires credentials but accepts any.
    credentials: { accessKeyId: "local", secretAccessKey: "local" },
  });
}

/** Creates the table for development or tests, unless it already exists. */
export async function createLocalTable(
  db: DynamoDBDocumentClient,
  tableName: string,
): Promise<void> {
  const keys = (hash: string, range: string): KeySchemaElement[] => [
    { AttributeName: hash, KeyType: "HASH" },
    { AttributeName: range, KeyType: "RANGE" },
  ];
  const attributes = new Set(
    [TABLE, ...TABLE.indexes].flatMap((k) => [k.partitionKey, k.sortKey]),
  );
  try {
    await db.send(
      new CreateTableCommand({
        TableName: tableName,
        BillingMode: "PAY_PER_REQUEST",
        KeySchema: keys(TABLE.partitionKey, TABLE.sortKey),
        AttributeDefinitions: [...attributes].map((name) => ({
          AttributeName: name,
          AttributeType: "S",
        })),
        GlobalSecondaryIndexes: TABLE.indexes.map((index) => ({
          IndexName: index.name,
          KeySchema: keys(index.partitionKey, index.sortKey),
          Projection: { ProjectionType: index.projection },
        })),
      }),
    );
  } catch (error) {
    if (!(error instanceof ResourceInUseException)) throw error;
  }
}
