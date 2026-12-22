import { Duration, RemovalPolicy } from "aws-cdk-lib";
import {
  BlockPublicAccess,
  Bucket,
  EventType,
  HttpMethods,
} from "aws-cdk-lib/aws-s3";
import { SqsDestination } from "aws-cdk-lib/aws-s3-notifications";
import { Queue } from "aws-cdk-lib/aws-sqs";
import { Construct } from "constructs";

/** Settings for buckets whose contents must outlive the stack. */
const KEEP = {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  enforceSSL: true,
  removalPolicy: RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE,
};

/** The longest that processing one photo may take. */
export const PROCESSING_TIMEOUT = Duration.minutes(2);

/** Photo files, and the queue that tells the image processor about uploads. */
export class PhotoStorage extends Construct {
  /** Uploaded files, never modified and never public. */
  readonly originals: Bucket;
  /** Resized copies, served by CloudFront. Keys start with `images/`. */
  readonly derivatives: Bucket;
  /** One message per uploaded original. */
  readonly uploads: Queue;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    this.originals = new Bucket(this, "Originals", {
      ...KEEP,
      versioned: true,
      lifecycleRules: [
        {
          // Deleted or replaced originals can be recovered for 30 days.
          noncurrentVersionExpiration: Duration.days(30),
          expiredObjectDeleteMarker: true,
          abortIncompleteMultipartUploadAfter: Duration.days(1),
        },
      ],
    });
    this.derivatives = new Bucket(this, "Derivatives", KEEP);

    this.uploads = new Queue(this, "Uploads", {
      enforceSSL: true,
      // How long a message stays hidden while being processed. AWS recommends
      // six times the function's timeout.
      visibilityTimeout: Duration.seconds(PROCESSING_TIMEOUT.toSeconds() * 6),
      deadLetterQueue: {
        maxReceiveCount: 3,
        queue: new Queue(this, "FailedUploads", {
          enforceSSL: true,
          retentionPeriod: Duration.days(14),
        }),
      },
    });
    this.originals.addEventNotification(
      EventType.OBJECT_CREATED,
      new SqsDestination(this.uploads),
    );
  }

  /** Lets pages on this site send files to the originals bucket. */
  allowUploadsFrom(origin: string) {
    this.originals.addCorsRule({
      allowedOrigins: [origin],
      allowedMethods: [HttpMethods.POST],
      allowedHeaders: ["*"],
      maxAge: 3600,
    });
  }
}
