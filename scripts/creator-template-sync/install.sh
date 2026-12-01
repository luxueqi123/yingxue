#!/bin/sh
set -eu

bundle=$(realpath "${1:?usage: install.sh /path/to/bundle.zip}")
root=/opt/yingxue-creator-template-sync
release="$root/releases/$(sha256sum "$bundle" | cut -d' ' -f1)"
install -d -m 755 "$root/releases"
staging=$(mktemp -d "$root/releases/.install-XXXXXX")
trap 'rm -rf -- "$staging"' EXIT
if [ ! -d "$release" ]; then
    python3 -m zipfile -e "$bundle" "$staging"
    PYTHONPATH="$staging:$staging/dependencies" python3 -B -c 'import requests, botocore, source_catalog, media_store, publish_catalog, sync_catalog; from cryptography.hazmat.primitives.ciphers.aead import AESGCM; from botocore.session import get_session; assert get_session().get_service_model("s3").service_name == "s3"'
    chmod 0755 "$staging"
    mv -T "$staging" "$release"
fi
ln -s "$release" "$root/.current-$$"
mv -Tf "$root/.current-$$" "$root/current"
install -m 0644 "$release/systemd/yingxue-creator-template-sync.service" /etc/systemd/system/
install -m 0644 "$release/systemd/yingxue-creator-template-sync.timer" /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now yingxue-creator-template-sync.timer
