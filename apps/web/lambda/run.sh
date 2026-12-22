#!/bin/sh
# Lambda handler: starts the Astro server, which Lambda Web Adapter forwards requests to.
exec node server/entry.mjs
