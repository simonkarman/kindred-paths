export const config = {
  account: process.env.KP_AWS_ACCOUNT ?? '111111111111',
  region: 'eu-west-1',
  zoneName: 'aws.karman.dev',
  hostedZoneId: process.env.KP_ZONE_ID ?? 'ZTESTONLY',
  prefix: 'kindred-paths',
  domainName: 'kindred-paths.aws.karman.dev',
};
export const n = (suffix: string) => config.prefix + '-' + suffix;
