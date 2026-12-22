import { Fn } from "aws-cdk-lib";
import { HttpApi, HttpMethod, HttpStage } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Code } from "aws-cdk-lib/aws-lambda";
import { Construct } from "constructs";
import type { Auth } from "./auth.ts";
import type { Database } from "./database.ts";
import { NodeFunction } from "./node-function.ts";
import type { PhotoStorage } from "./photo-storage.ts";

/** The admin API: Hono on Lambda behind an API Gateway HTTP API. */
export class Api extends Construct {
  readonly domain: string;
  private readonly gateway: HttpApi;
  private readonly integration: HttpLambdaIntegration;

  constructor(
    scope: Construct,
    id: string,
    props: { artifact: string; database: Database; photos: PhotoStorage },
  ) {
    super(scope, id);
    const { database, photos } = props;

    const handler = new NodeFunction(this, "Handler", {
      code: Code.fromAsset(props.artifact),
      handler: "lambda.handler",
      environment: {
        TABLE_NAME: database.tableName,
        ORIGINALS_BUCKET: photos.originals.bucketName,
        IMAGES_BUCKET: photos.derivatives.bucketName,
      },
    });
    database.grant(
      handler,
      "dynamodb:BatchGetItem",
      "dynamodb:ConditionCheckItem",
      "dynamodb:DeleteItem",
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:Query",
      "dynamodb:UpdateItem",
    );
    // Upload links carry the API's own permission to add originals.
    photos.originals.grantPut(handler);
    photos.originals.grantDelete(handler);
    photos.derivatives.grantDelete(handler, "images/*");

    const api = new HttpApi(this, "Gateway", { createDefaultStage: false });
    new HttpStage(this, "Stage", {
      httpApi: api,
      autoDeploy: true,
      throttle: { rateLimit: 50, burstLimit: 100 },
    });
    this.gateway = api;
    this.integration = new HttpLambdaIntegration("Integration", handler);

    // Only the health check is public.
    api.addRoutes({
      path: "/api/health",
      methods: [HttpMethod.GET],
      integration: this.integration,
    });

    this.domain = Fn.select(2, Fn.split("/", api.apiEndpoint));
  }

  /** Serves every other route, to signed-in admins only (AUTH-3). */
  addAdminRoutes(auth: Auth) {
    this.gateway.addRoutes({
      path: "/api/{proxy+}",
      methods: [HttpMethod.ANY],
      integration: this.integration,
      authorizer: new HttpUserPoolAuthorizer("Admins", auth.userPool, {
        userPoolClients: [auth.client],
      }),
      // Only access tokens have scopes, so ID tokens are refused.
      authorizationScopes: ["openid"],
    });
  }
}
