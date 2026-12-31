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
- The browser editor accepts same-origin JSON writes only. CloudFront signs the private Lambda URL. Editor HTML, APIs and card images are uncached at the edge. The browser only receives the app's responses. The server reads the Anthropic key from an encrypted standard Parameter Store value on authenticated AI routes and refreshes it after five minutes.
- Chromium and the browser preview use the pinned Card Conjurer checkout. Empty art windows on Harbor cards are intentional.

## Connect Codex or Claude

1. [Sign in to the pilot](https://kindred-paths.aws.karman.dev/auth/login) and open **MCP** in the top bar.
2. Name the key for one client, such as **Codex on Mac**. Start with **Read only**. Pick **Editor** only for a client you trust to save directly.
3. Choose **Create key**, copy it into a secure location and dismiss the one-time view. Create a different key for each client.
4. Use the **Codex**, **Claude** or **Claude Code** tab for setup. To disconnect a client, select **Revoke** and confirm. If you lose a key, revoke it and issue a new one.

The Streamable HTTP endpoint is `https://kindred-paths.aws.karman.dev/mcp`. It operates on the **hosted Harbor collection**, independent of local tools and files. Bearer keys grant access to **all saved cards**, including private sets, artwork references and tags. They give no access to chats, drafts, design files, Git, AI or key management. Keep them out of messages, screenshots, source files and shared client configurations.

### Codex

Set `KINDRED_PATHS_CODEX_KEY` in the environment that launches Codex. For a terminal-only test in zsh, use `read -rs 'KINDRED_PATHS_CODEX_KEY?Paste key and press Return: '` followed by `export KINDRED_PATHS_CODEX_KEY`. Run the following once. The pilot has its own server name so it can coexist with a local Kindred Paths server.

```sh
codex mcp add kindred-paths-pilot --url https://kindred-paths.aws.karman.dev/mcp --bearer-token-env-var KINDRED_PATHS_CODEX_KEY
```

Restart Codex with the variable available and check the tools under `/mcp`. A terminal export only reaches processes started from that environment. [Codex MCP configuration](https://developers.openai.com/codex/mcp/)

### Claude

In **Settings → Connectors**, add a custom connector with the endpoint above. Choose **API key**, select **Authorization: Bearer** and paste the raw key. Claude supplies the prefix. [Claude connector instructions](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

For Claude Code, set `KINDRED_PATHS_CLAUDE_KEY` securely in your shell first. Run this in the intended project. The expanded header is saved in local client configuration. Keep the scope local. [Claude Code MCP configuration](https://code.claude.com/docs/en/mcp)

```sh
claude mcp add --transport http kindred-paths-pilot https://kindred-paths.aws.karman.dev/mcp --header "Authorization: Bearer $KINDRED_PATHS_CLAUDE_KEY"
```

### Verify access

Try “Use kindred-paths-pilot to list the sets, find Beacon Keeper and show me its image.” Read-only clients get `list_sets`, `search_cards`, `get_card`, `get_card_image` and `validate_card`. Editor clients also get `create_card`, `update_card` and `delete_card`. The latter soft-deletes. Changes to public cards are immediately visible. Read a fresh card before updating or deleting and pass its version unchanged. If a save conflicts, review the new version before retrying.

Only `/mcp` goes through the HTTP API origin so it can receive the client's Authorization header. Every request checks the current key registry in private S3. Only a SHA-256 digest and key metadata persist. Key administration requires an editor session at `/api/mcp/keys`. Restoring a collection snapshot leaves revocations intact. The endpoint shares the existing Lambda, renderer and snapshot store. [HTTP API usage charges](https://aws.amazon.com/api-gateway/pricing/) apply alongside Lambda and S3 requests.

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
