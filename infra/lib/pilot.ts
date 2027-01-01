import { CfnOutput, Fn, Duration, RemovalPolicy, Size, Stack, type StackProps } from 'aws-cdk-lib';
import { Certificate } from 'aws-cdk-lib/aws-certificatemanager';
import { Bucket, BlockPublicAccess, BucketEncryption } from 'aws-cdk-lib/aws-s3';
import { Repository } from 'aws-cdk-lib/aws-ecr';
import { Architecture, DockerImageCode, DockerImageFunction, FunctionUrlAuthType } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { AccountRecovery, OAuthScope, UserPool, UserPoolClient, CfnUserPoolGroup } from 'aws-cdk-lib/aws-cognito';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import { AllowedMethods, CachePolicy, Distribution, Function as EdgeFunction, FunctionCode, FunctionEventType,
  OriginRequestPolicy, SecurityPolicyProtocol, ViewerProtocolPolicy } from 'aws-cdk-lib/aws-cloudfront';
import { HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { FunctionUrlOrigin, HttpOrigin } from 'aws-cdk-lib/aws-cloudfront-origins';
import { ARecord, AaaaRecord, RecordTarget } from 'aws-cdk-lib/aws-route53';
import { CloudFrontTarget } from 'aws-cdk-lib/aws-route53-targets';
import type { Construct } from 'constructs';
import { config, n } from './config.ts';
import { zoneFor } from './foundation.ts';

export class PilotStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { certificateArn: string; imageTag: string }) {
    super(scope, id, props);
    const origin = 'https://' + config.domainName;
    const pool = new UserPool(this, 'Editors', {
      userPoolName: n('editors'), selfSignUpEnabled: false,
      signInAliases: { email: true }, autoVerify: { email: true },
      accountRecovery: AccountRecovery.EMAIL_ONLY, removalPolicy: RemovalPolicy.RETAIN,
      deletionProtection: true,
      userInvitation: {
        emailSubject: 'Your Kindred Paths editor account',
        emailBody: '<p>Sign in at <a href="' + origin + '/auth/login">Kindred Paths</a> as {username} with temporary password {####}.</p>',
      },
    });
    new CfnUserPoolGroup(this, 'EditorsGroup', { groupName: 'editors', userPoolId: pool.userPoolId });
    const domain = pool.addDomain('Login', { cognitoDomain: { domainPrefix: n('simonkarman') } });
    const client = new UserPoolClient(this, 'WebClient', {
      userPool: pool, refreshTokenValidity: Duration.days(30), enableTokenRevocation: true, generateSecret: false, preventUserExistenceErrors: true,
      oAuth: {
        flows: { authorizationCodeGrant: true }, scopes: [OAuthScope.OPENID, OAuthScope.EMAIL],
        callbackUrls: [origin + '/auth/callback'], logoutUrls: [origin + '/'],
      },
    });
    const data = new Bucket(this, 'PilotData', {
      versioned: true, removalPolicy: RemovalPolicy.RETAIN,
      encryption: BucketEncryption.S3_MANAGED, blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true, lifecycleRules: [
        { noncurrentVersionExpiration: Duration.days(30) },
        { prefix: 'renders/', expiration: Duration.days(30), noncurrentVersionExpiration: Duration.days(1) },
      ],
    });
    const key = StringParameter.fromSecureStringParameterAttributes(this, 'AnthropicKey', {
      parameterName: '/' + config.prefix + '/pilot/anthropic',
    });
    const fn = new DockerImageFunction(this, 'Web', {
      functionName: n('pilot'), architecture: Architecture.X86_64,
      code: DockerImageCode.fromEcr(Repository.fromRepositoryName(this, 'Images', n('pilot')), { tagOrDigest: props.imageTag }),
      memorySize: 3072, ephemeralStorageSize: Size.gibibytes(2),
      timeout: Duration.seconds(120), reservedConcurrentExecutions: 32,
      logGroup: new LogGroup(this, 'WebLogs', { retention: RetentionDays.ONE_WEEK }),
      environment: {
        KP_RELEASE: props.imageTag,
        KP_ORIGIN: origin, KP_POOL_ID: pool.userPoolId, KP_CLIENT_ID: client.userPoolClientId,
        KP_LOGIN: domain.baseUrl(), KP_BUCKET: data.bucketName, KP_PUBLIC_QUERY: 'set:HRB',
        KP_AI_PARAMETER: key.parameterName, KP_HOSTED: '1',
      },
    });
    key.grantRead(fn);
    data.grantRead(fn, 'pilot.json');
    data.grantPut(fn, 'pilot.json');
    data.grantRead(fn, 'library/*');
    data.grantRead(fn, 'renders/*');
    data.grantPut(fn, 'renders/*');
    data.grantRead(fn, 'mcp-keys.json');
    data.grantPut(fn, 'mcp-keys.json');
    // Function URL origin signing replaces Authorization and requires a payload hash.
    // Forward only the MCP endpoint through HTTP API so standard clients can use Bearer.
    const mcp = new HttpApi(this, 'McpApi');
    mcp.addRoutes({
      path: '/mcp', methods: [HttpMethod.POST, HttpMethod.GET, HttpMethod.DELETE],
      integration: new HttpLambdaIntegration('Mcp', fn),
    });
    const url = fn.addFunctionUrl({ authType: FunctionUrlAuthType.AWS_IAM });
    // A PKCE challenge cookie is host-only. Move visitors to Route 53 before
    // they start sign-in, even from a bookmark on the distribution hostname.
    const canonical = new EdgeFunction(this, 'CanonicalHost', {
      code: FunctionCode.fromInline(`
function handler(event) {
  var r = event.request;
  if (r.headers.host.value === '${config.domainName}') return r;
  if (r.method !== 'GET' && r.method !== 'HEAD') return { statusCode: 403 };
  var path = r.uri;
  // Never forward authorization responses or arbitrary query strings across hosts.
  if (path.indexOf('/auth/') === 0) path = '/auth/login';
  else if (path === '/' || path === '/search') {
    var q = r.querystring.q;
    if (q) path += '?q=' + q.value.replace(/#/g, '%23');
  }
  return { statusCode: 302, headers: {
    location: { value: '${origin}' + path },
    'cache-control': { value: 'no-store' },
    'referrer-policy': { value: 'no-referrer' }
  }};
}`),
    });
    const distribution = new Distribution(this, 'Distribution', {
      domainNames: [config.domainName],
      certificate: Certificate.fromCertificateArn(this, 'TLS', props.certificateArn),
      minimumProtocolVersion: SecurityPolicyProtocol.TLS_V1_2_2021,
      additionalBehaviors: {
        '/mcp': {
          origin: new HttpOrigin(Fn.select(2, Fn.split('/', mcp.apiEndpoint))),
          allowedMethods: AllowedMethods.ALLOW_ALL,
          functionAssociations: [{ function: canonical, eventType: FunctionEventType.VIEWER_REQUEST }],
          viewerProtocolPolicy: ViewerProtocolPolicy.HTTPS_ONLY,
          cachePolicy: CachePolicy.CACHING_DISABLED,
          originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
      defaultBehavior: {
        origin: FunctionUrlOrigin.withOriginAccessControl(url, { readTimeout: Duration.seconds(120) }),
        allowedMethods: AllowedMethods.ALLOW_ALL,
        functionAssociations: [{ function: canonical, eventType: FunctionEventType.VIEWER_REQUEST }],
        viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: CachePolicy.CACHING_DISABLED,
        originRequestPolicy: OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      },
      errorResponses: [400, 403, 404, 500, 502, 503, 504].map(httpStatus => ({ httpStatus, ttl: Duration.seconds(0) })),
    });
    const zone = zoneFor(this);
    const target = RecordTarget.fromAlias(new CloudFrontTarget(distribution));
    new ARecord(this, 'Alias', { zone, recordName: config.domainName, target });
    new AaaaRecord(this, 'AliasV6', { zone, recordName: config.domainName, target });
    new CfnOutput(this, 'Url', { value: origin });
    new CfnOutput(this, 'DistributionId', { value: distribution.distributionId });
    new CfnOutput(this, 'UserPoolId', { value: pool.userPoolId });
    new CfnOutput(this, 'UserPoolClientId', { value: client.userPoolClientId });
    new CfnOutput(this, 'DataBucket', { value: data.bucketName });
  }
}
