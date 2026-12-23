#!/usr/bin/env bash
# Collects new proposals and rebuilds the public site. Run it from cron.
set -u
cd "$(dirname "$0")"
Rscript collector/collect.R "$@"
collected=$?
Rscript build.R || exit 1
# The earlier term is closed, but the site needs its files
TERM_ID=2021-2025 Rscript build.R || exit 1
exit $collected
