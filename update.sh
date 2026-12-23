#!/usr/bin/env bash
# Collects new proposals and rebuilds the public site. Run it from cron.
set -u
cd "$(dirname "$0")"
Rscript collector/collect.R "$@"
collected=$?
Rscript build.R || exit 1
exit $collected
