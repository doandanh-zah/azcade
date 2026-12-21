import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react-native'
import { Linking } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Checkout from '@/app/checkout'
import { DEFAULT_API_BASE } from '@/features/data/client'
import { createCheckoutApiClient, formatFeeTier, setCheckoutApiClient } from './checkout-client'
import { buildReturnUrl, validateQuoteId, validateReturnUrl } from './checkout-validation'

const { params, routerMock, walletMock } = vi.hoisted(() => ({
  params: {
    gameSlug: 'comet-courier',
    quoteId: 'quote_123' as string | undefined,
    returnUrl: 'cometgame://checkout-result' as string | undefined,
  },
  routerMock: { replace: vi.fn(), back: vi.fn(), canGoBack: vi.fn(() => false) },
  walletMock: {
    account: { address: 'SeekerWa11et11111111111111111111111111111111', label: 'Seeker' } as
      { address: string; label: string } | undefined,
    connect: vi.fn(),
    signAndSendSerializedTransaction: vi.fn(),
  },
}))

vi.mock('expo-router', () => ({
  useLocalSearchParams: () => params,
  router: routerMock,
}))
vi.mock('expo-image', () => ({ Image: () => null }))
vi.mock('@/components/seeker-wallet-provider', () => ({
  useSeekerWallet: () => walletMock,
}))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))

const SAMPLE_QUOTE = {
  quoteId: 'quote_123',
  gameId: 'Comet Courier',
  currency: 'USDC',
  totalBaseUnits: '1500000',
  devBaseUnits: '1275000',
  platformBaseUnits: '225000',
  feeBps: 1500,
  publishingTier: 'standard_15',
  devWallet: 'Orbit Studio',
  treasuryWallet: 'Treasury',
  expiresAt: '2099-01-01T00:00:00Z',
}
const BUILD = { quoteId: 'quote_123', transaction: 'AQIDBA==' }

function renderCheckout(client = new QueryClient()) {
  return render(
    <QueryClientProvider client={client}>
      <Checkout />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  params.gameSlug = 'comet-courier'
  params.quoteId = 'quote_123'
  params.returnUrl = 'cometgame://checkout-result'
  walletMock.account = { address: 'SeekerWa11et11111111111111111111111111111111', label: 'Seeker' }
  walletMock.connect.mockReset()
  walletMock.signAndSendSerializedTransaction.mockReset()
  routerMock.replace.mockReset()
  routerMock.back.mockReset()
  vi.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
})

afterEach(async () => {
  await cleanup()
  setCheckoutApiClient(undefined)
  vi.restoreAllMocks()
})

describe('checkout validation', () => {
  it('validates safe quoteId and rejects unsafe identifiers', () => {
    expect(validateQuoteId('quote_123-abc.4')).toBe('quote_123-abc.4')
    expect(validateQuoteId('')).toBeNull()
    expect(validateQuoteId('../secret')).toBeNull()
    expect(validateQuoteId('quote with spaces')).toBeNull()
    expect(validateQuoteId(['quote_123'])).toBeNull()
  })

  it('allows custom game deep link schemes and rejects web or dangerous returnUrl schemes', () => {
    expect(validateReturnUrl('cometgame://checkout-result')).toBe('cometgame://checkout-result')
    expect(validateReturnUrl('com.orbit.comet://callback?mode=iap')).toBe('com.orbit.comet://callback?mode=iap')
    expect(validateReturnUrl('javascript:alert(1)')).toBeNull()
    expect(validateReturnUrl('javascript://alert(1)')).toBeNull()
    expect(validateReturnUrl('https://evil.example/steal')).toBeNull()
    expect(validateReturnUrl('http://localhost:3000/callback')).toBeNull()
    expect(validateReturnUrl('data:text/html,hi')).toBeNull()
    expect(validateReturnUrl('file:///etc/passwd')).toBeNull()
    expect(validateReturnUrl('content://media/external/file')).toBeNull()
  })

  it('formats platform fee tiers accurately', () => {
    expect(formatFeeTier({ devSharePct: 100, platformFeePct: 0 })).toBe('0% Founding Dev')
    expect(formatFeeTier({ devSharePct: 85, platformFeePct: 15 })).toBe('85% Dev / 15% AZCADE')
    expect(formatFeeTier({ devSharePct: 70, platformFeePct: 30 })).toBe('70% Dev / 30% AZCADE')
  })

  it('builds a callback URL with checkout status parameters', () => {
    const built = buildReturnUrl('cometgame://checkout-result', {
      status: 'confirmed',
      quoteId: 'quote_123',
      txSignature: '5Sig111',
    })
    const parsed = new URL(built)
    expect(parsed.protocol).toBe('cometgame:')
    expect(parsed.searchParams.get('status')).toBe('confirmed')
    expect(parsed.searchParams.get('quoteId')).toBe('quote_123')
    expect(parsed.searchParams.get('txSignature')).toBe('5Sig111')
  })
})

