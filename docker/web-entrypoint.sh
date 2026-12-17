#!/bin/sh
# Writes the runtime config the web app reads at start-up, so one image works in every environment.
set -eu

locale="${DEFAULT_LOCALE:-en}"
case "$locale" in
  en|ja) ;;
  *) echo "DEFAULT_LOCALE must be en or ja (got '$locale'); using en" >&2; locale=en ;;
esac

printf '{ "defaultLocale": "%s" }\n' "$locale" > /tmp/config.json
