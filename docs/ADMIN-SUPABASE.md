# Admin and Supabase Guide

The admin panel is intended for authorized dictionary/database administrators.

## Responsibilities

The admin application supports workflows such as:

- abbreviation and Full Form management
- categories
- review status
- auto-categorization metadata
- duplicate/conflict review
- valid variant / multi-mapping validation
- stale validation detection
- database release snapshots
- admin authentication and authorization

## Supabase

SQL files are stored under:

```text
supabase/
```

Run migrations in the intended order for the environment being configured.

Do not blindly rerun destructive or data-changing migrations against production.

## Environment variables

Use `.env.example` as a template.

Typical client-side values:

```text
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
```

Never place a Supabase service-role key in browser/client source code.

## Security

Admin access should remain protected by:

- Supabase Auth
- admin allow-list / authorization logic
- Row Level Security
- least-privilege policies

## Data review

The review system distinguishes between real data problems and legitimate military abbreviation mappings.

A validation record should only be approved after the administrator confirms that the mapping is intentional.

If a validated mapping changes later, the validation signature becomes stale and should be reviewed again.

## Release snapshots

Database releases may include archived snapshots so a published dataset can be inspected or exported later.

Before publishing a database release:

1. Review unresolved duplicate/conflict warnings.
2. Resolve or explicitly validate legitimate mapping variants.
3. Confirm category/review status.
4. Add meaningful release notes.
5. Publish the snapshot from the admin panel.
