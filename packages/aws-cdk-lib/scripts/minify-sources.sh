#!/bin/bash

###
# Uses esbuild to minify the built aws-cdk-lib Javascript files to reduce module size
# and speed up loading times.
#
# In local testing, this changed the average time for loading `aws-cdk-lib` from
# 1112ms to 832ms (25% reduction).
#
# There are potentially even more savings available if we were to bundle each submodule
# into a single file; however, experiments with this (so far) have not worked due to circular
# dependencies in imports that lead to errors like "... is not a constructor". There are also
# potentially concerns with relative file usage (e.g., `__dirname`) in source. For now, this helps a bit.
#
# `--line-limit` keeps lines short: when an error is thrown from library code and not caught,
# Node prints the offending source line. Without a limit, that line is an entire minified file.
###

scriptdir=$(cd $(dirname $0) && pwd)
cd ${scriptdir}/..

find . -name '*.js' ! -name '.eslintrc.js' ! -name 'jest.config.js' ! -path '*node_modules*' ! -path '**/test/**' | xargs npx esbuild \
  --platform=node \
  --format=cjs \
  --minify-whitespace \
  --minify-syntax \
  --line-limit=200 \
  --tsconfig=tsconfig.json \
  --allow-overwrite \
  --outdir=.
