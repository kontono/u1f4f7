import { CfnOutput, Stack, type StackProps } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { AdminApp } from "./admin-app.ts";
import { Api } from "./api.ts";
import { Auth } from "./auth.ts";
import { Database } from "./database.ts";
import { ImageProcessor } from "./image-processor.ts";
import { PhotoStorage } from "./photo-storage.ts";
import { PublicSite } from "./public-site.ts";

export interface AppStackProps extends StackProps {
  /** Directories holding the built output of each app. */
  readonly artifacts: {
    readonly web: string;
    readonly admin: string;
    readonly api: string;
    readonly imageProcessor: string;
  };
}

export class AppStack extends Stack {
  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);

    const database = new Database(this, "Database");
    const photos = new PhotoStorage(this, "Photos");
    new ImageProcessor(this, "ImageProcessor", {
      artifact: props.artifacts.imageProcessor,
      database,
      photos,
    });

    const site = new PublicSite(this, "PublicSite", {
      artifact: props.artifacts.web,
      database,
      images: photos.derivatives,
    });
    const api = new Api(this, "Api", {
      artifact: props.artifacts.api,
      database,
      photos,
    });
    const admin = new AdminApp(this, "AdminApp", {
      artifact: props.artifacts.admin,
      apiDomain: api.domain,
      images: photos.derivatives,
    });
    photos.allowUploadsFrom(admin.url);

    const auth = new Auth(this, "Auth", { adminUrl: admin.url });
    api.addAdminRoutes(auth);
    admin.configureAuth(auth);

    new CfnOutput(this, "SiteUrl", { value: site.url });
    new CfnOutput(this, "AdminUrl", { value: admin.url });
    new CfnOutput(this, "UserPoolId", { value: auth.userPool.userPoolId });
  }
}
