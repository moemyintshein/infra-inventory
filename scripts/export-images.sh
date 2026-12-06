#!/usr/bin/env bash
# Exports the Infra Inventory System images to a single tarball for transfer to a server
# that cannot build (no npm/registry access, air-gapped, or flaky network).
#
#   ./scripts/export-images.sh                  # backend, worker, frontend
#   ./scripts/export-images.sh --build          # build first, then export
#   ./scripts/export-images.sh --with-base      # also postgres, redis, nginx
#   ./scripts/export-images.sh --output /mnt/usb
#
# The resulting archive (plus .sha256) can be loaded on the target with
# ./scripts/import-images.sh. Docker-written archives load with both Docker and
# Podman, so exporting on a Docker host and importing on a Podman host works.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

OUTPUT_DIR="${OUTPUT_DIR:-$ROOT_DIR/images}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
ENGINE="${CONTAINER_ENGINE:-}"
WITH_BASE=0
DO_BUILD=0

SERVICES=(backend worker frontend)
BASE_IMAGES=(postgres:17-alpine redis:7-alpine nginx:1.27-alpine)

usage() {
  sed -n '2,15p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
    --build) DO_BUILD=1 ;;
    --with-base) WITH_BASE=1 ;;
    --engine)
      ENGINE="${2:-}"
      [ -n "$ENGINE" ] || { echo "error: --engine requires a value (docker or podman)" >&2; exit 1; }
      shift
      ;;
    --output)
      OUTPUT_DIR="${2:-}"
      [ -n "$OUTPUT_DIR" ] || { echo "error: --output requires a directory" >&2; exit 1; }
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "error: unknown argument '$1' (try --help)" >&2
      exit 1
      ;;
  esac
  shift
done

if [ -z "$ENGINE" ]; then
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    ENGINE=docker
  elif command -v podman >/dev/null 2>&1 && podman info >/dev/null 2>&1; then
    ENGINE=podman
  else
    echo "error: neither a working 'docker' nor 'podman' was found." >&2
    echo "       Set CONTAINER_ENGINE=docker|podman explicitly." >&2
    exit 1
  fi
fi

if ! "$ENGINE" info >/dev/null 2>&1; then
  echo "error: '$ENGINE info' failed. Is the daemon running and do you have permission?" >&2
  echo "       On a rootless Podman host run this script as the same user that owns the images." >&2
  exit 1
fi

image_exists() {
  "$ENGINE" image inspect "$1" >/dev/null 2>&1
}

run_build() {
  if [ -n "${COMPOSE_CMD:-}" ]; then
    # shellcheck disable=SC2086
    $COMPOSE_CMD build
  elif command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    docker compose build
  elif command -v podman >/dev/null 2>&1 && podman compose version >/dev/null 2>&1; then
    podman compose build
  elif command -v podman-compose >/dev/null 2>&1; then
    podman-compose build
  else
    echo "error: no Compose command found; build the images manually and rerun without --build." >&2
    exit 1
  fi
}

PROJECT_NAME="${COMPOSE_PROJECT_NAME:-$(basename "$ROOT_DIR" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-')}"

# Image naming differs between Compose implementations (docker: project-service,
# podman-compose: project_service). Try the stable names first, then fallbacks.
resolve_image() {
  local service="$1" candidate override
  override="IMAGE_$(echo "$service" | tr '[:lower:]' '[:upper:]')"
  if [ -n "${!override:-}" ]; then
    if image_exists "${!override}"; then
      printf '%s' "${!override}"
      return 0
    fi
    return 1
  fi
  for candidate in \
    "infravault-${service}:latest" \
    "infravault_${service}:latest" \
    "${PROJECT_NAME}-${service}:latest" \
    "${PROJECT_NAME}_${service}:latest"; do
    if image_exists "$candidate"; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  return 1
}

if [ "$DO_BUILD" = "1" ]; then
  echo "==> Building images with Compose"
  run_build
fi

IMAGES=()
MISSING=()
for service in "${SERVICES[@]}"; do
  if image=$(resolve_image "$service"); then
    IMAGES+=("$image")
  else
    MISSING+=("$service")
  fi
done

if [ ${#MISSING[@]} -gt 0 ]; then
  echo "error: missing image(s) for: ${MISSING[*]}" >&2
  echo
  echo "Build them first on a machine with registry access:" >&2
  echo "  ./scripts/export-images.sh --build" >&2
  echo
  echo "Or point at non-standard tags explicitly, for example:" >&2
  echo "  IMAGE_BACKEND=myrepo/infravault-backend:1.0 ./scripts/export-images.sh" >&2
  exit 1
fi

if [ "$WITH_BASE" = "1" ]; then
  echo "==> Ensuring base images are present"
  for image in "${BASE_IMAGES[@]}"; do
    if ! image_exists "$image"; then
      echo "    pulling $image"
      "$ENGINE" pull "$image" >/dev/null
    fi
    IMAGES+=("$image")
  done
fi

mkdir -p "$OUTPUT_DIR"
ARCHIVE="$OUTPUT_DIR/infravault-images-$STAMP.tar"

echo "==> Exporting ${#IMAGES[@]} image(s) with $ENGINE"
for image in "${IMAGES[@]}"; do
  echo "    - $image"
done

"$ENGINE" save -o "$ARCHIVE" "${IMAGES[@]}"
chmod 644 "$ARCHIVE"

(
  cd "$OUTPUT_DIR"
  sha256sum "$(basename "$ARCHIVE")" >"$(basename "$ARCHIVE").sha256"
  chmod 644 "$(basename "$ARCHIVE").sha256"
)

SIZE="$(du -h "$ARCHIVE" | cut -f1)"
echo
echo "Archive:  $ARCHIVE ($SIZE)"
echo "Checksum: $ARCHIVE.sha256"
echo
echo "Transfer both files to the target server, then run there:"
echo "  ./scripts/import-images.sh $(basename "$ARCHIVE")"
echo
echo "On the target, start the stack without rebuilding:"
echo "  sudo podman-compose up -d --no-build      # or: sudo docker compose up -d --no-build"
