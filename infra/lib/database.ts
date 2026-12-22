import { RemovalPolicy } from "aws-cdk-lib";
import {
  AttributeType,
  Billing,
  ProjectionType,
  TableV2,
} from "aws-cdk-lib/aws-dynamodb";
import { TABLE } from "@u1f4f7/core/table";
import type { Construct } from "constructs";

const keys = (names: { partitionKey: string; sortKey: string }) => ({
  partitionKey: { name: names.partitionKey, type: AttributeType.STRING },
  sortKey: { name: names.sortKey, type: AttributeType.STRING },
});

/**
 * The single table for photos, collections, and settings. SPEC.md section 4
 * lists its items and which index answers which query.
 */
export class Database extends TableV2 {
  constructor(scope: Construct, id: string) {
    super(scope, id, {
      ...keys(TABLE),
      globalSecondaryIndexes: TABLE.indexes.map((index) => ({
        ...keys(index),
        indexName: index.name,
        projectionType: ProjectionType[index.projection],
      })),
      billing: Billing.onDemand(),
      // Allows restoring to any second in the last 35 days.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE,
    });
  }
}
