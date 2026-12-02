#!/usr/bin/env bash
# Generates a local certificate authority and a server certificate for Infra Inventory System.
#
#   ./scripts/generate-self-signed-cert.sh
#   CERT_HOSTS="infravault.lan,10.0.0.5" ./scripts/generate-self-signed-cert.sh
#
# Output (in ./certs, gitignored):
#   ca.crt        - import this into your browser/OS trust store (optional)
#   ca.key        - keep private, never commit
#   server.crt    - leaf certificate
#   privkey.pem   - leaf private key (nginx reads this)
#   fullchain.pem - leaf + CA chain (nginx serves this)
#
# Replace fullchain.pem and privkey.pem with your real certificate later; no
# configuration change is required.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CERT_DIR="${CERT_DIR:-$ROOT_DIR/certs}"
DAYS="${CERT_DAYS:-825}"
CA_DAYS="${CA_DAYS:-3650}"
HOSTS="${CERT_HOSTS:-localhost}"

command -v openssl >/dev/null 2>&1 || {
  echo "error: openssl is required" >&2
  exit 1
}

mkdir -p "$CERT_DIR"
cd "$CERT_DIR"

if [ -f fullchain.pem ] && [ -f privkey.pem ] && [ "${FORCE:-0}" != "1" ]; then
  echo "Certificates already exist in $CERT_DIR (set FORCE=1 to regenerate):"
  echo "  $CERT_DIR/fullchain.pem"
  echo "  $CERT_DIR/privkey.pem"
  exit 0
fi

# Build the subjectAltName list: always include localhost and 127.0.0.1.
SAN_ENTRIES=()
add_host() {
  local host="$1"
  [ -z "$host" ] && return 0
  if [[ "$host" =~ ^[0-9.]+$ ]]; then
    SAN_ENTRIES+=("IP:$host")
  elif [[ "$host" == *:* ]]; then
    SAN_ENTRIES+=("IP:$host")
  else
    SAN_ENTRIES+=("DNS:$host")
  fi
}

add_host "localhost"
add_host "127.0.0.1"
IFS=',' read -r -a EXTRA_HOSTS <<< "$HOSTS"
for host in "${EXTRA_HOSTS[@]}"; do
  add_host "$(echo "$host" | xargs)"
done

# De-duplicate while preserving order.
mapfile -t SAN_ENTRIES < <(printf '%s\n' "${SAN_ENTRIES[@]}" | awk '!seen[$0]++')
SAN="$(IFS=','; echo "${SAN_ENTRIES[*]}")"

echo "==> Generating local CA"
openssl req -x509 -newkey rsa:4096 -sha256 -days "$CA_DAYS" -nodes \
  -keyout ca.key -out ca.crt \
  -subj "/CN=Infra Inventory System Local CA/O=Infra Inventory System" \
  -addext "basicConstraints=critical,CA:TRUE" \
  -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1

cat > server.cnf <<EOF
[req]
distinguished_name = dn
req_extensions = extensions
prompt = no

[dn]
CN = ${SAN_ENTRIES[0]#*:}
O = Infra Inventory System

[extensions]
basicConstraints = CA:FALSE
keyUsage = critical,digitalSignature,keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = ${SAN}
EOF

echo "==> Generating server certificate for: ${SAN}"
openssl req -new -newkey rsa:2048 -sha256 -nodes \
  -keyout privkey.pem -out server.csr -config server.cnf >/dev/null 2>&1

openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out server.crt -days "$DAYS" -sha256 \
  -extfile server.cnf -extensions extensions >/dev/null 2>&1

cat server.crt ca.crt > fullchain.pem
chmod 600 ca.key privkey.pem
chmod 644 ca.crt server.crt fullchain.pem

rm -f server.csr server.cnf ca.srl

echo
echo "Certificates written to $CERT_DIR:"
echo "  fullchain.pem  (served by nginx)"
echo "  privkey.pem    (nginx key)"
echo "  ca.crt         (import into your trust store to avoid browser warnings)"
echo
echo "Certificate details:"
openssl x509 -in server.crt -noout -subject -issuer -dates -ext subjectAltName | sed 's/^/  /'
echo
echo "Next steps:"
echo "  1. Set APP_URL/CORS_ORIGINS to https://<host> and COOKIE_SECURE=true in .env"
echo "  2. docker compose up -d --force-recreate nginx"
echo "  3. Trust $CERT_DIR/ca.crt in your browser or operating system (optional)"
