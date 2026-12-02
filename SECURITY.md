# Security policy

## Supported versions

Security fixes are applied to the latest release on the default branch.

| Version | Supported |
| --- | --- |
| 1.x | Yes |
| < 1.0 | No |

## Reporting a vulnerability

Please do **not** open a public GitHub issue for a suspected vulnerability.

Report it privately to the maintainers using GitHub's private vulnerability
reporting feature, or by contacting a maintainer directly. Include:

- the affected version or commit
- a description of the issue and its impact
- reproduction steps or a proof of concept
- any suggested remediation

You will receive an acknowledgement as soon as possible. Please allow time for
a fix and coordinated disclosure before publishing details.

## Deployment hardening

The project ships with sensible defaults, but operators are responsible for:

- replacing the example secrets in `.env`
- using a trusted TLS certificate at the edge
- keeping PostgreSQL and Redis on a private network
- enabling TLS verification for external integrations
- restricting outbound network access from the backend
- configuring backups and testing restore procedures
- enabling MFA for administrator accounts
- reviewing the security settings in `docs/authentication.md`

## Scope

The following are generally out of scope for reports:

- vulnerabilities in unsupported versions
- issues that require a compromised host or operator credentials
- findings from automated scanners without a demonstrated impact
- missing hardening headers on deployments that deliberately run without TLS
