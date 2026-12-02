# Contributing

Thanks for your interest in Infra Inventory System.

## Development setup

Requirements: Node.js 22+, Docker, and Docker Compose.

```bash
git clone https://github.com/<your-org>/infra-inventory.git
cd infra-inventory
npm install
npm run infra:up          # PostgreSQL + Redis for local development
npm run build:shared
npm run db:migrate
npm run db:seed
npm run bootstrap:admin   # ADMIN_EMAIL / ADMIN_PASSWORD required
npm run dev
```

The API runs on `http://localhost:4000` and the web UI on `http://localhost:5173`.

## Before opening a pull request

```bash
npm run typecheck
npm run lint
npm run build
```

Run the backend tests when your change touches the API, database or discovery
providers. See the README for the test database setup.

## Guidelines

- Keep changes focused and consistent with the surrounding code.
- Add Prisma migrations for schema changes; never edit applied migrations.
- Add or update tests for new behaviour.
- Do not commit `.env`, certificates, uploads, backups or generated build output.
- Do not include real customer hostnames, IP addresses, credentials or
  screenshots in issues and pull requests.
- Update the README or `docs/` when user-facing behaviour changes.

## Commit messages

Use short imperative subjects, for example:

```text
Add Kubernetes namespace filters
Fix refresh-token rotation for AD users
```

## Security issues

Do not open a public issue for a suspected vulnerability. Follow
[SECURITY.md](SECURITY.md).

## Code of conduct

Participation in this project is covered by
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
