#!/usr/bin/env bash
# Installs the tools of kube-recette.sh at pinned versions, each one checked against its SHA-256,
# for the CI (Linux amd64):
#   kube-recette-tools.sh <directory> kind|kubectl|helm...
# The versions are those the run was last proved with: change a version and its checksum together,
# from the checksum the project publishes next to the file.
set -euo pipefail

DIR=${1:?usage: kube-recette-tools.sh <directory> kind|kubectl|helm...}
shift

KIND_VERSION=v0.33.0
KIND_SHA256=aee6151561422756b764a4ae28e7f44cda5af5a9eead3cc9985112b1de8d8e0d
KUBECTL_VERSION=v1.37.3
KUBECTL_SHA256=9a1b55af2795b25dd288dbef62387db9b5530087ab918d28c6ad067f2e3cb07c
HELM_VERSION=v4.3.2
HELM_SHA256=d1c0278d46beab79582d7e50f5b3dc206944ba8e577cde618513fd07daa53983

# fetch <url> <sha256> <file>: downloads, then refuses a file whose checksum differs.
fetch() {
  curl -fsSL --retry 3 -o "$3" "$1"
  if ! echo "$2  $3" | sha256sum -c --quiet -; then
    rm -f "$3"
    echo "kube-recette-tools: $1 does not have the expected SHA-256 $2" >&2
    exit 1
  fi
}

mkdir -p "$DIR"
for tool in "$@"; do
  case "$tool" in
    kind)
      fetch "https://github.com/kubernetes-sigs/kind/releases/download/$KIND_VERSION/kind-linux-amd64" "$KIND_SHA256" "$DIR/kind"
      chmod +x "$DIR/kind" ;;
    kubectl)
      fetch "https://dl.k8s.io/release/$KUBECTL_VERSION/bin/linux/amd64/kubectl" "$KUBECTL_SHA256" "$DIR/kubectl"
      chmod +x "$DIR/kubectl" ;;
    helm)
      fetch "https://get.helm.sh/helm-$HELM_VERSION-linux-amd64.tar.gz" "$HELM_SHA256" "$DIR/helm.tar.gz"
      tar -xzf "$DIR/helm.tar.gz" -C "$DIR" --strip-components 1 linux-amd64/helm
      rm -f "$DIR/helm.tar.gz" ;;
    *)
      echo "kube-recette-tools: unknown tool $tool (kind, kubectl or helm)" >&2
      exit 2 ;;
  esac
  echo "$tool installed in $DIR"
done
