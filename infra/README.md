# Hosted collection

[Open Kindred Paths](https://kindred-paths.aws.karman.dev/) to browse the public gallery.
[Sign in](https://kindred-paths.aws.karman.dev/auth/login) with the invited email address and set a personal password on first use.
The distribution redirects its generated hostname to the Route 53 name before sign-in. This keeps the PKCE cookie on the callback host.
Sign-in lasts up to 30 days. The gateway renews the hourly access token with a separate Secure, HttpOnly refresh cookie and checks editor membership again. Renewal never extends the original 30-day window. Sign-out clears both cookies and requests revocation from Cognito.
Sign out clears this origin's browser storage. Save important work first.

## Access and publishing

- In the editor, open **Details → Tags**, check **Show in public gallery** and save. This sets the boolean `public` tag to `true`. Uncheck and save to withdraw. Saved changes to published cards are immediately visible. Clones start private.
- Only active cards with `tags.public === true` are eligible. A set code, the string `"true"`, or a numeric value cannot grant access. The six initial Kimora cards were individually opted in. New KMR cards start private.
- Guests can search printed card data, view images and open card links. The server checks the saved tag for every page, card link and image request, including second faces and conditional requests. The browser never supplies the visibility rule. Withdrawing a card cannot recall downloaded copies.
- A fresh stack first serves synthetic Harbor data. Only that seed uses `KP_PUBLIC_QUERY` with `set:HRB`. The real library always uses the boolean tag.
- Cognito self-registration is disabled. Membership of the `editors` group grants full shared editing access, including saved cards, notes, drafts, chats, history and billable AI. Use a single editor account for the pilot.
- The browser editor accepts same-origin JSON writes only. CloudFront signs the private Lambda URL. Editor HTML, APIs and card images are uncached at the edge. The browser only receives the app's responses. The server reads the Anthropic key from an encrypted standard Parameter Store value on authenticated AI routes and refreshes it after five minutes.
- Chromium and the browser preview use the pinned Card Conjurer checkout. Empty art windows on Harbor cards are intentional.

## Connect Codex or Claude

1. [Sign in to Kindred Paths](https://kindred-paths.aws.karman.dev/auth/login) and open **MCP** in the top bar.
2. Name the key for one client, such as **Codex on Mac**. Start with **Read only**. Pick **Editor** only for a client you trust to save directly.
3. Choose **Create key**, copy it into a secure location and dismiss the one-time view. Create a different key for each client.
4. Use the **Codex**, **Claude** or **Claude Code** tab for setup. To disconnect a client, select **Revoke** and confirm. If you lose a key, revoke it and issue a new one.

The Streamable HTTP endpoint is `https://kindred-paths.aws.karman.dev/mcp`. It operates on the **hosted collection**, independent of local tools and files. Bearer keys grant access to **all saved cards**, including private sets, artwork references and tags. Editor keys can also read saved conversations and save card changes. Both roles can browse and inspect the set symbol catalog with `list_set_symbols` and `get_set_symbol`. Editors can use `update_set_symbol` or `remove_set_symbol` with the current target version. A change affects all cards in that set and rarity, including published cards. Read-only keys cannot access chats. Neither role can open unsaved drafts, run AI, manage keys or access Git. Keep them out of messages, screenshots, source files and shared client configurations.

### Codex

Set `KINDRED_PATHS_CODEX_KEY` in the environment that launches Codex. For a terminal-only test in zsh, use `read -rs 'KINDRED_PATHS_CODEX_KEY?Paste key and press Return: '` followed by `export KINDRED_PATHS_CODEX_KEY`. Run the following once. The client name is `kindred-paths`. Remove any obsolete local entry with the same name before adding it. The bearer-token environment setting takes the variable name, never the secret value.

```sh
codex mcp add kindred-paths --url https://kindred-paths.aws.karman.dev/mcp --bearer-token-env-var KINDRED_PATHS_CODEX_KEY
```

Restart Codex with the variable available and check the tools under `/mcp`. A terminal export only reaches processes started from that environment. [Codex MCP configuration](https://developers.openai.com/codex/mcp/)

### Claude

In **Settings → Connectors**, add a custom connector with the endpoint above. Choose **API key**, select **Authorization: Bearer** and paste the raw key. Claude supplies the prefix. [Claude connector instructions](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)

For Claude Code, set `KINDRED_PATHS_CLAUDE_KEY` securely in your shell first. Run this in the intended project. The expanded header is saved in local client configuration. Keep the scope local. [Claude Code MCP configuration](https://code.claude.com/docs/en/mcp)

```sh
claude mcp add --transport http kindred-paths https://kindred-paths.aws.karman.dev/mcp --header "Authorization: Bearer $KINDRED_PATHS_CLAUDE_KEY"
```

### Verify access

Try “Use kindred-paths to list the sets, find Reedbank Basket and show me its image.” Read-only clients get `list_sets`, `search_cards`, `get_card`, `get_card_image` and `validate_card`. Editor clients also get `list_chats`, `get_chat`, `create_card`, `update_card` and `delete_card`. The latter soft-deletes. Changes to public cards are immediately visible. Read a fresh card before updating or deleting and pass its version unchanged. If a save conflicts, review the new version before retrying.

Only `/mcp` goes through the HTTP API origin so it can receive the client's Authorization header. Every request checks the current key registry in private S3. Only a SHA-256 digest and key metadata persist. Key administration requires an editor session at `/api/mcp/keys`. Restoring a collection snapshot leaves revocations intact. The endpoint shares the existing Lambda, renderer and snapshot store. [HTTP API usage charges](https://aws.amazon.com/api-gateway/pricing/) apply alongside Lambda and S3 requests.

## Refer to a saved conversation

Open **Chats** and use the copy icon beside a saved conversation. You can also copy the ID from the conversation itself. Paste the complete `chat:<id>` reference into a new message. For example, “Read chat:<id> and summarize the changes we agreed on.” An editor MCP client can search saved titles, message text and card IDs with `list_chats`, then use `get_chat` with the copied reference. Use `nextOffset` as the next `offset` for older or longer threads. The transcript excludes unsent composer text and draft snapshots.

Kindred's card and collection chats accept up to three explicit references per message. Each contributes the last 12,000 characters to the AI request. References inside a transcript are never followed. Short questions and multi-card chats take their title from the first eight words, without a separate model request.

## Data and recovery

The private, versioned S3 bucket contains an immutable compressed collection in `library/bases/`, original artwork under `library/art/`, and precomputed thumbnails and previews under `library/views/`. Objects are addressed by SHA-256. The mutable `pilot.json` holds the library ID and subsequent changes. Lambda reads the catalog without extracting Git and lazily loads private assets. Writes use the prior ETag. If another save wins, review the current draft before retrying. An AI request may be billed even when a write conflicts.

The 31 December 2026 import from collection revision `57cf52a6` included 935 cards (42 soft-deleted), 528 referenced images, set metadata, mechanics, symbols and 13 card checkpoints. Only the three hosted conversations were carried over. The Harbor snapshot remains under `backups/`. Demo card threads can be read without opening a fictitious card. Local chats, unused art and unrelated files were excluded.

**Recent changes** shows up to 12 comparisons, including a field diff for each changed card. Committing updates the hosted Git history. Hosted edits do not sync back to the local repository or GitHub.

For recovery, stop writes and inspect the chosen S3 version privately. Check the current ETag before restoring as a new version. Restore only trusted snapshots including Git metadata. Preserve the referenced library and art. Prior S3 versions expire after 30 days.

The one-time import tool runs from the project root after renderer setup and package builds. Its `prepare`, `stage` and `activate` modes each take the same private staging directory. Preparation requires a clean source collection. Staging requires `KP_BUCKET`, renders the printable faces, and verifies uploads. Review the staged publication list before activation. Activation requires the original pilot, six opted-in cards and an unchanged source. It saves a private backup and conditionally switches the pointer. It refuses to overwrite an existing library. Routine deployments do not run this tool.

## Caching and personal AWS costs

The public page checks the saved scope before serving a thumbnail, a preview, a PNG or a conditional response. It embeds available front thumbnails for up to 24 cards within a 1.5 MB image budget. Missing thumbnails load from the same access-checked render route. The cold path generates the PNG, browser preview and thumbnail together. Private S3 objects under `renders/` expire after 30 days. Their keys include the release, full saved card, side, art and symbols. Nothing in that prefix is exposed as a direct S3 link.

Lambda and CodeBuild have no running instances to pay for between requests and builds. S3 objects, logs and ECR layers persist. Use the existing base tag when possible. Each new app image adds storage even if builds are within the shared small-instance allowance. Before removing obsolete images check the Lambda image URI, the pinned base and any required rollback version. The budget notification filters `project=kindred-paths`, is in USD and covers actual monthly tagged costs. It cannot stop usage or account for costs without that tag. It is managed separately from the CDK stacks. Recheck the exchange rate and the shared AWS allowances when reviewing bills. Anthropic usage is billed separately.

## Publishing from GitHub

Push to `main` to queue a release. The CI workflow checks the build, search in Chromium, access controls, SDK, CLI and renderer goldens before the deployment job receives AWS credentials. Branch pushes to `v2` and `v2-editor` and pull requests only run checks. Use **Actions → CI → Run workflow** on main to retry. Check the job summary for the deployed image number and commit.

GitHub assumes `kindred-paths-github-deploy` through the account's existing OIDC provider. The trust policy matches this repository's exact main branch subject. To check the prefix after a repository transfer or a GitHub OIDC migration, run `gh api repos/simonkarman/kindred-paths/actions/oidc/customization/sub`. Use the reported prefix followed by `:ref:refs/heads/main` in the role and its test. Keep production credentials and private collection files out of GitHub. Review changes to main carefully because the CDK bootstrap deploy role can change infrastructure.

Each release uses the current pinned base image, stages tracked app source and extra frames, waits for CodeBuild, deploys PilotStack through CDK, then checks the public gallery. The separate certificate, builder and GitHub access stacks are owner-managed. When upgrading the base, update its number in `scripts/publish-main.sh`. Avoid running a manual build during a release because the project shares a source key. CodeBuild usage and retained ECR layers can add costs.

## Build and deploy

Use Node 22 and npm at the repository root. Deployment requires the approved AWS account, a bootstrapped CDK environment in eu-west-1 and us-east-1, and the Route 53 hosted zone. The site incurs AWS costs while deployed. Review retained ECR images periodically and keep both the active image and its base.

```sh
npm ci
npm run setup:cardconjurer
npm run setup:chromium
npm run build:packages
npm test -w @kindred-paths/infra
npm run synth
export AWS_PROFILE=simonkarman AWS_REGION=eu-west-1
export KP_AWS_ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
export KP_ZONE_ID=$(aws route53 list-hosted-zones-by-name --dns-name aws.karman.dev --query "HostedZones[?Name=='aws.karman.dev.' && Config.PrivateZone==\`false\`].Id | [0]" --output text | cut -d/ -f3)
```

For initial setup, deploy the certificate and builder from `infra/` with `../node_modules/.bin/cdk deploy CertificateStack BuildStack`.
Once the builder exists, install the GitHub role from the repository root with the exported account settings. This assumes the account already has the GitHub OIDC provider.

```sh
bucket=$(aws cloudformation describe-stacks --stack-name kindred-paths-build --query "Stacks[0].Outputs[?OutputKey=='SourceBucket'].OutputValue" --output text)
(cd infra && ../node_modules/.bin/cdk deploy GithubStack --exclusively -c sourceBucket="$bucket")
```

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

Use a release with explicit public tag enforcement (build 10 or later) for rollback. Older releases may expose untagged KMR cards or fail to read the library. A code rollback does not roll back data.
After deploying, check the guest list, a private deep link, both faces of an opted-in card, editor login, history, chat references, model discovery and logout. Test save and withdrawal against an isolated copy.
