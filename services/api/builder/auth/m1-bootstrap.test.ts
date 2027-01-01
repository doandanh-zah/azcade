import { createBuilderRuntime, verifyAdminJwt } from './bootstrap.ts'

function assert(
  condition: unknown,
  message = 'Assertion failed',
): asserts condition {
  if (!condition) throw new Error(message)
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

async function signHs256Jwt(
  payload: Record<string, unknown>,
  secret: string,
  header: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' },
): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const unsigned = `${base64Url(encoder.encode(JSON.stringify(header)))}.${
    base64Url(encoder.encode(JSON.stringify(payload)))
  }`
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(unsigned))
  return `${unsigned}.${base64Url(new Uint8Array(sig))}`
}

async function createPrivyTestKeyPem(): Promise<string> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  ) as CryptoKeyPair
  const spki = new Uint8Array(
    await crypto.subtle.exportKey('spki', pair.publicKey),
  )
  const b64 = btoa(String.fromCharCode(...spki))
  return `-----BEGIN PUBLIC KEY-----\n${b64}\n-----END PUBLIC KEY-----`
}

Deno.test('missing or malformed M1 env keeps all subsystems fail-closed without breaking health', async () => {
  const cases: Record<string, string | undefined>[] = [
    { SOLANA_CLUSTER: 'devnet' },
    {
      SOLANA_CLUSTER: 'devnet',
      SUPABASE_DB_URL: 'not-a-valid-postgres-url',
      PLAYER_AUTH_ENABLED: 'true',
      ADMIN_REVIEW_ENABLED: 'true',
      R2_ACCOUNT_ID: 'bad',
      PRIVY_APP_ID: 'bad!',
    },
    {
      SOLANA_CLUSTER: 'devnet',
      SUPABASE_DB_URL: 'postgres://user:pass@127.0.0.1:5432/azcade',
      CATALOG_ENABLED: 'false',
      PLAYER_AUTH_ENABLED: 'true',
      PLAYER_SIWS_DOMAIN: 'play.example.invalid',
      PLAYER_SIWS_URI: 'http://play.example.invalid',
      PLAYER_SESSION_SECRET: 'too-short',
      ADMIN_REVIEW_ENABLED: 'true',
      ADMIN_CONSOLE_ORIGIN: 'http://admin.example.invalid',
      ADMIN_SESSION_SECRET: 'too-short',
      BUILDER_PORTAL_ORIGIN: 'http://builder.example.invalid',
    },
  ]

  for (const env of cases) {
    const runtime = await createBuilderRuntime((key) => env[key], {
      localTest: true,
    })
    try {
      const health = await runtime.fetch(
        new Request('http://localhost/api/v1/health'),
      )
      assert(health.status === 200, 'health must stay 200')

      const r2 = await runtime.fetch(
        new Request('http://localhost/api/v1/builder/r2/uploads/presign', {
          method: 'POST',
        }),
      )
      assert(r2.status === 503, 'R2 must fail closed with 503')
      assert((await r2.json()).error.code === 'R2_NOT_CONFIGURED')

      const catalog = await runtime.fetch(
        new Request('http://localhost/api/v1/catalog/games'),
      )
      assert(catalog.status === 503, 'Catalog must fail closed with 503')
      assert((await catalog.json()).error.code === 'PILOT_NOT_ACTIVE')

      const playerChallenge = await runtime.fetch(
        new Request('http://localhost/api/v1/auth/challenge', {
          method: 'POST',
        }),
      )
      assert(
        playerChallenge.status === 503,
        'Player auth challenge must fail closed with 503',
      )
      assert(
        (await playerChallenge.json()).error.code === 'SERVICE_UNAVAILABLE',
      )

      const playerMe = await runtime.fetch(
        new Request('http://localhost/api/v1/me'),
      )
      assert(playerMe.status === 503, 'Player /me must fail closed with 503')
      assert((await playerMe.json()).error.code === 'SERVICE_UNAVAILABLE')

      const admin = await runtime.fetch(
        new Request('http://localhost/api/v1/admin/reviews'),
      )
      assert(admin.status === 503, 'Admin review must fail closed with 503')
      assert((await admin.json()).error.code === 'ADMIN_REVIEW_NOT_CONFIGURED')
    } finally {
      await runtime.close()
    }
  }
})

