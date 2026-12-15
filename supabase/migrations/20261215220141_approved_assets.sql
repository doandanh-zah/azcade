-- Internal approval records only. No assets are approved by this migration.
begin;
create table azcade_builder.approved_assets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references azcade_builder.identities(id),
  kind text not null check (kind in ('icon', 'keyArt', 'screenshot')),
  url text not null check (
    length(url) <= 2048
    -- Deliberately narrow serving URLs: DNS host, default HTTPS port and a
    -- literal unreserved path. No userinfo, query, fragment or percent encoding.
    and url ~ '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?(/[A-Za-z0-9._~/-]*)?$'
    and url !~ '(^|/)\.{1,2}(/|$)'
  ),
  approval_reference text not null check (
    length(approval_reference) between 1 and 200
    and approval_reference ~ '^[A-Za-z0-9][A-Za-z0-9._:/#-]*$'
  ),
  approved_at timestamptz not null check (isfinite(approved_at)),
  revoked_at timestamptz check (
    revoked_at is null or (isfinite(revoked_at) and revoked_at >= approved_at)
  )
);
-- Partial indexes make global NULL ownership unique on PostgreSQL 15 too.
create unique index approved_assets_owner_url_kind
  on azcade_builder.approved_assets (owner_id, url, kind) where owner_id is not null;
create unique index approved_assets_global_url_kind
  on azcade_builder.approved_assets (url, kind) where owner_id is null;
alter table azcade_builder.approved_assets enable row level security;
revoke all on azcade_builder.approved_assets from public, anon, authenticated;
grant select, insert, update, delete on azcade_builder.approved_assets to service_role;
comment on table azcade_builder.approved_assets is
  'Private approval provenance. Empty initially; mock artwork is not approval. Never fetch arbitrary URLs or infer rights from this table alone.';
comment on column azcade_builder.approved_assets.owner_id is
  'NULL means explicitly approved globally; otherwise restricted to this builder identity. service_role bypasses RLS: every API query must enforce owner/global and active approval predicates.';
comment on column azcade_builder.approved_assets.approval_reference is
  'Nonsecret reference to a private maintainer rights/approval record, never credentials or personal data. Provision only after actual approval.';
comment on column azcade_builder.approved_assets.url is
  'Exact permanent serving URL, never a signed capability. Syntax cannot prove permanence, rights or host trust; trusted provisioning must verify these without arbitrary URL fetching.';
commit;
