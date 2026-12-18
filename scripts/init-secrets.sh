#!/bin/sh
# Creates the secret files compose.yaml mounts. Safe to re-run: existing files are never overwritten.
# Back up secrets/master_key separately. Without it the stored provider tokens cannot be decrypted.
set -eu
cd "$(dirname "$0")/.."
mkdir -p secrets
umask 077

make() {
	name="$1"; shift
	if [ -e "secrets/$name" ]; then echo "keeping secrets/$name"; else
		"$@" >"secrets/$name"
		echo "created secrets/$name"
	fi
}

make db_password sh -c 'openssl rand -hex 24'
make master_key openssl rand -base64 32
make database_url sh -c 'printf "postgres://mastermind:%s@db:5432/mastermind" "$(cat secrets/db_password)"'
# Empty unless you set the OIDC bootstrap values in .env; the file must exist for compose.
make oidc_client_secret sh -c ':'
echo "Put your OIDC client secret in secrets/oidc_client_secret when you configure a provider."
