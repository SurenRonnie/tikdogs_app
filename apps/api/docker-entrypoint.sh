#!/bin/sh
# Mounted disks (Render disk, Docker volume) are often owned by root. Fix ownership of the storage
# folder once as root, then run the app as the unprivileged "node" user.
set -e
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${STORAGE_DIR:-/data/storage}"
  chown -R node:node "${STORAGE_DIR:-/data/storage}"
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