describe('CheckoutScreen', () => {
  it('fails closed on unsafe https or javascript returnUrl without fetching quote or opening URL', async () => {
    params.returnUrl = 'https://evil.example/redirect'
    const fetchMock = vi.fn<typeof fetch>()
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))

    const screen = await renderCheckout()
    expect(screen.getByText('Invalid checkout link')).toBeTruthy()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(Linking.openURL).not.toHaveBeenCalled()
  })

  it('fetches quote, signs with Seed Vault MWA, confirms signature, and opens returnUrl with txSignature', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(SAMPLE_QUOTE), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(BUILD), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'confirmed', quoteId: 'quote_123', txSignature: '5TxSigVerified' }), {
          status: 200,
        }),
      )
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
    walletMock.signAndSendSerializedTransaction.mockResolvedValueOnce('5TxSigVerified')

    const screen = await renderCheckout()
    expect(await screen.findByText('Game purchase')).toBeTruthy()
    expect(screen.getByText('Comet Courier')).toBeTruthy()
    expect(screen.getByText('1.5 USDC')).toBeTruthy()
    expect(screen.getByText('85% Dev / 15% AZCADE')).toBeTruthy()
    expect(screen.getByText('Orbit Studio')).toBeTruthy()

    await fireEvent.press(screen.getByRole('button', { name: 'Approve with Seed Vault' }))

    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledTimes(1))
    expect(walletMock.signAndSendSerializedTransaction).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/v1/checkout/quote')
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({ gameSlug: 'comet-courier' })
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/v1/checkout/build-tx')
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain('/v1/checkout/confirm')
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      quoteId: 'quote_123',
      txSignature: '5TxSigVerified',
    })
    const openedUrl = new URL(vi.mocked(Linking.openURL).mock.calls[0]![0])
    expect(openedUrl.searchParams.get('status')).toBe('confirmed')
    expect(openedUrl.searchParams.get('quoteId')).toBe('quote_123')
    expect(openedUrl.searchParams.get('txSignature')).toBe('5TxSigVerified')
  })

  it('returns cancelled callback when user cancels checkout or rejects Seed Vault signing', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(SAMPLE_QUOTE), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify(BUILD), { status: 200 }))
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
    walletMock.signAndSendSerializedTransaction.mockRejectedValueOnce(new Error('User cancelled request'))

    const screen = await renderCheckout()
    await screen.findByText('Game purchase')
    await fireEvent.press(screen.getByRole('button', { name: 'Approve with Seed Vault' }))

    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledTimes(1))
    const openedUrl = new URL(vi.mocked(Linking.openURL).mock.calls[0]![0])
    expect(openedUrl.searchParams.get('status')).toBe('cancelled')
    expect(openedUrl.searchParams.get('quoteId')).toBe('quote_123')
  })

  it('shows an honest unavailable error when M2-BE-02 checkout endpoint returns 404', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'NOT_FOUND' } }), { status: 404 }))
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))

    const screen = await renderCheckout()
    expect(await screen.findByText('Checkout unavailable')).toBeTruthy()
    expect(
      screen.getByText('Checkout is not available yet. The checkout service is not live on this environment.'),
    ).toBeTruthy()

    await fireEvent.press(screen.getByRole('button', { name: 'Return to game' }))
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledTimes(1))
    const openedUrl = new URL(vi.mocked(Linking.openURL).mock.calls[0]![0])
    expect(openedUrl.searchParams.get('status')).toBe('error')
    expect(openedUrl.searchParams.get('quoteId')).toBe('quote_123')
  })
})

