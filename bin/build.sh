#!/usr/bin/env bash

if command -v jq >/dev/null 2>&1; then
  ACTUAL_CLI_VERSION=$(jq -er '.packages["node_modules/@actual-app/api"].version' package-lock.json)
elif command -v node >/dev/null 2>&1; then
  ACTUAL_CLI_VERSION=$(node -p "require('./package-lock.json').packages['node_modules/@actual-app/api'].version")
else
  echo "Either 'jq' or 'node' is required!"
  exit 1
fi

output_flag=(--load)
push_label="push=false"

if [[ "${!#}" == "--push" ]]; then
  output_flag=(--push)
  push_label="push=true"
fi

echo "Using ACTUAL_CLI_VERSION=${ACTUAL_CLI_VERSION}... ($push_label)"
export ACTUAL_CLI_VERSION

docker buildx bake -f compose.yaml --allow=network.host "${output_flag[@]}"
