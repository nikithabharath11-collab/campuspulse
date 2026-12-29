#!/usr/bin/env bash
# Non-interactive CampusPulse deploy. Updates the existing campuspulse stack in ap-south-1.
# Usage: ALERT_EMAIL=you@example.com bash infra/deploy.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
REGION="ap-south-1"
STACK="campuspulse"
ENVIRONMENT="prod"
ALERT_EMAIL="${ALERT_EMAIL:-}"

if [[ -z "${ALERT_EMAIL}" ]]; then
  echo "Set ALERT_EMAIL to the address that should receive budget and alarm mail."
  exit 1
fi

export AWS_REGION="${REGION}"
export AWS_DEFAULT_REGION="${REGION}"
export SAM_CLI_TELEMETRY=0
export AWS_PAGER=""

if ! command -v sam >/dev/null 2>&1; then
  echo "AWS SAM CLI is required."
  exit 1
fi

if ! command -v aws >/dev/null 2>&1; then
  echo "AWS CLI is required."
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required."
  exit 1
fi

echo "CampusPulse deploy"
echo "  Region: ${REGION}"
echo "  Stack:  ${STACK}"
echo "  Free Tier: Cognito, API Gateway HTTP API, Lambda, DynamoDB on-demand + TTL, Comprehend, SNS, CloudWatch, Budgets, S3"
echo "  Alert email: ${ALERT_EMAIL}"

echo "Building SAM application (no Docker)..."
sam build \
  --template-file "${ROOT}/infra/template.yaml" \
  --build-dir "${ROOT}/.aws-sam/build"

echo "Deploying stack ${STACK}..."
sam deploy \
  --template-file "${ROOT}/.aws-sam/build/template.yaml" \
  --stack-name "${STACK}" \
  --region "${REGION}" \
  --capabilities CAPABILITY_IAM \
  --resolve-s3 \
  --no-confirm-changeset \
  --no-fail-on-empty-changeset \
  --no-progressbar \
  --parameter-overrides "EnvironmentName=${ENVIRONMENT}" "AlertEmail=${ALERT_EMAIL}"

stack_output() {
  aws cloudformation describe-stacks \
    --stack-name "${STACK}" \
    --region "${REGION}" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" \
    --output text
}

BUCKET="$(stack_output FrontendBucketName)"
API_URL="$(stack_output ApiUrl)"
POOL="$(stack_output UserPoolId)"
API_URL="${API_URL%/}"

if [[ -z "${BUCKET}" || "${BUCKET}" == "None" || -z "${API_URL}" || "${API_URL}" == "None" || -z "${POOL}" || "${POOL}" == "None" ]]; then
  echo "Deploy finished but stack outputs are missing. Check the campuspulse CloudFormation stack in ${REGION}."
  exit 1
fi

echo "Uploading frontend to s3://${BUCKET}..."
aws s3 sync "${ROOT}/frontend" "s3://${BUCKET}" \
  --delete \
  --region "${REGION}" \
  --cache-control "public, max-age=60"

ensure_user() {
  local email="$1"
  local password="$2"
  local name="$3"
  local hostel="$4"
  local year="$5"
  local admin="$6"

  if aws cognito-idp admin-get-user --user-pool-id "${POOL}" --username "${email}" --region "${REGION}" >/dev/null 2>&1; then
    echo "Demo user ${email} already exists."
  else
    echo "Creating demo user ${email}..."
    aws cognito-idp admin-create-user \
      --user-pool-id "${POOL}" \
      --username "${email}" \
      --user-attributes \
        Name=email,Value="${email}" \
        Name=email_verified,Value=true \
        Name=name,Value="${name}" \
        Name=custom:hostel,Value="${hostel}" \
        Name=custom:year,Value="${year}" \
      --message-action SUPPRESS \
      --region "${REGION}" >/dev/null
  fi

  aws cognito-idp admin-set-user-password \
    --user-pool-id "${POOL}" \
    --username "${email}" \
    --password "${password}" \
    --permanent \
    --region "${REGION}" >/dev/null

  if [[ "${admin}" == "yes" ]]; then
    aws cognito-idp admin-add-user-to-group \
      --user-pool-id "${POOL}" \
      --username "${email}" \
      --group-name admins \
      --region "${REGION}" >/dev/null
  fi
}

echo "Ensuring confirmed demo users..."
ensure_user "demo.student@campuspulse.app" "CampusPulse#Demo1" "Demo Student" "MH-A Albert Einstein" "3" "no"
ensure_user "demo.admin@campuspulse.app" "CampusPulse#Admin1" "Demo Staff" "MH-C Rabindranath Tagore" "4" "yes"

echo "Seeding DynamoDB sample data and refreshing campus names..."
for i in 1 2 3 4 5; do
  if curl -fsS "${API_URL}/api/health" >/tmp/campuspulse-health.json \
    && curl -fsS "${API_URL}/api/pulse" >/tmp/campuspulse-pulse.json; then
    break
  fi
  echo "Waiting for the API to become reachable (${i}/5)..."
  sleep 4
done

echo "Refreshing labelled sample events, tickets, and analytics readings..."
CAMPUSPULSE_URL="${API_URL}" bash "${ROOT}/infra/seed-samples.sh"

echo
echo "CampusPulse is live."
echo "CAMPUSPULSE_URL=${API_URL}"
echo "Demo student: demo.student@campuspulse.app / CampusPulse#Demo1"
echo "Demo staff:   demo.admin@campuspulse.app / CampusPulse#Admin1"
echo
echo "Open that URL. New accounts confirm with the Cognito email code."
echo "Confirm the SNS subscription email sent to ${ALERT_EMAIL} so alarm mail can arrive."
echo "Students who turn on email alerts must also confirm their own SNS subscription email."
echo "AWS Budgets sends a separate notice to ${ALERT_EMAIL} if the monthly budget crosses 80%."
echo "CloudWatch dashboard: campuspulse in ${REGION}."
