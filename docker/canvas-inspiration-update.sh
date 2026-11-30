#!/bin/sh
set -eu

if [ "$#" -ne 0 ]; then
    echo 'Usage: canvas-inspiration-update' >&2
    exit 2
fi
exec canvas-web-entrypoint update-inspirations
