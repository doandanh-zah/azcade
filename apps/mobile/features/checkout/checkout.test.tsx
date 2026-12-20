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
  itemTitle: 'Starter Booster Pack',
  gameName: 'Comet Courier',
  currency: 'USDC' as const,
  amount: '1500000',
  devSharePct: 85,
  platformFeePct: 15,
  recipientSummary: 'Orbit Studio (85%) + AZCADE (15%)',
  serializedTransaction: 'AQIDBA==',
}

function renderCheckout() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Checkout />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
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
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: 'confirmed', quoteId: 'quote_123', txSignature: '5TxSigVerified' }), {
          status: 200,
        }),
      )
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
    walletMock.signAndSendSerializedTransaction.mockResolvedValueOnce('5TxSigVerified')

    const screen = await renderCheckout()
    expect(await screen.findByText('Starter Booster Pack')).toBeTruthy()
    expect(screen.getByText('Comet Courier')).toBeTruthy()
    expect(screen.getByText('1.5 USDC')).toBeTruthy()
    expect(screen.getByText('85% Dev / 15% AZCADE')).toBeTruthy()
    expect(screen.getByText('Orbit Studio (85%) + AZCADE (15%)')).toBeTruthy()

    await fireEvent.press(screen.getByRole('button', { name: 'Approve with Seed Vault' }))

    await waitFor(() => expect(Linking.openURL).toHaveBeenCalledTimes(1))
    expect(walletMock.signAndSendSerializedTransaction).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('/v1/checkout/quotes/quote_123/confirm')
    const openedUrl = new URL(vi.mocked(Linking.openURL).mock.calls[0]![0])
    expect(openedUrl.searchParams.get('status')).toBe('confirmed')
    expect(openedUrl.searchParams.get('quoteId')).toBe('quote_123')
    expect(openedUrl.searchParams.get('txSignature')).toBe('5TxSigVerified')
  })

  it('returns cancelled callback when user cancels checkout or rejects Seed Vault signing', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(SAMPLE_QUOTE), { status: 200 }))
    setCheckoutApiClient(createCheckoutApiClient({ apiBaseUrl: DEFAULT_API_BASE, fetch: fetchMock }))
    walletMock.signAndSendSerializedTransaction.mockRejectedValueOnce(new Error('User cancelled request'))

    const screen = await renderCheckout()
    await screen.findByText('Starter Booster Pack')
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
