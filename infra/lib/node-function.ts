import { Duration, RemovalPolicy } from "aws-cdk-lib";
import {
  Architecture,
  Function,
  type FunctionProps,
  Runtime,
} from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import type { Construct } from "constructs";

type NodeFunctionProps = Pick<FunctionProps, "code" | "handler"> &
  Partial<FunctionProps>;

/** A Lambda function with this project's defaults. */
export class NodeFunction extends Function {
  constructor(scope: Construct, id: string, props: NodeFunctionProps) {
    super(scope, id, {
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      memorySize: 1024,
      timeout: Duration.seconds(10),
      logGroup: new LogGroup(scope, `${id}Logs`, {
        retention: RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
      ...props,
    });
  }
}
