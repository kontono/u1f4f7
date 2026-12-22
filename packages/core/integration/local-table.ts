import {
  CreateTableCommand,
  DeleteTableCommand,
  type KeySchemaElement,
} from "@aws-sdk/client-dynamodb";
import { createDb, TABLE } from "../src/db/index.ts";

/** Creates an empty table in DynamoDB Local, which `compose.yml` runs. */
export async function createLocalTable() {
  const db = createDb({
    endpoint: "http://localhost:8000",
    region: "local",
    // DynamoDB Local requires credentials but accepts any.
    credentials: { accessKeyId: "local", secretAccessKey: "local" },
  });
  const tableName = `test-${crypto.randomUUID()}`;
  const keys = (hash: string, range: string): KeySchemaElement[] => [
    { AttributeName: hash, KeyType: "HASH" },
    { AttributeName: range, KeyType: "RANGE" },
  ];
  const attributes = new Set(
    [TABLE, ...TABLE.indexes].flatMap((k) => [k.partitionKey, k.sortKey]),
  );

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
  return {
    db,
    tableName,
    drop: () => db.send(new DeleteTableCommand({ TableName: tableName })),
  };
}
