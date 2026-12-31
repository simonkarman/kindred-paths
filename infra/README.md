# Hosted Harbor pilot

[Open Kindred Paths](https://kindred-paths.aws.karman.dev/) to browse the public gallery.
[Sign in](https://kindred-paths.aws.karman.dev/auth/login) with the invited email address and set a personal password on first use.
The distribution redirects its generated hostname to the Route 53 name before sign-in. This keeps the PKCE cookie on the callback host.
The Cognito access token lives in an HttpOnly, Secure cookie for up to one hour. Sign in again after expiry.
Sign out clears this origin's browser storage. Save important work first.

## Access and publishing

- The pilot starts with seven synthetic HRB cards and one LAB control. No private collection files, local chats, or GLD images are imported.
- A saved card with the exact public set tag becomes public immediately. Changing the tag away from that set or deleting the card removes it from subsequent public reads. An already downloaded copy stays with its recipient.
- Guests can search printed card data, view full images and open card links. The guest search runs on the server-approved subset. The scope is never supplied by a browser parameter. The server enforces the same scope on image URLs, including second faces.
- `KP_PUBLIC_QUERY` accepts a single exact `set:CODE` expression. The runtime default is `set:KMR`. The pilot stack overrides it with `set:HRB`. Invalid expressions yield an empty collection. Do not remove the pilot override or import the real collection without a separate migration and publication review.
- Cognito self-registration is disabled. Membership of the `editors` group grants full shared editing access, including saved cards, notes, drafts, chats, history and billable AI. Use a single editor account for the pilot.
- The gateway accepts same-origin JSON writes only. CloudFront signs the private Lambda URL. Editor HTML, APIs and card images are uncached at the edge. The browser only receives the app's responses. The server reads the Anthropic key from an encrypted standard Parameter Store value on authenticated AI routes and refreshes it after five minutes.
- Chromium and the browser preview use the pinned Card Conjurer checkout. Empty art windows on Harbor cards are intentional.

## Data and recovery

The CDK stack owns a versioned, private S3 bucket. The first request initializes `pilot.json` from the synthetic image seed. Subsequent deployments keep the same bucket and data.
An invocation restores the latest snapshot to disposable Lambda storage, then persists changes with an ETag precondition. A concurrent update can return HTTP 409. Reload and retry after checking the current draft. A long AI request can incur a charge even if a conflicting write prevents storing the answer.

Recent changes compares saved cards against the pilot's own Git checkpoint. Committing updates that checkpoint. The pilot has no GitHub remote. No hosted edits sync to the local collection.
Previous S3 versions expire after 30 days. For recovery, stop writes, inspect a prior version privately and restore it as a new version only after checking the current ETag. Restore only trusted snapshots, which include Git metadata.

This whole-snapshot store is for a small pilot. Before importing a full collection, split records and artwork into independent storage, move larger rendered images to private object storage with access checks, and test cross-device conflicts, backups and cold starts. The pilot's frame packs are a sparse checkout. Test representative real layouts before expansion.

## Caching and personal AWS costs

The public page checks the saved scope before serving a thumbnail, a preview, a PNG or a conditional response. It embeds available front thumbnails for up to 24 cards within a 1.5 MB image budget. Missing thumbnails load from the same access-checked render route. The cold path generates the PNG, browser preview and thumbnail together. Private S3 objects under `renders/` expire after 30 days. Their keys include the release, full saved card, side, art and symbols. Nothing in that prefix is exposed as a direct S3 link.

Lambda and CodeBuild have no running instances to pay for between requests and builds. S3 objects, logs and ECR layers persist. Use the existing base tag when possible. Each new app image adds storage even if builds are within the shared small-instance allowance. Before removing obsolete images check the Lambda image URI, the pinned base and any required rollback version. The budget notification filters `project=kindred-paths`, is in USD and covers actual monthly tagged costs. It cannot stop usage or account for costs without that tag. It is managed separately from the CDK stacks. Recheck the exchange rate and the shared AWS allowances when reviewing bills. Anthropic usage is billed separately.

## Build and deploy

Use Node 22 and npm at the repository root. Deployment requires the approved AWS account, a bootstrapped CDK environment in eu-west-1 and us-east-1, and the Route 53 hosted zone. The site incurs AWS costs while deployed. Review retained ECR images periodically and keep both the active image and its base.

```sh
npm ci
npm run build:packages
npm test -w @kindred-paths/infra
npm run synth
export AWS_PROFILE=simonkarman AWS_REGION=eu-west-1
export KP_AWS_ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
export KP_ZONE_ID=$(aws route53 list-hosted-zones-by-name --dns-name aws.karman.dev --query "HostedZones[?Name=='aws.karman.dev.' && Config.PrivateZone==\`false\`].Id | [0]" --output text | cut -d/ -f3)
```

For initial setup, deploy the certificate and builder from `infra/` with `../node_modules/.bin/cdk deploy CertificateStack BuildStack`.
Provision `/kindred-paths/pilot/anthropic` separately in Systems Manager Parameter Store as a standard SecureString using the default AWS-managed key. Never add keys to CDK context, the build environment, or source archives.

Run `bash scripts/build-cloud.sh base` when the pinned renderer, Playwright or system packages change. Wait for CodeBuild success. The immutable image tag is the build number.
For an app deployment, commit first. Only the selected tracked files from HEAD enter the app archive. Run one build at a time because the private staging key is shared.

```sh
export BASE_IMAGE="$KP_AWS_ACCOUNT.dkr.ecr.eu-west-1.amazonaws.com/kindred-paths-pilot:2"
bash scripts/build-cloud.sh app
# Look up the returned ID and use the build number only after SUCCEEDED.
aws codebuild batch-get-builds --ids "$BUILD_ID" --query 'builds[0].[buildNumber,buildStatus]'
npm run deploy -- "$APP_BUILD_NUMBER"
node scripts/warm-pilot.mjs
```

Roll back code only to an image compatible with the current configuration. Builds before 6 used the retired Secrets Manager configuration. A code rollback does not roll back data.
After deploying, check anonymous scope, a private deep link, both faces of Tide Reader, editor login, a reversible synthetic save, live preview, model discovery and logout. Never test a production AI request with private content without permission.
