#!/usr/bin/env bash
# Generates strong values for a new Infra Inventory System deployment.
set -euo pipefail

echo "POSTGRES_PASSWORD=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)"
echo "REDIS_PASSWORD=$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-28)"
echo "JWT_ACCESS_SECRET=$(openssl rand -hex 48)"
echo "ENCRYPTION_KEY=$(openssl rand -base64 32)"
echo "ADMIN_PASSWORD=$(openssl rand -base64 18 | tr -d '/+=' | cut -c1-16)!Aa1"
