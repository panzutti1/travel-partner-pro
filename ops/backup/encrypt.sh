#!/usr/bin/env bash
# Valley X — encrypt a verified backup folder (AES-256, passphrase asked by gpg, never stored).
#   ops/backup/encrypt.sh <backup_dir>      -> <backup_dir>.tar.gpg + .sha256 beside it
# Keep the passphrase in the password manager. Copy the .tar.gpg to two places outside Supabase.
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=../lib/common.sh
. "$here/../lib/common.sh"
BK=$(cd "${1:?usage: encrypt.sh <backup_dir>}" && pwd)
command -v gpg >/dev/null || die "missing tool: gpg"
require_outside_git "$BK"          # the folder and the .tar.gpg written beside it stay outside any repository
"$here/verify.sh" "$BK" > /dev/null || die "verify.sh fails on $BK — encrypt only a verified folder"
umask 077
parent=$(dirname "$BK"); name=$(basename "$BK")
tar -C "$parent" -cf - "$name" | gpg --symmetric --cipher-algo AES256 -o "$parent/$name.tar.gpg"
( cd "$parent" && sha256sum "$name.tar.gpg" > "$name.tar.gpg.sha256" )
gpg --list-packets "$parent/$name.tar.gpg" > /dev/null 2>&1 || true
printf 'encrypted: %s\nchecksum:  %s\n' "$parent/$name.tar.gpg" "$parent/$name.tar.gpg.sha256"
printf 'After copying, check each copy with: sha256sum -c %s.tar.gpg.sha256\n' "$name"
