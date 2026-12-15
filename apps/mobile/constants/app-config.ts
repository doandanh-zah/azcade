import { DappIdentity } from '@solana-mobile/seeker-connect-react-native'
import { createSolanaDevnet, SolanaCluster } from '@wallet-ui/react-native-kit'

export class AppConfig {
  // Devnet only until the maintainer approves mainnet in writing (AGENTS.md 1.2, docs/ENVIRONMENTS.md).
  static cluster: SolanaCluster = createSolanaDevnet({ url: 'https://api.devnet.solana.com' })
  // [TBD: real dApp identity URI] Wallets show this on approval. Replace before any dApp Store build.
  static identity: DappIdentity = { name: 'Azcade Lobby', uri: 'https://azcade.example.com' }
}
