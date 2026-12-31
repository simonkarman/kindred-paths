#!/usr/bin/env bash
# Build the Chromium layer separately so app-only deploys reuse the same pinned runtime.
set -euo pipefail
cd "$(dirname "$0")/.."
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
case "${1:-}" in
  base)
    mkdir -p "$stage/infra" "$stage/packages/renderer/src/cardconjurer"
    cp infra/base.Dockerfile "$stage/infra/Dockerfile"
    cp package.json "$stage/"
    cp packages/renderer/src/cardconjurer/pin.ts "$stage/packages/renderer/src/cardconjurer/"
    ;;
  app)
    : "${BASE_IMAGE:?Set BASE_IMAGE to the immutable pilot base image URI}"
    git archive HEAD -- eslint.config.mjs package.json package-lock.json apps/web packages scripts/demo infra/package.json infra/runtime infra/Dockerfile | tar -xf - -C "$stage"
    # The original pilot base omits the textless basic land pack.
    pin=$(sed -n "s/.*sha: '\([^']*\)'.*/\1/p" "$stage/packages/renderer/src/cardconjurer/pin.ts")
    mkdir -p "$stage/infra/extra-frames"
    git -C packages/renderer/external/cardconjurer archive "$pin" -- img/frames/textless/2022 | tar -xf - -C "$stage/infra/extra-frames"
    sed -i.bak "s|^FROM pilot-base$|FROM $BASE_IMAGE|" "$stage/infra/Dockerfile"
    ;;
  *) echo 'Usage: bash scripts/build-cloud.sh base|app' >&2; exit 1 ;;
esac
out() { aws cloudformation describe-stacks --stack-name kindred-paths-build --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
bucket=$(out SourceBucket)
(cd "$stage" && zip -q -r upload.zip . -x upload.zip)
key="source.zip"
aws s3 cp "$stage/upload.zip" "s3://$bucket/$key" --only-show-errors
aws codebuild start-build --project-name "$(out BuildProject)" --query 'build.id' --output text
