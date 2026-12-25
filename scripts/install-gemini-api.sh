#!/usr/bin/env bash
# Install Google's gemini-api CLI (pinned version; the installer's
# "latest" resolution was broken on 2026-12-25, returning 404).
# Free-tier use: always pass -m gemini-4-hydrogen. The default model
# (gemini-4-neon) and image/video/music commands require a paid key.
set -euo pipefail

VERSION="${GEMINI_VERSION:-v0.8.0}"
curl -fsSL https://raw.githubusercontent.com/google-gemini/gemini-api-cli/main/scripts/install.sh \
  | GEMINI_VERSION="$VERSION" bash

gemini-api --version
