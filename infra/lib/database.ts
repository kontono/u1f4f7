import { RemovalPolicy } from "aws-cdk-lib";
import {
  AttributeType,
  Billing,
  ProjectionType,
  TableV2,
} from "aws-cdk-lib/aws-dynamodb";
import type { Construct } from "constructs";

const text = (name: string) => ({ name, type: AttributeType.STRING });

/**
 * The single table for photos, collections, and settings. SPEC.md section 4
 * lists its items and which index answers which query.
 */
export class Database extends TableV2 {
  constructor(scope: Construct, id: string) {
    super(scope, id, {
      partitionKey: text("PK"),
      sortKey: text("SK"),
      globalSecondaryIndexes: [
        {
          // Ordered lists: all photos, all collections, photos in a collection.
          indexName: "GSI1",
          partitionKey: text("GSI1PK"),
          sortKey: text("GSI1SK"),
        },
        {
          // The collections that contain a photo.
          indexName: "GSI2",
          partitionKey: text("GSI2PK"),
          sortKey: text("PK"),
          projectionType: ProjectionType.KEYS_ONLY,
        },
      ],
      billing: Billing.onDemand(),
      // Allows restoring to any second in the last 35 days.
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE,
    });
  }
}
