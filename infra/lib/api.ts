import { Fn } from "aws-cdk-lib";
import { HttpApi, HttpMethod, HttpStage } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpUserPoolAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Code } from "aws-cdk-lib/aws-lambda";
import { Construct } from "constructs";
import type { Auth } from "./auth.ts";
import { NodeFunction } from "./node-function.ts";

/** The admin API: Hono on Lambda behind an API Gateway HTTP API. */
export class Api extends Construct {
  readonly domain: string;
  private readonly gateway: HttpApi;
  private readonly integration: HttpLambdaIntegration;

  constructor(scope: Construct, id: string, props: { artifact: string }) {
    super(scope, id);

    const handler = new NodeFunction(this, "Handler", {
      code: Code.fromAsset(props.artifact),
      handler: "lambda.handler",
    });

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
