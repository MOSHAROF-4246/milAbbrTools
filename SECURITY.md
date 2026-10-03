# Security Policy

## Sensitive files

Do not commit or publish:

- `.env` or `.env.*` files containing real configuration
- passwords
- API secrets
- Supabase service-role keys
- private certificates or private keys
- local CA private material
- authentication tokens
- installer signing secrets

Use `.env.example` only for variable names and placeholders.

## Supabase

Client applications may use the intended public/anonymous client configuration together with Row Level Security.

Never embed a service-role credential in browser code, Office task-pane code, or a public repository.

## Admin access

Admin operations should remain protected by authenticated authorization checks and Row Level Security.

## Reporting a security issue

If this repository is public, do not disclose credentials or exploitable private configuration in a public GitHub Issue.

Contact the maintainer privately when possible.
