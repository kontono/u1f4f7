import { Duration, Stack } from "aws-cdk-lib";
import {
  AllowedMethods,
  CachePolicy,
  Distribution,
  Function,
  FunctionCode,
  FunctionEventType,
  FunctionRuntime,
  HttpVersion,
  OriginRequestPolicy,
  PriceClass,
  ResponseHeadersPolicy,
  ViewerProtocolPolicy,
} from "aws-cdk-lib/aws-cloudfront";
import { HttpOrigin, S3BucketOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import {
  BucketDeployment,
  CacheControl,
  Source,
} from "aws-cdk-lib/aws-s3-deployment";
import { Construct } from "constructs";
import { StaticBucket } from "./static-bucket.ts";

/** Serves index.html for app routes, which have no file extension. */
export const SPA_ROUTING = `
function handler(event) {
  var request = event.request;
  var lastSegment = request.uri.split("/").pop();
  if (lastSegment.indexOf(".") === -1) request.uri = "/index.html";
  return request;
}
`;

/** The admin app: static files, with /api/* sent to the API on the same origin. */
export class AdminApp extends Construct {
  readonly url: string;

  constructor(
    scope: Construct,
    id: string,
    props: { artifact: string; apiDomain: string },
  ) {
    super(scope, id);

    const files = new StaticBucket(this, "Files");

    const distribution = new Distribution(this, "Cdn", {
      comment: `${Stack.of(this).stackName} admin`,
      httpVersion: HttpVersion.HTTP2_AND_3,
      priceClass: PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: S3BucketOrigin.withOriginAccessControl(files),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
        functionAssociations: [
          {
            eventType: FunctionEventType.VIEWER_REQUEST,
            function: new Function(this, "SpaRouting", {
              runtime: FunctionRuntime.JS_2_0,
              code: FunctionCode.fromInline(SPA_ROUTING),
            }),
          },
        ],
      },
      additionalBehaviors: {
        "/api/*": {
          origin: new HttpOrigin(props.apiDomain),
          viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: AllowedMethods.ALLOW_ALL,
          cachePolicy: CachePolicy.CACHING_DISABLED,
          originRequestPolicy:
            OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
        },
      },
    });

    const source = Source.asset(props.artifact);
    const assets = new BucketDeployment(this, "DeployAssets", {
      sources: [source],
      destinationBucket: files,
      exclude: ["index.html"],
      cacheControl: [
        CacheControl.maxAge(Duration.days(365)),
        CacheControl.immutable(),
      ],
      prune: false,
    });
    const page = new BucketDeployment(this, "DeployPage", {
      sources: [source],
      destinationBucket: files,
      exclude: ["*"],
      include: ["index.html"],
      cacheControl: [CacheControl.noCache()],
      prune: false,
      distribution,
      distributionPaths: ["/index.html"],
    });
    // The page must not go live before the files it refers to.
    page.node.addDependency(assets);

    this.url = `https://${distribution.distributionDomainName}`;
  }
}
