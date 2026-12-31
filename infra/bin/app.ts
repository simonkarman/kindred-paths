import { GithubStack } from '../lib/github-stack.ts';
import { PilotStack } from '../lib/pilot.ts';
import { App, Tags } from 'aws-cdk-lib';
import { config, n } from '../lib/config.ts';
import { BuildStack, CertificateStack } from '../lib/foundation.ts';

const app = new App();
Tags.of(app).add('project', config.prefix);
const env = { account: config.account, region: config.region };
new CertificateStack(app, 'CertificateStack', {
  stackName: n('certificate'), env: { ...env, region: 'us-east-1' },
});
new BuildStack(app, 'BuildStack', { stackName: n('build'), env });

new GithubStack(app, 'GithubStack', {
  env, stackName: n('github'), sourceBucket: app.node.tryGetContext('sourceBucket') ?? 'synth-only',
});

new PilotStack(app, 'PilotStack', {
  env, stackName: config.prefix, terminationProtection: true,
  certificateArn: app.node.tryGetContext('certificateArn') ??
    `arn:aws:acm:us-east-1:${config.account}:certificate/00000000-0000-0000-0000-000000000000`,
  imageTag: app.node.tryGetContext('imageTag') ?? 'synth-only',
});
