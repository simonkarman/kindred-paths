import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { Certificate, CertificateValidation } from 'aws-cdk-lib/aws-certificatemanager';
import { HostedZone } from 'aws-cdk-lib/aws-route53';
import { Bucket, BlockPublicAccess, BucketEncryption } from 'aws-cdk-lib/aws-s3';
import { Repository, TagMutability } from 'aws-cdk-lib/aws-ecr';
import { Project, BuildSpec, LinuxBuildImage, ComputeType, Source } from 'aws-cdk-lib/aws-codebuild';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';
import { config, n } from './config.ts';

export const zoneFor = (stack: Stack) => HostedZone.fromHostedZoneAttributes(stack, 'HostedZone', {
  hostedZoneId: config.hostedZoneId, zoneName: config.zoneName,
});

export class CertificateStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);
    const cert = new Certificate(this, 'Certificate', {
      domainName: config.domainName, validation: CertificateValidation.fromDns(zoneFor(this)),
    });
    new CfnOutput(this, 'CertificateArn', { value: cert.certificateArn });
  }
}

// The builder can only read staged application code and push the pilot image.
// No credentials, workspace, collection, or secrets are part of the build.
export class BuildStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps) {
    super(scope, id, props);
    const source = new Bucket(this, 'Source', {
      encryption: BucketEncryption.S3_MANAGED, blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true, lifecycleRules: [{ expiration: Duration.days(7) }],
    });
    const repo = new Repository(this, 'Images', {
      repositoryName: n('pilot'), imageTagMutability: TagMutability.IMMUTABLE,
      removalPolicy: RemovalPolicy.RETAIN, imageScanOnPush: true,
    });
    const build = new Project(this, 'Build', {
      projectName: n('pilot-build'), timeout: Duration.minutes(30),
      source: Source.s3({ bucket: source, path: 'source.zip' }),
      environment: { buildImage: LinuxBuildImage.STANDARD_7_0, computeType: ComputeType.MEDIUM, privileged: true },
      environmentVariables: { REPOSITORY: { value: repo.repositoryUri } },
      logging: { cloudWatch: { logGroup: new LogGroup(this, 'Logs', { retention: RetentionDays.ONE_WEEK }) } },
      buildSpec: BuildSpec.fromObject({
        version: '0.2',
        phases: { build: { commands: [
          'set -eu',
          'aws ecr get-login-password | docker login --username AWS --password-stdin "${REPOSITORY%%/*}"',
          'docker build --platform linux/amd64 --provenance=false -f infra/Dockerfile -t "$REPOSITORY:$CODEBUILD_BUILD_NUMBER" .',
          'docker push "$REPOSITORY:$CODEBUILD_BUILD_NUMBER"',
        ] } },
      }),
    });
    repo.grantPullPush(build);
    new CfnOutput(this, 'SourceBucket', { value: source.bucketName });
    new CfnOutput(this, 'BuildProject', { value: build.projectName });
  }
}
