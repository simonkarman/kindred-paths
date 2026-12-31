import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import { PolicyDocument, PolicyStatement, Role, WebIdentityPrincipal } from 'aws-cdk-lib/aws-iam';
import type { Construct } from 'constructs';
import { config, n } from './config.ts';

// Installed separately by the account owner. Reuse the provider shared with Tracker and World Building.
export class GithubStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { sourceBucket: string }) {
    super(scope, id, props);
    const { account, region } = this;
    const host = 'token.actions.githubusercontent.com';
    const allow = (actions: string[], ...resources: string[]) => new PolicyStatement({ actions, resources });
    const stack = (name: string, location = region) => `arn:aws:cloudformation:${location}:${account}:stack/${name}/*`;
    const bootstrap = (kind: string) => `arn:aws:iam::${account}:role/cdk-hnb659fds-${kind}-role-${account}-${region}`;
    const builder = `arn:aws:codebuild:${region}:${account}`;
    const role = new Role(this, 'DeployRole', {
      roleName: n('github-deploy'),
      description: 'Kindred Paths production deploys from simonkarman/kindred-paths main',
      assumedBy: new WebIdentityPrincipal(`arn:aws:iam::${account}:oidc-provider/${host}`, {
        StringEquals: {
          [host + ':aud']: 'sts.amazonaws.com',
          [host + ':sub']: 'repo:simonkarman/kindred-paths:ref:refs/heads/main',
        },
      }),
      inlinePolicies: {
        [n('github-deploy-access')]: new PolicyDocument({ statements: [
          allow(['sts:AssumeRole'], bootstrap('deploy'), bootstrap('file-publishing')),
          allow(['cloudformation:DescribeStacks'], stack(config.prefix), stack(n('build')), stack(n('certificate'), 'us-east-1')),
          allow(['s3:PutObject'], `arn:aws:s3:::${props.sourceBucket}/source.zip`),
          allow(['codebuild:StartBuild'], builder + ':project/' + n('pilot-build')),
          allow(['codebuild:BatchGetBuilds'], builder + ':build/' + n('pilot-build') + ':*', builder + ':project/' + n('pilot-build')),
          allow(['ecr:DescribeImages'], `arn:aws:ecr:${region}:${account}:repository/${n('pilot')}`),
        ] }),
      },
    });
    new CfnOutput(this, 'DeployRoleArn', { value: role.roleArn });
  }
}
