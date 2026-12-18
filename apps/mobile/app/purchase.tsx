import { Redirect } from 'expo-router'

/** Paid purchases are deferred to Phase 2 (Decision 0011). Redirect safely to Home in Lean v1. */
export default function Purchase() {
  return <Redirect href="/home" />
}
