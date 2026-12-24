import { Duration, Stack } from "aws-cdk-lib";
import type { ICertificate } from "aws-cdk-lib/aws-certificatemanager";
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
import type { IBucket } from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";
import type { Auth } from "./auth.ts";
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
  private readonly files: IBucket;
  private readonly distribution: Distribution;
  private readonly page: BucketDeployment;

  constructor(
    scope: Construct,
    id: string,
    props: {
      artifact: string;
      domainName: string;
      certificate: ICertificate;
      apiDomain: string;
      images: IBucket;
    },
  ) {
    super(scope, id);

    const files = new StaticBucket(this, "Files");

    const distribution = new Distribution(this, "Cdn", {
      comment: `${Stack.of(this).stackName} admin`,
      domainNames: [props.domainName],
      certificate: props.certificate,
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
        // The same files as on the public site, for previews.
        "/images/*": {
          origin: S3BucketOrigin.withOriginAccessControl(props.images),
          viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: CachePolicy.CACHING_OPTIMIZED,
          responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
        },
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

    this.files = files;
    this.distribution = distribution;
    this.page = page;
    this.url = `https://${props.domainName}`;
  }

  /**
   * Tells the app where to sign in, in a file it loads at startup. None of it
   * is secret. These values only exist once AWS has created the user pool,
   * so they can't be built into the app.
   */
  configureAuth(auth: Auth) {
    const config = new BucketDeployment(this, "DeployConfig", {
      sources: [
        Source.jsonData("config.json", {
          auth: {
            authority: auth.userPool.userPoolProviderUrl,
            clientId: auth.client.userPoolClientId,
            signInUrl: auth.signInUrl,
          },
        }),
      ],
      destinationBucket: this.files,
      cacheControl: [CacheControl.noCache()],
      prune: false,
      distribution: this.distribution,
      distributionPaths: ["/config.json"],
    });
    // The page needs this file to start.
    this.page.node.addDependency(config);
  }
}
