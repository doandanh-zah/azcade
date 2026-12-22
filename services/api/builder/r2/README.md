# Cloudflare R2 Presigned APK Uploads (`M1-BE-01`)

Direct browser-to-R2 APK upload signing and metadata persistence for the Web
Builder Portal, following Decision 0011
(`docs/decisions/0011-r2-privy-web-azc-and-phase1-scope.md`).

## Required Environment Variables

Set these on the Supabase Edge Function deployment (never commit real values):

| Variable               | Required | Description                                                                          |
| :--------------------- | :------: | :----------------------------------------------------------------------------------- |
| `R2_ACCOUNT_ID`        |   Yes    | Cloudflare account ID (used for `https://<accountId>.r2.cloudflarestorage.com`)      |
| `R2_ACCESS_KEY_ID`     |   Yes    | R2 S3-compatible API token Access Key ID (scoped to the APK bucket)                  |
| `R2_SECRET_ACCESS_KEY` |   Yes    | R2 S3-compatible API token Secret Access Key                                         |
| `R2_BUCKET_NAME`       |   Yes    | Target Cloudflare R2 bucket name (lowercase alphanumeric and hyphens)                |
| `R2_PUBLIC_BASE_URL`   |    No    | Optional custom HTTPS domain for public APK downloads (no query/hash/trailing slash) |

Store the raw Access Key ID and Secret Access Key without presentation delimiters.
For compatibility with copied configuration, exactly one outer `<...>` pair is
removed only around a complete 32-hex Access Key ID or 64-hex Secret Access Key.
Other angle-delimited, nested, incomplete or placeholder values fail closed.
Already unwrapped credentials retain their existing validation. This does not
prove credentials are active or authorized; successful R2 responses are still required.
No credential value is logged.

Missing or malformed config fails closed at startup or request time
(`503 R2_NOT_CONFIGURED`).

## Routes

- `POST /api/v1/builder/r2/uploads/presign`
  - Authenticates the builder, validates
    `{ gameId, revisionId, byteLength, sha256 }`, records a `pending` row in
    `azcade_builder.r2_artifacts`, and returns a SigV4 Presigned `PUT` URL bound
    to `Content-Type: application/vnd.android.package-archive`,
    `Content-Length`, and `x-amz-checksum-sha256` (base64 of the 32-byte SHA-256
    digest).
  - An explicit retry with the same pending descriptor reuses its artifact ID and
    gets a fresh grant. Ownership/current editable draft checks still apply;
    uploaded, failed or mismatched descriptors return 409. This never confirms a PUT.
- `POST /api/v1/builder/r2/uploads/:id/confirm`
  - Authenticates the builder, optionally verifies the uploaded object via R2
    `HEAD` (checking object existence and exact `Content-Length` match),
    transitions `pending -> uploaded` idempotently in Postgres, and returns the
    confirmed artifact metadata.

## Cloudflare R2 Bucket CORS Policy

Apply this CORS policy to the Cloudflare R2 bucket so the Web Builder Portal can
`PUT` directly to the presigned URL with the required signed headers:

```json
[
  {
    "AllowedOrigins": [
      "https://builder.azcade.gg"
    ],
    "AllowedMethods": [
      "PUT"
    ],
    "AllowedHeaders": [
      "Content-Type",
      "Content-Length",
      "x-amz-checksum-sha256"
    ],
    "ExposeHeaders": [
      "ETag"
    ],
    "MaxAgeSeconds": 3600
  }
]
```

Replace `https://builder.azcade.gg` with the exact production (and staging, if
applicable) Web Builder Portal origin. Do not use `*` for `AllowedOrigins` on
upload buckets.

## Local Verification

Run from `supabase/functions/api/` with `DENO_DIR` on the external SSD:

```bash
deno check ../../../services/api/builder/r2/signer.ts ../../../services/api/builder/r2/postgres.ts ../../../services/api/builder/r2/routes.ts
deno test ../../../services/api/builder/r2/signer.test.ts ../../../services/api/builder/r2/routes.test.ts ../../../services/api/app.test.ts
```

## Immutable revision binding (#408)

Confirmed storage projects through `Revision.r2Artifact`, separate from legacy
validation. Confirmation locks game, revision and artifact, advances the draft
version once and selects the current confirmed upload by `confirmed_at DESC,
id DESC`. An identical replay does not change selection or version. Submission
freezes that pointer; late unrelated confirmation fails, while the bound uploaded
artifact can be replayed. Admin and Catalog read only the persisted binding.

Migration `20261221040000` aborts when any prior live publication needs provenance
reconciliation. It does not guess historical approval or change live pointers.
Only editable drafts are backfilled deterministically and versioned once.
Historical submitted/unbound records stay unbound and fail closed. No table
access grant, scanner pass or automatic submission/approval is introduced.
