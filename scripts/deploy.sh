#!/usr/bin/env bash
# Deploy an already built immutable app tag to the Harbor pilot only.
set -euo pipefail
cd "$(dirname "$0")/../infra"
export AWS_REGION=eu-west-1
export AWS_PAGER=""
export KP_AWS_ACCOUNT="${KP_AWS_ACCOUNT:-$(aws sts get-caller-identity --query Account --output text)}"
: "${KP_ZONE_ID:?Set KP_ZONE_ID to the aws.karman.dev hosted zone ID}"
[[ ${1:-} =~ ^[0-9]+$ ]] || { echo "Usage: npm run deploy -- APP_BUILD_NUMBER"; exit 1; }
cert=$(aws cloudformation describe-stacks --region us-east-1 --stack-name kindred-paths-certificate \
  --query 'Stacks[0].Outputs[?OutputKey==`CertificateArn`].OutputValue' --output text)
[[ $cert == arn:aws:acm:us-east-1:* ]] || exit 1
aws ecr describe-images --repository-name kindred-paths-pilot --image-ids "imageTag=$1" --query 'imageDetails[0].imageDigest'
../node_modules/.bin/cdk deploy PilotStack -c "certificateArn=$cert" -c "imageTag=$1" "${@:2}"
