import { test } from 'node:test';
import { App } from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { PilotStack } from '../lib/pilot.ts';

test('private data, invite-only users, signed Lambda origin and uncached CloudFront routes', () => {
  const stack = new PilotStack(new App(), 'Test', {
    env: { account: '111111111111', region: 'eu-west-1' },
    certificateArn: 'arn:aws:acm:us-east-1:111111111111:certificate/00000000-0000-0000-0000-000000000000', imageTag: 'test',
  });
  const t = Template.fromStack(stack);
  t.hasResourceProperties('AWS::Cognito::UserPool', { AdminCreateUserConfig: { AllowAdminCreateUserOnly: true } });
  t.hasResourceProperties('AWS::Cognito::UserPoolClient', { AllowedOAuthFlows: ['code'] });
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
