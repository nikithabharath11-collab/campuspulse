#!/usr/bin/env bash
# Idempotent Sample data refresh against the live CampusPulse API.
# Safe to re-run. Does not replace the DynamoDB table or rewrite real user rows.
# Usage: bash infra/seed-samples.sh
set -euo pipefail

REGION="ap-south-1"
STACK="campuspulse"
API_URL="${CAMPUSPULSE_URL:-}"

if [[ -z "${API_URL}" ]]; then
  if ! command -v aws >/dev/null 2>&1; then
    echo "Set CAMPUSPULSE_URL or install the AWS CLI so the stack output can be read."
    exit 1
  fi
  API_URL="$(aws cloudformation describe-stacks \
    --stack-name "${STACK}" \
    --region "${REGION}" \
    --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" \
    --output text)"
fi

API_URL="${API_URL%/}"
if [[ -z "${API_URL}" || "${API_URL}" == "None" ]]; then
  echo "Could not resolve the live API URL."
  exit 1
fi

echo "Refreshing labelled sample data at ${API_URL}"
curl -fsS "${API_URL}/api/health" >/tmp/campuspulse-seed-health.json
curl -fsS "${API_URL}/api/events" >/tmp/campuspulse-seed-events.json
curl -fsS "${API_URL}/api/wifi/escalations" >/tmp/campuspulse-seed-tickets.json
curl -fsS "${API_URL}/api/pulse" >/tmp/campuspulse-seed-pulse.json

node -e '
  const fs = require("fs");
  const events = JSON.parse(fs.readFileSync("/tmp/campuspulse-seed-events.json", "utf8")).events || [];
  const tickets = JSON.parse(fs.readFileSync("/tmp/campuspulse-seed-tickets.json", "utf8")).escalations || [];
  const sampleEvents = events.filter((row) => row.sample).length;
  const sampleTickets = tickets.filter((row) => row.sample).length;
  console.log(`Sample events visible: ${sampleEvents}`);
  console.log(`Sample tickets visible: ${sampleTickets}`);
  if (sampleEvents < 4 || sampleTickets < 3) {
    console.error("Sample refresh did not leave the expected labelled rows.");
    process.exit(1);
  }
'
