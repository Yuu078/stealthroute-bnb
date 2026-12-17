import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeVaultCommitment,
  deriveStealthAddress,
  generateStealthIdentity,
  recoverStealthPrivateKey
} from '../src/lib/stealthCrypto.ts'
import { assessCorrelationRisk } from '../src/lib/privacyGuard.ts'
import { encodeDepositShieldedCalldata, functionSelector } from '../src/lib/bscRpc.ts'

test('EIP-5564 ECDH stealth address derivation and receiver key recovery round-trip cleanly', () => {
  const identity = generateStealthIdentity()
  assert.ok(identity.metaAddressUri.startsWith('st:bnb:0x'))
  assert.equal(identity.metaAddressHex.length, 2 + 132) // 66 bytes compressed spending + viewing pubkeys

  const derived = deriveStealthAddress(identity.metaAddressUri)
  assert.match(derived.stealthAddress, /^0x[0-9a-fA-F]{40}$/)

  const recovered = recoverStealthPrivateKey({
    spendingPrivHex: identity.spendingPrivHex,
    viewingPrivHex: identity.viewingPrivHex,
    ephemeralPubHex: derived.ephemeralPubHex,
    expectedViewTag: derived.viewTag
  })
  assert.equal(recovered.matched, true)
  assert.equal(recovered.recoveredAddress, derived.stealthAddress)

  // Mismatched viewTag rejects in O(1)
  const mismatch = recoverStealthPrivateKey({
    spendingPrivHex: identity.spendingPrivHex,
    viewingPrivHex: identity.viewingPrivHex,
    ephemeralPubHex: derived.ephemeralPubHex,
    expectedViewTag: (derived.viewTag + 1) & 0xff
  })
  assert.equal(mismatch.matched, false)
  assert.equal(mismatch.recoveredAddress, null)
})

test('Vault commitment hash binds stealthRecipient, secretSalt, amountWei, and chainId deterministically', () => {
  const recipient = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F'
  const salt = '0x' + '11'.repeat(32)
  const cMainnet = computeVaultCommitment({
    stealthRecipient: recipient,
    secretSaltHex: salt,
    amountWei: 1000000000000000000n,
    chainId: 56
  })
  const cTestnet = computeVaultCommitment({
    stealthRecipient: recipient,
    secretSaltHex: salt,
    amountWei: 1000000000000000000n,
    chainId: 97
  })
  assert.match(cMainnet, /^0x[0-9a-f]{64}$/)
  assert.notEqual(cMainnet, cTestnet)
})

test('BSC 3s correlation guard reduces risk and conserves exact tranche sum', () => {
  const res = assessCorrelationRisk({
    totalBnbAmount: 1.84739,
    settlementWindowMinutes: 30,
    reuseAddress: false,
    splitCount: 4
  })
  assert.ok(res.mitigatedRiskScore < res.baselineRiskScore)
  assert.equal(res.tranches.length, 4)
  const sum = res.tranches.reduce((acc, t) => acc + t.amountBnb, 0)
  assert.ok(Math.abs(sum - 1.84739) < 1e-5)
})

test('depositShielded ABI calldata encoding places valid selector and offsets', () => {
  const calldata = encodeDepositShieldedCalldata({
    commitmentHex: '0x' + 'aa'.repeat(32),
    stealthTarget: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
    ephemeralPubHex: '0x' + '02'.repeat(33),
    metadataHex: '0x42'
  })
  const expectedSel = functionSelector('depositShielded(bytes32,address,bytes,bytes)')
  assert.ok(calldata.startsWith(expectedSel))
  assert.ok(calldata.length > 2 + 4 * 64)
})
