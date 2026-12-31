#!/usr/bin/env bash
# GitHub serializes releases because the existing CodeBuild project reads one source key.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${KP_AWS_ACCOUNT:?Missing target account}"
: "${KP_ZONE_ID:?Missing zone ID}"
[[ "$(aws sts get-caller-identity --query Account --output text)" == "$KP_AWS_ACCOUNT" ]]
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" && "$GITHUB_REF" == refs/heads/main ]]
export BASE_IMAGE="$KP_AWS_ACCOUNT.dkr.ecr.eu-west-1.amazonaws.com/kindred-paths-pilot:2"

build=$(bash scripts/build-cloud.sh app)
[[ "$build" == kindred-paths-pilot-build:* ]]
echo "Building $GITHUB_SHA in $build"
while true; do
  result=$(aws codebuild batch-get-builds --ids "$build" --query 'builds[0].[buildStatus,buildNumber,currentPhase]' --output text)
  read -r status number phase <<< "$result"
  echo "Build $number $phase ($status)"
  case "$status" in
    SUCCEEDED) break ;;
    IN_PROGRESS) sleep 12 ;;
    *) exit 1 ;;
  esac
done
[[ "$number" =~ ^[0-9]+$ ]]
npm run deploy -- "$number" --require-approval never --progress events
node scripts/warm-pilot.mjs
echo "Published \`$GITHUB_SHA\` as image \`$number\` to [Kindred Paths](https://kindred-paths.aws.karman.dev/)." >> "$GITHUB_STEP_SUMMARY"
