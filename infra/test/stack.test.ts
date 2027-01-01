import { test } from 'node:test';
import { App } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { GithubStack } from '../lib/github-stack.ts';
import { PilotStack } from '../lib/pilot.ts';

test('private data, invite-only users, signed Lambda origin and uncached CloudFront routes', () => {
  const stack = new PilotStack(new App(), 'Test', {
    env: { account: '111111111111', region: 'eu-west-1' },
    certificateArn: 'arn:aws:acm:us-east-1:111111111111:certificate/00000000-0000-0000-0000-000000000000', imageTag: 'test',
  });
  const t = Template.fromStack(stack);
  t.hasResourceProperties('AWS::Cognito::UserPool', { AdminCreateUserConfig: { AllowAdminCreateUserOnly: true } });
  t.hasResourceProperties('AWS::Cognito::UserPoolClient', { AllowedOAuthFlows: ['code'], RefreshTokenValidity: 43200, EnableTokenRevocation: true });
  t.resourceCountIs('AWS::ApiGatewayV2::Route', 3);
  for (const verb of ['POST', 'GET', 'DELETE'])
    t.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: verb + ' /mcp' });
  t.hasResourceProperties('AWS::Lambda::Url', { AuthType: 'AWS_IAM' });
  t.hasResourceProperties('AWS::Lambda::Function', { Environment: { Variables: {
    KP_PUBLIC_QUERY: 'set:HRB', KP_LIBRARY_QUERY: Match.absent(),
    KP_AI_PARAMETER: '/kindred-paths/pilot/anthropic', ANTHROPIC_API_KEY: Match.absent(),
  } } });
  t.hasResourceProperties('AWS::S3::Bucket', {
    PublicAccessBlockConfiguration: { BlockPublicAcls: true, BlockPublicPolicy: true, IgnorePublicAcls: true, RestrictPublicBuckets: true },
    VersioningConfiguration: { Status: 'Enabled' },
  });
  t.hasResourceProperties('AWS::CloudFront::Distribution', { DistributionConfig: {
    CacheBehaviors: [Match.objectLike({
      PathPattern: '/mcp', ViewerProtocolPolicy: 'https-only', CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
    })],
    DefaultCacheBehavior: {
      CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
      FunctionAssociations: [{ EventType: 'viewer-request', FunctionARN: Match.anyValue() }],
    },
    Origins: Match.arrayWith([Match.objectLike({ OriginAccessControlId: Match.anyValue() })]),
  } });
});

test('GitHub deployment reuses the OIDC provider and trusts only this repository on main', () => {
  const stack = new GithubStack(new App(), 'GitHubTest', {
    env: { account: '111111111111', region: 'eu-west-1' }, sourceBucket: 'app-source',
  });
  const t = Template.fromStack(stack);
  t.resourceCountIs('AWS::IAM::OIDCProvider', 0);
  t.hasResourceProperties('AWS::IAM::Role', {
    RoleName: 'kindred-paths-github-deploy',
    AssumeRolePolicyDocument: { Statement: [{
      Action: 'sts:AssumeRoleWithWebIdentity', Effect: 'Allow',
      Principal: { Federated: 'arn:aws:iam::111111111111:oidc-provider/token.actions.githubusercontent.com' },
      Condition: { StringEquals: {
        'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
        'token.actions.githubusercontent.com:sub': 'repo:simonkarman/kindred-paths:ref:refs/heads/main',
      } },
    }] },
    Policies: [Match.objectLike({ PolicyDocument: { Statement: Match.arrayWith([
      { Action: 's3:PutObject', Effect: 'Allow', Resource: 'arn:aws:s3:::app-source/source.zip' },
    ]) } })],
  });
});
