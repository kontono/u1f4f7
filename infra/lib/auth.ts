import { Duration, RemovalPolicy } from "aws-cdk-lib";
import {
  AccountRecovery,
  CfnManagedLoginBranding,
  FeaturePlan,
  ManagedLoginVersion,
  Mfa,
  OAuthScope,
  PasskeyUserVerification,
  UserPool,
  type UserPoolClient,
} from "aws-cdk-lib/aws-cognito";
import { Construct } from "constructs";

const DOMAIN_PREFIX = "u1f4f7-admin";

/** Admin accounts and the hosted sign-in page (AUTH-1, AUTH-2). */
export class Auth extends Construct {
  readonly userPool: UserPool;
  readonly client: UserPoolClient;
  /** Address of the sign-in page. */
  readonly signInUrl: string;

  constructor(scope: Construct, id: string, props: { adminUrl: string }) {
    super(scope, id);

    this.userPool = new UserPool(this, "Admins", {
      featurePlan: FeaturePlan.ESSENTIALS,
      // Accounts can only be created with AWS credentials. See the README.
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      // Admins use a passkey, which is two factors in one: the device, plus the
      // fingerprint, face, or PIN that unlocks it. A password is only for the
      // first sign-in, to add the passkey. Cognito's own MFA setting stays off
      // because it would demand an authenticator app before that.
      signInPolicy: {
        allowedFirstAuthFactors: { password: true, passkey: true },
      },
      passkeyUserVerification: PasskeyUserVerification.REQUIRED,
      // Passkeys belong to the sign-in domain below, which Cognito uses by
      // default. Setting it here fails, because the domain doesn't exist until
      // after the user pool. Changing the domain invalidates every passkey.
      mfa: Mfa.OFF,
      passwordPolicy: {
        minLength: 14,
        tempPasswordValidity: Duration.days(3),
      },
      // Otherwise, access to the email inbox would be enough to get in.
      accountRecovery: AccountRecovery.NONE,
      userInvitation: {
        emailSubject: "Your 1F4F7 admin account",
        emailBody: `Sign in at ${props.adminUrl} as {username} with the temporary password {####}`,
      },
      deletionProtection: true,
      removalPolicy: RemovalPolicy.RETAIN_ON_UPDATE_OR_DELETE,
    });

    const domain = this.userPool.addDomain("Domain", {
      cognitoDomain: { domainPrefix: DOMAIN_PREFIX },
      managedLoginVersion: ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });
    this.signInUrl = domain.baseUrl();

    this.client = this.userPool.addClient("AdminApp", {
      // A browser app can't keep a secret; it uses PKCE instead.
      generateSecret: false,
      preventUserExistenceErrors: true,
      // Lets the sign-in page offer a choice of passkey or password.
      authFlows: { user: true },
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [OAuthScope.OPENID, OAuthScope.EMAIL],
        callbackUrls: [
          `${props.adminUrl}/auth/callback`,
          `${props.adminUrl}/auth/passkey-added`,
        ],
        logoutUrls: [props.adminUrl],
      },
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(1),
      // Each refresh token works once, so a stolen one soon stops working.
      refreshTokenRotationGracePeriod: Duration.seconds(30),
    });

    // The sign-in page doesn't appear for a client without a style.
    new CfnManagedLoginBranding(this, "Style", {
      userPoolId: this.userPool.userPoolId,
      clientId: this.client.userPoolClientId,
      useCognitoProvidedValues: true,
    });
  }
}