describe('api v18 unavailable checkout', () => {
  it('surfaces unconfigured 503 without wallet signing', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(JSON.stringify({ error: { code: 'CHECKOUT_NOT_CONFIGURED' } }), { status: 503 }))
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
    const screen = await renderCheckout()
    expect(
      await screen.findByText('Checkout service unavailable. Any submitted payment still needs confirmation.'),
    ).toBeTruthy()
    expect(walletMock.signAndSendSerializedTransaction).not.toHaveBeenCalled()
  })
})

describe('uncertain checkout confirmation', () => {
  it('retries confirmation without signing and sending a second payment', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(SAMPLE_QUOTE)))
      .mockResolvedValueOnce(new Response(JSON.stringify(BUILD)))
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'confirmed', quoteId: 'quote_123', txSignature: 'sig' })),
      )
    walletMock.signAndSendSerializedTransaction.mockResolvedValue('sig')
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
    const screen = await renderCheckout()
    await screen.findByText('Game purchase')
    await fireEvent.press(screen.getByRole('button', { name: 'Approve with Seed Vault' }))
    await screen.findByText('Network error during checkout. Status may be pending.')
    await fireEvent.press(screen.getByRole('button', { name: 'Retry confirmation' }))
    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledTimes(1))
    expect(walletMock.signAndSendSerializedTransaction).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[3]?.[0])).toContain('/v1/checkout/confirm')
  })
})

describe('checkout attempt lifecycle', () => {
  it('creates a fresh quote on cancel and reopen after expiry even with the same query cache', async () => {
    const cache = new QueryClient()
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-01T00:00:00Z'))
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...SAMPLE_QUOTE, expiresAt: '2028-01-01T00:00:00Z' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...SAMPLE_QUOTE, quoteId: 'fresh_quote' })))
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
    const first = await renderCheckout(cache)
    await first.findByText('Game purchase')
    await fireEvent.press(first.getByRole('button', { name: 'Cancel' }))
    await first.unmount()
    now.mockReturnValue(Date.parse('2029-01-01T00:00:00Z'))
    const reopened = await renderCheckout(cache)
    await reopened.findByText('Game purchase')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('refreshes an expired unsubmitted quote and requires a second explicit approval', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-01T00:00:00Z'))
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...SAMPLE_QUOTE, expiresAt: '2028-01-01T00:00:00Z' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...SAMPLE_QUOTE, quoteId: 'fresh_quote' })))
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
    const screen = await renderCheckout()
    await screen.findByText('Game purchase')
    now.mockReturnValue(Date.parse('2029-01-01T00:00:00Z'))
    await fireEvent.press(screen.getByRole('button', { name: 'Approve with Seed Vault' }))
    await screen.findByText('Quote expired. Review the refreshed quote before approving.')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(walletMock.signAndSendSerializedTransaction).not.toHaveBeenCalled()
  })

  it('keeps uncertain submission bound to its original quote across route changes and remounts', async () => {
    params.gameSlug = 'route-game-a'
    const cache = new QueryClient()
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...SAMPLE_QUOTE, quoteId: 'quote_a' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...BUILD, quoteId: 'quote_a' })))
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...SAMPLE_QUOTE, quoteId: 'quote_b' })))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'confirmed', quoteId: 'quote_a', txSignature: 'sig-a' })),
      )
    walletMock.signAndSendSerializedTransaction.mockResolvedValue('sig-a')
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
    const screen = await renderCheckout(cache)
    await screen.findByText('Game purchase')
    await fireEvent.press(screen.getByRole('button', { name: 'Approve with Seed Vault' }))
    await screen.findByText('Network error during checkout. Status may be pending.')
    params.gameSlug = 'route-game-b'
    await screen.rerender(
      <QueryClientProvider client={cache}>
        <Checkout />
      </QueryClientProvider>,
    )
    await screen.findByRole('button', { name: 'Approve with Seed Vault' })
    expect(screen.queryByRole('button', { name: 'Retry confirmation' })).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(4)
    await screen.unmount()
    params.gameSlug = 'route-game-a'
    const restored = await renderCheckout(cache)
    await fireEvent.press(await restored.findByRole('button', { name: 'Retry confirmation' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5))
    expect(JSON.parse(String(fetchMock.mock.calls[4]?.[1]?.body))).toEqual({ quoteId: 'quote_a', txSignature: 'sig-a' })
    expect(walletMock.signAndSendSerializedTransaction).toHaveBeenCalledTimes(1)
  })
})
