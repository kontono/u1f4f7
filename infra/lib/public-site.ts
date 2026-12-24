import { Duration, Stack } from "aws-cdk-lib";
import type { ICertificate } from "aws-cdk-lib/aws-certificatemanager";
import {
  AllowedMethods,
  CacheCookieBehavior,
  CachePolicy,
  CacheHeaderBehavior,
  CacheQueryStringBehavior,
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
import {
  FunctionUrlOrigin,
  S3BucketOrigin,
} from "aws-cdk-lib/aws-cloudfront-origins";
import {
  Code,
  FunctionUrlAuthType,
  LayerVersion,
} from "aws-cdk-lib/aws-lambda";
import {
  BucketDeployment,
  CacheControl,
  Source,
} from "aws-cdk-lib/aws-s3-deployment";
import type { IBucket } from "aws-cdk-lib/aws-s3";
import { Construct } from "constructs";
import type { Database } from "./database.ts";
import { NodeFunction } from "./node-function.ts";
import { StaticBucket } from "./static-bucket.ts";

/** AWS-published layer that lets a normal web server run on Lambda (v1.1.0). */
const WEB_ADAPTER_LAYER = "753240598075:layer:LambdaAdapterLayerArm64:30";

/** Sends www visitors to the same page on the main address. */
export const WWW_REDIRECT = `
function handler(event) {
  var request = event.request;
  var host = request.headers.host.value;
  if (host.indexOf("www.") !== 0) return request;
  return {
    statusCode: 301,
    statusDescription: "Moved Permanently",
    headers: { location: { value: "https://" + host.slice(4) + request.uri } },
  };
}
`;

/** The Astro site: rendered by Lambda, cached and served by CloudFront. */
export class PublicSite extends Construct {
  readonly url: string;

  constructor(
    scope: Construct,
    id: string,
    props: {
      artifact: string;
      domainName: string;
      certificate: ICertificate;
      database: Database;
      images: IBucket;
    },
  ) {
    super(scope, id);

    const server = new NodeFunction(this, "Server", {
      code: Code.fromAsset(props.artifact),
      handler: "run.sh",
      layers: [
        LayerVersion.fromLayerVersionArn(
          this,
          "WebAdapter",
          `arn:aws:lambda:${Stack.of(this).region}:${WEB_ADAPTER_LAYER}`,
        ),
      ],
      environment: {
        AWS_LAMBDA_EXEC_WRAPPER: "/opt/bootstrap",
        AWS_LWA_PORT: "8080",
        HOST: "127.0.0.1",
        PORT: "8080",
        TABLE_NAME: props.database.tableName,
      },
    });
    // Visitors can never cause a write, even through a bug in the site.
    props.database.grant(
      server,
      "dynamodb:BatchGetItem",
      "dynamodb:GetItem",
      "dynamodb:Query",
    );
    const serverUrl = server.addFunctionUrl({
      authType: FunctionUrlAuthType.AWS_IAM,
    });

    const assets = new StaticBucket(this, "Assets");
    const filesFrom = (bucket: IBucket) => ({
      origin: S3BucketOrigin.withOriginAccessControl(bucket),
      viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      cachePolicy: CachePolicy.CACHING_OPTIMIZED,
      responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
    });
    const assetBehavior = filesFrom(assets);

    const distribution = new Distribution(this, "Cdn", {
      comment: `${Stack.of(this).stackName} public site`,
      domainNames: [props.domainName, `www.${props.domainName}`],
      certificate: props.certificate,
      httpVersion: HttpVersion.HTTP2_AND_3,
      priceClass: PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: FunctionUrlOrigin.withOriginAccessControl(serverUrl),
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: AllowedMethods.ALLOW_GET_HEAD,
        // Pages are identical for every visitor, so cookies, headers, and query
        // strings are left out of the cache key to keep the hit rate high.
        cachePolicy: new CachePolicy(this, "PageCache", {
          minTtl: Duration.seconds(0),
          defaultTtl: Duration.days(1),
          maxTtl: Duration.days(365),
          cookieBehavior: CacheCookieBehavior.none(),
          headerBehavior: CacheHeaderBehavior.none(),
          queryStringBehavior: CacheQueryStringBehavior.none(),
          enableAcceptEncodingBrotli: true,
          enableAcceptEncodingGzip: true,
        }),
        originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        responseHeadersPolicy: ResponseHeadersPolicy.SECURITY_HEADERS,
        functionAssociations: [
          {
            eventType: FunctionEventType.VIEWER_REQUEST,
            function: new Function(this, "WwwRedirect", {
              runtime: FunctionRuntime.JS_2_0,
              code: FunctionCode.fromInline(WWW_REDIRECT),
            }),
          },
        ],
      },
      additionalBehaviors: {
        "/_astro/*": assetBehavior,
        "/favicon.svg": assetBehavior,
        // The path is also the S3 key, so no rewriting is needed.
        "/images/*": filesFrom(props.images),
      },
    });

    const deployment = new BucketDeployment(this, "DeployAssets", {
      sources: [Source.asset(`${props.artifact}/client`)],
      destinationBucket: assets,
      cacheControl: [CacheControl.maxAge(Duration.days(1))],
      // Keep old files: cached pages may still refer to them.
      prune: false,
      distribution,
      distributionPaths: ["/*"],
    });
    // Clear cached pages only after the new server is live.
    deployment.node.addDependency(server);

    this.url = `https://${props.domainName}`;
  }
}
