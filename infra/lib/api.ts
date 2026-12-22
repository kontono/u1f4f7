import { Fn } from "aws-cdk-lib";
import { HttpApi, HttpMethod, HttpStage } from "aws-cdk-lib/aws-apigatewayv2";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import { Code } from "aws-cdk-lib/aws-lambda";
import { Construct } from "constructs";
import { NodeFunction } from "./node-function.ts";

/** The admin API: Hono on Lambda behind an API Gateway HTTP API. */
export class Api extends Construct {
  readonly domain: string;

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
    // Only the health check is public. Other routes arrive with Cognito (AUTH-3).
    api.addRoutes({
      path: "/api/health",
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration("Integration", handler),
    });

    this.domain = Fn.select(2, Fn.split("/", api.apiEndpoint));
  }
}