Deno.test('valid M1 env wires R2 (Privy), Catalog, Player Auth, and Admin Review cleanly', async () => {
  const privyPem = await createPrivyTestKeyPem()
  const env: Record<string, string> = {
    SOLANA_CLUSTER: 'devnet',
    SUPABASE_DB_URL: 'postgres://user:pass@127.0.0.1:5432/azcade',
    BUILDER_PORTAL_ORIGIN: 'https://azcade.fun',
    PRIVY_APP_ID: 'clprivytestapp12345',
    PRIVY_VERIFICATION_KEY: privyPem,
    R2_ACCOUNT_ID: '0123456789abcdef0123456789abcdef',
    R2_ACCESS_KEY_ID: 'test_r2_access_key_id',
    R2_SECRET_ACCESS_KEY: 'test_r2_secret_access_key',
    R2_BUCKET_NAME: 'azcade-apks-dev',
    R2_PUBLIC_BASE_URL: 'https://cdn.example.invalid',
    PLAYER_AUTH_ENABLED: 'true',
    PLAYER_SIWS_DOMAIN: 'play.example.invalid',
    PLAYER_SIWS_URI: 'https://play.example.invalid/auth',
    PLAYER_SESSION_SECRET: 'p'.repeat(48),
    HELIUS_MAINNET_RPC_URL:
      'https://mainnet.helius-rpc.example.invalid/?api-key=synthetic',
    SGT_COLLECTION_MINT: '11111111111111111111111111111111',
    ADMIN_REVIEW_ENABLED: 'true',
    ADMIN_CONSOLE_ORIGIN: 'https://azcade.fun',
    ADMIN_SESSION_SECRET: 'a'.repeat(48),
  }

  const runtime = await createBuilderRuntime((key) => env[key], {
    localTest: true,
  })
  try {
    // Health stays 200
    const health = await runtime.fetch(
      new Request('http://localhost/api/v1/health'),
    )
    assert(health.status === 200)

    // R2 + Privy wired: preflight 204 for portalOrigin, 403 for foreign origin, 401 without Bearer
    const r2Preflight = await runtime.fetch(
      new Request('http://localhost/api/v1/builder/r2/uploads/presign', {
        method: 'OPTIONS',
        headers: {
          Origin: env.BUILDER_PORTAL_ORIGIN,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'Authorization, Content-Type',
        },
      }),
    )
    assert(r2Preflight.status === 204, 'R2 preflight must be active')
    assert(
      r2Preflight.headers.get('Access-Control-Allow-Origin') ===
        env.BUILDER_PORTAL_ORIGIN,
    )

    const r2Foreign = await runtime.fetch(
      new Request('http://localhost/api/v1/builder/r2/uploads/presign', {
        method: 'POST',
        headers: { Origin: 'https://evil.example.invalid' },
      }),
    )
    assert(r2Foreign.status === 403)
    for (
      const origin of [
        'https://azcade.zahdoan.space',
        'https://azcade-builder.vercel.app',
        'https://www.azcade.fun',
        'http://azcade.fun',
        'https://azcade.fun.attacker.invalid',
      ]
    ) {
      for (
        const path of ['/v1/builder/r2/uploads/presign', '/v1/admin/reviews']
      ) {
        const response = await runtime.fetch(
          new Request('http://localhost/api' + path, {
            method: 'OPTIONS',
            headers: {
              Origin: origin,
              'Access-Control-Request-Method': 'POST',
            },
          }),
        )
        assert(
          response.status === 403,
          'Only the canonical web origin may preflight',
        )
        assert(!response.headers.has('Access-Control-Allow-Origin'))
      }
    }

    const r2Unauth = await runtime.fetch(
      new Request('http://localhost/api/v1/builder/r2/uploads/presign', {
        method: 'POST',
        headers: {
          Origin: env.BUILDER_PORTAL_ORIGIN,
          Authorization: 'Bearer invalid.jwt.token',
        },
      }),
    )
    assert(r2Unauth.status === 401, 'R2 with invalid Privy token must be 401')

    // Catalog wired: invalid query rejected with 400 (not 503)
    const catalogBadQuery = await runtime.fetch(
      new Request('http://localhost/api/v1/catalog/games?unknown=1'),
    )
    assert(
      catalogBadQuery.status === 400,
      'Catalog must be active and validate query',
    )
    assert((await catalogBadQuery.json()).error.code === 'BAD_REQUEST')

    // Player Auth wired: invalid challenge body returns 400, missing bearer on /me returns 401
    const playerBadBody = await runtime.fetch(
      new Request('http://localhost/api/v1/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
    )
    assert(
      playerBadBody.status === 400,
      'Player auth challenge must be active and validate body',
    )

    const playerMeUnauth = await runtime.fetch(
      new Request('http://localhost/api/v1/me'),
    )
    assert(
      playerMeUnauth.status === 401,
      'Player /me must be active and reject missing bearer',
    )

    // Admin Review wired: preflight 204, foreign origin 403, invalid bearer 401
    const adminPreflight = await runtime.fetch(
      new Request('http://localhost/api/v1/admin/reviews', {
        method: 'OPTIONS',
        headers: {
          Origin: env.ADMIN_CONSOLE_ORIGIN,
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'Authorization',
        },
      }),
    )
    assert(adminPreflight.status === 204, 'Admin preflight must be active')
    assert(
      adminPreflight.headers.get('Access-Control-Allow-Origin') ===
        env.ADMIN_CONSOLE_ORIGIN,
    )

    const adminForeign = await runtime.fetch(
      new Request('http://localhost/api/v1/admin/reviews', {
        headers: { Origin: 'https://evil.example.invalid' },
      }),
    )
    assert(adminForeign.status === 403)

    const adminUnauth = await runtime.fetch(
      new Request('http://localhost/api/v1/admin/reviews', {
        headers: {
          Origin: env.ADMIN_CONSOLE_ORIGIN,
          Authorization: 'Bearer invalid.jwt.token',
        },
      }),
    )
    assert(adminUnauth.status === 401, 'Admin review must reject invalid JWT')
  } finally {
    await runtime.close()
  }

  // Explicit PLAYER_REQUIRE_SGT=true opt-in also wires player auth cleanly.
  const strictEnv: Record<string, string> = {
    ...env,
    PLAYER_REQUIRE_SGT: 'true',
  }
  const strictRuntime = await createBuilderRuntime((key) => strictEnv[key], {
    localTest: true,
  })
  try {
    const strictChallenge = await strictRuntime.fetch(
      new Request('http://localhost/api/v1/auth/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
    )
    assert(strictChallenge.status === 400)
  } finally {
    await strictRuntime.close()
  }
})

Deno.test('verifyAdminJwt validates HS256 signature, issuer, audience, and expiry', async () => {
  const secret = 's'.repeat(48)
  const wrongSecret = 'w'.repeat(48)
  const now = 1_800_000_000
  const adminId = '11111111-1111-4111-8111-111111111111'
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )

  const valid = await signHs256Jwt(
    {
      sub: adminId,
      iss: 'https://azcade.fun/admin',
      aud: 'azcade-admin',
      iat: now - 10,
      exp: now + 300,
    },
    secret,
  )
  const verified = await verifyAdminJwt(valid, key, now)
  assert(verified !== null && verified.sub === adminId)

  const expired = await signHs256Jwt(
    {
      sub: adminId,
      iss: 'https://azcade.fun/admin',
      aud: 'azcade-admin',
      iat: now - 300,
      exp: now - 1,
    },
    secret,
  )
  assert(await verifyAdminJwt(expired, key, now) === null)

  const wrongIss = await signHs256Jwt(
    {
      sub: adminId,
      iss: 'https://azcade.fun/',
      aud: 'azcade-admin',
      exp: now + 300,
    },
    secret,
  )
  assert(await verifyAdminJwt(wrongIss, key, now) === null)

  const oldIssuer = await signHs256Jwt({
    sub: adminId,
    iss: 'https://azcade.zahdoan.space/admin',
    aud: 'azcade-admin',
    iat: now - 10,
    exp: now + 300,
  }, secret)
  assert(await verifyAdminJwt(oldIssuer, key, now) === null)

  const wrongAud = await signHs256Jwt(
    {
      sub: adminId,
      iss: 'https://azcade.fun/admin',
      aud: 'azcade-builder',
      exp: now + 300,
    },
    secret,
  )
  assert(await verifyAdminJwt(wrongAud, key, now) === null)

  const wrongSig = await signHs256Jwt(
    {
      sub: adminId,
      iss: 'https://azcade.fun/admin',
      aud: 'azcade-admin',
      exp: now + 300,
    },
    wrongSecret,
  )
  assert(await verifyAdminJwt(wrongSig, key, now) === null)

  const wrongAlg = await signHs256Jwt(
    {
      sub: adminId,
      iss: 'https://azcade.fun/admin',
      aud: 'azcade-admin',
      exp: now + 300,
    },
    secret,
    { alg: 'none', typ: 'JWT' },
  )
  assert(await verifyAdminJwt(wrongAlg, key, now) === null)
})

Deno.test('SDK bootstrap activates routes only with complete configuration', async () => {
  for (
    const mode of ['active', 'active-native', 'disabled', 'invalid-secret']
  ) {
    const env: Record<string, string> = {
      SOLANA_CLUSTER: 'devnet',
      SUPABASE_DB_URL: 'postgres://user:pass@127.0.0.1:5432/azcade',
      PLAYER_AUTH_ENABLED: 'true',
      PLAYER_SIWS_DOMAIN: 'play.example.invalid',
      PLAYER_SIWS_URI: 'https://play.example.invalid/auth',
      PLAYER_SESSION_SECRET: 'p'.repeat(48),
      HELIUS_MAINNET_RPC_URL: 'https://mainnet.helius-rpc.example.invalid',
      SGT_COLLECTION_MINT: '11111111111111111111111111111111',
      SDK_ENABLED: mode === 'disabled' ? 'false' : 'true',
      SDK_TOKEN_SECRET: mode === 'invalid-secret' ? 'short' : 's'.repeat(48),
      SDK_DAILY_AZC_CAP: '500',
      ...(mode === 'active-native' ? { SDK_NATIVE_LOGIN_ENABLED: 'true' } : {}),
    }
    const runtime = await createBuilderRuntime((key) => env[key], {
      localTest: true,
    })
    try {
      const response = await runtime.fetch(
        new Request('http://localhost/api/v1/sdk/rounds/start', {
          method: 'POST',
        }),
      )
      assert(response.status === (mode.startsWith('active') ? 401 : 503))
      const native = await runtime.fetch(
        new Request(
          'http://localhost/api/v1/sdk/android-registration/20000000-0000-4000-8000-000000000372',
        ),
      )
      assert(native.status === (mode === 'active-native' ? 401 : 503))
      const me = await runtime.fetch(new Request('http://localhost/api/v1/me'))
      assert(me.status === 401, 'SDK configuration must preserve player auth')
    } finally {
      await runtime.close()
    }
  }
})

Deno.test('dev-only admin demo access code authenticates matching token and rejects wrong token', async () => {
  const syntheticDemoCode = 'synthetic-demo-code-001'
  const env: Record<string, string> = {
    SOLANA_CLUSTER: 'devnet',
    AZCADE_ENV: 'dev',
    SUPABASE_DB_URL: 'postgres://user:pass@127.0.0.1:1/azcade',
    ADMIN_REVIEW_ENABLED: 'true',
    ADMIN_CONSOLE_ORIGIN: 'https://azcade.fun',
    ADMIN_SESSION_SECRET: 'a'.repeat(48),
    ADMIN_DEMO_ACCESS_CODE: syntheticDemoCode,
    ADMIN_DEMO_IDENTITY_ID: '22222222-2222-4222-8222-222222222222',
  }

  const runtime = await createBuilderRuntime((key) => env[key], {
    localTest: true,
  })
  try {
    // Matching demo code passes authenticateAdmin and reaches route handler / repository.
    const reachedRoute = await runtime.fetch(
      new Request(
        'http://localhost/api/v1/admin/games/not-a-uuid/revisions/not-a-uuid/approve',
        {
          method: 'POST',
          headers: {
            Origin: env.ADMIN_CONSOLE_ORIGIN,
            Authorization: `Bearer ${syntheticDemoCode}`,
          },
        },
      ),
    )
    assert(
      reachedRoute.status === 400,
      `Expected 400 after auth, got ${reachedRoute.status}`,
    )
    assert((await reachedRoute.json()).error.code === 'BAD_REQUEST')

    const reachedRepo = await runtime.fetch(
      new Request('http://localhost/api/v1/admin/reviews', {
        headers: {
          Origin: env.ADMIN_CONSOLE_ORIGIN,
          Authorization: `Bearer ${syntheticDemoCode}`,
        },
      }),
    )
    assert(
      reachedRepo.status === 500,
      `Expected 500 from unreachable test DB after auth, got ${reachedRepo.status}`,
    )
    assert((await reachedRepo.json()).error.code === 'INTERNAL')

    // Wrong token falls through to JWT verification and returns 401 UNAUTHORIZED.
    const wrongToken = await runtime.fetch(
      new Request('http://localhost/api/v1/admin/reviews', {
        headers: {
          Origin: env.ADMIN_CONSOLE_ORIGIN,
          Authorization: 'Bearer synthetic-demo-code-wrong',
        },
      }),
    )
    assert(
      wrongToken.status === 401,
      `Expected 401 for wrong demo token, got ${wrongToken.status}`,
    )
    assert((await wrongToken.json()).error.code === 'UNAUTHORIZED')
  } finally {
    await runtime.close()
  }
})

Deno.test('admin demo access code is never read or honored outside AZCADE_ENV=dev', async () => {
  const syntheticDemoCode = 'synthetic-demo-code-001'
  for (const mode of ['prod', undefined] as const) {
    const readKeys: string[] = []
    const env: Record<string, string | undefined> = {
      SOLANA_CLUSTER: 'devnet',
      AZCADE_ENV: mode,
      SUPABASE_DB_URL: 'postgres://user:pass@127.0.0.1:1/azcade',
      ADMIN_REVIEW_ENABLED: 'true',
      ADMIN_CONSOLE_ORIGIN: 'https://admin.example.invalid',
      ADMIN_SESSION_SECRET: 'a'.repeat(48),
      ADMIN_DEMO_ACCESS_CODE: syntheticDemoCode,
      ADMIN_DEMO_IDENTITY_ID: '22222222-2222-4222-8222-222222222222',
    }

    const runtime = await createBuilderRuntime(
      (key) => {
        readKeys.push(key)
        return env[key]
      },
      { localTest: true },
    )
    try {
      assert(
        !readKeys.includes('ADMIN_DEMO_ACCESS_CODE'),
        `ADMIN_DEMO_ACCESS_CODE must not be read when AZCADE_ENV=${
          String(mode)
        }`,
      )

      const res = await runtime.fetch(
        new Request('http://localhost/api/v1/admin/reviews', {
          headers: {
            Origin: env.ADMIN_CONSOLE_ORIGIN!,
            Authorization: `Bearer ${syntheticDemoCode}`,
          },
        }),
      )
      assert(
        res.status === 401,
        `Expected 401 when AZCADE_ENV=${String(mode)}, got ${res.status}`,
      )
      assert((await res.json()).error.code === 'UNAUTHORIZED')
    } finally {
      await runtime.close()
    }
  }
})
