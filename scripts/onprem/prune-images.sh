#!/usr/bin/env bash
# Removes the images of older Kadratis versions from the Docker of an on-premise server. Keeps the
# version in service (the images of every container, and the version the checkout names), the
# version just before it, for a rollback, and any newer version (downloaded, not started yet).
# Without --yes, only lists what it would remove.
#
#   bash scripts/onprem/prune-images.sh [--yes]
#
# Run it in the installation directory (/opt/kanap). Only the published images are concerned
# (ghcr.io/kanap-hq/*:<version>); images you built yourself stay. Exit code 0 when every removal
# succeeded, 1 otherwise, 2 for a usage error.

set -euo pipefail

DOCKER="${DOCKER:-docker}"
APPLY=""
case "${1:-}" in
  --yes) APPLY=1 ;;
  "") ;;
  *) echo "usage: $0 [--yes]" >&2; exit 2 ;;
esac

VERSION='[0-9]+\.[0-9]+\.[0-9]+'
by_version() { sort -u -t. -k1,1n -k2,2n -k3,3n; }
version_of() { sed -nE "s#^ghcr\.io/kanap-hq/[a-z-]+:($VERSION)\$#\1#p"; }

images="$("$DOCKER" images --format '{{.Repository}}:{{.Tag}}' 'ghcr.io/kanap-hq/*' | grep -E ":$VERSION\$" || true)"
in_service="$({
  "$DOCKER" ps -a --format '{{.Image}}'
  "$DOCKER" compose -f infra/compose.onprem.yml config --images 2> /dev/null || true
} | version_of | by_version)"
if [[ -z "$in_service" ]]; then
  echo "No version in service found: run this script in the installation directory (/opt/kanap)." >&2
  exit 2
fi
# older <a> <b>: whether version a comes before version b.
older() {
  local -a x y
  IFS=. read -r -a x <<< "$1"
  IFS=. read -r -a y <<< "$2"
  (( x[0] < y[0] || (x[0] == y[0] && (x[1] < y[1] || (x[1] == y[1] && x[2] < y[2]))) ))
}

oldest_in_service="$(head -n 1 <<< "$in_service")"
# The oldest version kept: the one just before the version in service, when this server has it.
floor="$oldest_in_service"
while read -r version; do
  [[ -n "$version" ]] && older "$version" "$oldest_in_service" && floor="$version"
done <<< "$(version_of <<< "$images" | by_version)"
echo "Kept: version $floor and later."

remove=()
while read -r image; do
  [[ -n "$image" ]] || continue
  older "$(version_of <<< "$image")" "$floor" && remove+=("$image")
done <<< "$images"
if (( ${#remove[@]} == 0 )); then
  echo "Nothing to remove."
  exit 0
fi
printf 'To remove: %s\n' "${remove[@]}"
if [[ -z "$APPLY" ]]; then
  echo "Nothing removed: run again with --yes to remove them."
  exit 0
fi
status=0
for image in "${remove[@]}"; do
  "$DOCKER" image rm "$image" > /dev/null || status=1
done
echo "$([[ $status -eq 0 ]] && echo "Removed ${#remove[@]} images." || echo "Some images were not removed: see the messages above.")"
exit "$status"
