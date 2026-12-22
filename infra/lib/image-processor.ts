import { Code } from "aws-cdk-lib/aws-lambda";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import { Construct } from "constructs";
import type { Database } from "./database.ts";
import { NodeFunction } from "./node-function.ts";
import { type PhotoStorage, PROCESSING_TIMEOUT } from "./photo-storage.ts";

/** Makes web-sized copies of each uploaded photo. */
export class ImageProcessor extends Construct {
  constructor(
    scope: Construct,
    id: string,
    props: { artifact: string; database: Database; photos: PhotoStorage },
  ) {
    super(scope, id);
    const { database, photos } = props;

    const processor = new NodeFunction(this, "Function", {
      code: Code.fromAsset(props.artifact),
      handler: "lambda.handler",
      // Lambda's CPU share grows with memory, and encoding images needs both.
      memorySize: 3008,
      timeout: PROCESSING_TIMEOUT,
      environment: {
        TABLE_NAME: database.tableName,
        ORIGINALS_BUCKET: photos.originals.bucketName,
        IMAGES_BUCKET: photos.derivatives.bucketName,
      },
    });
    photos.originals.grantRead(processor);
    photos.derivatives.grantPut(processor, "images/*");
    photos.derivatives.grantDelete(processor, "images/*");
    database.grant(processor, "dynamodb:UpdateItem");

    processor.addEventSource(
      new SqsEventSource(photos.uploads, {
        // One photo at a time, so a failure only affects that photo.
        batchSize: 1,
        // The account can run 10 Lambdas at once in total (M0-5). This leaves
        // room for the site during a large upload; the rest wait in the queue.
        maxConcurrency: 4,
      }),
    );
  }
}
