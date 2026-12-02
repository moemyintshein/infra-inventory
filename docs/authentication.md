# Authentication: Active Directory and MFA

The system supports two sign-in sources:

- **Local accounts** — created by an administrator, password stored as an Argon2 hash.
- **Active Directory** — LDAPS simple bind against a domain controller, with JIT provisioning and optional group-to-role mapping.

Local authentication remains enabled so a local administrator can always sign in as a break-glass account.

## Local accounts

Existing local accounts are unchanged. They keep using their email address and password.

Local users can enable TOTP from **Profile → Two-factor authentication**.

## Active Directory

Configure it under **Administration → Authentication**.

### Required settings

| Field | Purpose |
| --- | --- |
| LDAP server URL | `ldaps://dc01.corp.local:636` (preferred) or `ldap://...` with StartTLS |
| Base DN | Search root, e.g. `DC=corp,DC=local` |
| Bind DN | Read-only service account used to search the directory |
| Bind password | Stored encrypted with the application AES-256-GCM key |
| User search filter | Use `{{login}}` for the submitted username, e.g. `(&(objectClass=user)(sAMAccountName={{login}}))` |
| Default role | Role assigned when no mapped group matches; defaults to Viewer |
| Group mappings | AD group DN → local role |

### Login identifiers

Users can sign in with:

- their `userPrincipalName` (e.g. `user@corp.local`)
- their `sAMAccountName` (e.g. `jdoe`)
- `DOMAIN\jdoe`

The filter above should match the format you want to support. If you need both UPN and sAMAccountName, use an OR filter:

```text
(&(objectClass=user)(|(userPrincipalName={{login}})(sAMAccountName={{login}})))
```

### Provisioning

When **Create users on first login (JIT)** is enabled:

1. The service account finds the user and binds as that user to verify the password.
2. The local user record is created with `authSource = ad`, the AD directory DN/GUID and imported name/email.
3. The user's AD groups are matched against the group mappings.
4. Mapped roles replace the default role. If no group matches, the configured default role is used.

JIT-disabled deployments only allow users that already exist locally with `authSource = ad`. A local account with the same email is never silently converted to AD.

### TLS

- LDAPS certificate validation is enabled by default.
- Paste an internal CA PEM into **CA certificate** if the domain controller uses a private CA.
- Do not use `NODE_TLS_REJECT_UNAUTHORIZED=0` for directory authentication.
- StartTLS is available for `ldap://` endpoints.

### Disabled AD accounts

The provider reads `userAccountControl` and rejects accounts with the `ACCOUNTDISABLE` bit set.

### Testing

**Test connection** validates the service bind and base DN. Add a test username and password to additionally verify a real user bind, group resolution and role mapping. Test credentials are not stored.

## TOTP and recovery codes

### Enabling

**Profile → Two-factor authentication → Enable two-factor authentication**

1. Scan the QR code with an authenticator app.
2. Enter the current 6-digit code.
3. Save the ten recovery codes shown once.

Secrets are encrypted at rest. Recovery codes are hashed and single-use.

### Login

After password/AD verification:

1. If MFA is enabled for the account, the server returns a short-lived challenge instead of tokens.
2. The user enters an authenticator code or a recovery code.
3. Tokens are issued only after successful verification.

Challenge tokens are single-use, expire after five minutes, are rate-limited and allow at most five attempts. Authenticator codes cannot be replayed within the same time step.

### Policy

**Administration → Settings → `security.otpPolicy`**

| Value | Behaviour |
| --- | --- |
| `off` | No forced enrolment. Users may still enable MFA themselves. |
| `optional` | Default. Users choose whether to enrol. |
| `admins` | Administrator accounts must enrol before receiving tokens. |
| `all` | Every account must enrol. |

The issuer shown in authenticator apps is controlled by `security.otpIssuer`.

### Admin reset

**Administration → Users** shows the authentication source and MFA status. Use **Reset MFA** when a user loses their authenticator and recovery codes. Existing tokens are not automatically revoked; use **Disable** or reset the password if a session must be terminated.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Invalid directory credentials` | Wrong password, user not found, service bind failure, or disabled account | Verify the bind DN/password and user filter; use **Test connection** |
| `The directory search matched more than one account` | User filter is not unique | Add `sAMAccountName` or `userPrincipalName` to the filter |
| `No access role is mapped` | No group matched and no default role is configured | Set a default role or add the group mapping |
| `A local account already uses this email` | Email collision between local and AD identity | Link/rename the accounts deliberately; the system will not hijack a local account |
| TLS certificate errors | Internal CA not trusted | Paste the CA PEM in Authentication settings; do not disable verification globally |
| MFA code rejected | Device clock drift or replayed code | Enable automatic time sync; wait for the next 30-second window |
| User lost authenticator | No recovery codes available | Administrator uses **Reset MFA** on the Users tab |
