#!/bin/sh
# Seeds a fresh local Gitea with the data the live tests expect (org "acme", repo "platform" with a PR,
# issues, a label and commit statuses, plus a private repo). Usage:
#   GITEA_URL=http://127.0.0.1:3300 GITEA_ADMIN=admin GITEA_PASSWORD=... ./scripts/seed-test-gitea.sh
# Prints the access token to use as TEST_GITEA_TOKEN.
set -eu
G="${GITEA_URL:?set GITEA_URL}/api/v1"
A="${GITEA_ADMIN:-admin}:${GITEA_PASSWORD:?set GITEA_PASSWORD}"
post() { curl -fsS -u "$A" -H 'Content-Type: application/json' -X POST "$G$1" -d "$2" -o "${3:-/dev/null}"; }
TOKEN=$(curl -fsS -u "$A" -H 'Content-Type: application/json' -X POST "$G/users/${GITEA_ADMIN:-admin}/tokens" -d "{\"name\":\"mm-test-$$\",\"scopes\":[\"all\"]}" | sed -n 's/.*"sha1":"\([^"]*\)".*/\1/p')
post /orgs '{"username":"acme","visibility":"public"}'
post /orgs/acme/repos '{"name":"platform","auto_init":true,"default_branch":"main","private":false}'
post /orgs/acme/repos '{"name":"secret-infra","auto_init":true,"default_branch":"main","private":true}'
post /repos/acme/platform/labels '{"name":"security","color":"#ee0701"}'
post /repos/acme/platform/labels '{"name":"bug","color":"#d73a4a"}'
post /repos/acme/platform/milestones '{"title":"v1.0"}'
post /repos/acme/platform/contents/feature.txt '{"content":"aGVsbG8K","branch":"main","new_branch":"feature-a","message":"add feature"}'
post /repos/acme/platform/pulls '{"title":"Add feature A","head":"feature-a","base":"main","body":"closes #1","labels":[1],"milestone":1}' /tmp/seed-pr.json
for i in 1 2 3; do post /repos/acme/platform/issues "{\"title\":\"Issue number $i\",\"body\":\"body $i\",\"labels\":[2]}"; done
SHA=$(sed -n 's/.*"head":{[^}]*"sha":"\([0-9a-f]*\)".*/\1/p' /tmp/seed-pr.json | head -1)
post "/repos/acme/platform/statuses/$SHA" '{"state":"success","context":"ci/build","description":"ok"}'
post "/repos/acme/platform/statuses/$SHA" '{"state":"failure","context":"ci/test","description":"nope"}'
post /repos/acme/platform/pulls/1/reviews '{"event":"COMMENT","body":"looks ok"}'
echo "TEST_GITEA_URL=${GITEA_URL}"
echo "TEST_GITEA_TOKEN=${TOKEN}"
