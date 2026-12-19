import { Redirect } from 'expo-router'

/** Canvas is deferred to Phase 3 (Decision 0011). Redirect safely to Home in Lean v1. */
export default function CanvasScreen() {
  return <Redirect href="/home" />
}
