import { secp256k1 } from '@noble/curves/secp256k1'
import { keccak_256 } from '@noble/hashes/sha3'

const CURVE_N = secp256k1.CURVE.n

export interface StealthIdentity {
  readonly spendingPrivHex: string
  readonly viewingPrivHex: string
  readonly spendingPubHex: string // 33 bytes compressed hex with 0x
  readonly viewingPubHex: string // 33 bytes compressed hex with 0x
  readonly metaAddressHex: string // 66 bytes hex with 0x
  readonly metaAddressUri: string // st:bnb:0x...
}

export interface DerivedStealthTarget {
  readonly ephemeralPrivHex: string
  readonly ephemeralPubHex: string // 33 bytes compressed 0x...
  readonly viewTag: number // 0..255
  readonly sharedSecretHashHex: string
  readonly stealthAddress: string // checksummed 0x...
  readonly secretSaltHex: string // 32 bytes random salt for Vault commitment
}

export interface ShieldedNote {
  readonly version: 'stealthroute-bnb-v1'
  readonly chainId: number
  readonly stealthAddress: string
  readonly ephemeralPubHex: string
  readonly viewTag: number
  readonly secretSaltHex: string
  readonly amountWei: string
  readonly commitmentHex: string
  readonly createdAtUtc: string
}

function bytesToHex(bytes: Uint8Array, withPrefix = true): string {
  let out = withPrefix ? '0x' : ''
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0')
  }
  return out
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex
  const out = new Uint8Array(clean.length / 2)
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function randomNonZeroScalar(): Uint8Array {
  while (true) {
    const buf = crypto.getRandomValues(new Uint8Array(32))
    const val = BigInt(bytesToHex(buf))
    if (val > 0n && val < CURVE_N) return buf
  }
}

export function toChecksumAddress(addressLower: string): string {
  const clean = addressLower.toLowerCase().replace(/^0x/, '')
  const hash = bytesToHex(keccak_256(new TextEncoder().encode(clean)), false)
  let out = '0x'
  for (let i = 0; i < 40; i++) {
    out += parseInt(hash[i], 16) >= 8 ? clean[i].toUpperCase() : clean[i]
  }
  return out
}

export function pubkeyToAddress(uncompressedOrCompressed: Uint8Array): string {
  const pt = secp256k1.ProjectivePoint.fromHex(uncompressedOrCompressed)
  const uncompressed = pt.toRawBytes(false) // 65 bytes (0x04 + X + Y)
  const hash = keccak_256(uncompressed.slice(1))
  return toChecksumAddress(bytesToHex(hash.slice(12)))
}

export function generateStealthIdentity(): StealthIdentity {
  const kSpend = randomNonZeroScalar()
  const kView = randomNonZeroScalar()
  const pSpend = secp256k1.getPublicKey(kSpend, true)
  const pView = secp256k1.getPublicKey(kView, true)
  const metaHex = '0x' + bytesToHex(pSpend, false) + bytesToHex(pView, false)

  return {
    spendingPrivHex: bytesToHex(kSpend),
    viewingPrivHex: bytesToHex(kView),
    spendingPubHex: bytesToHex(pSpend),
    viewingPubHex: bytesToHex(pView),
    metaAddressHex: metaHex,
    metaAddressUri: `st:bnb:${metaHex}`
  }
}

export function deriveStealthAddress(metaAddressHex: string): DerivedStealthTarget {
  const clean = metaAddressHex.replace(/^st:bnb:/i, '').replace(/^0x/i, '')
  if (clean.length !== 132) {
    throw new Error('Stealth meta-address must be 66 bytes (compressed spending + viewing pubkeys).')
  }
  const pSpend = hexToBytes(clean.slice(0, 66))
  const pView = hexToBytes(clean.slice(66, 132))

  const r = randomNonZeroScalar()
  const ephPub = secp256k1.getPublicKey(r, true)

  // Shared ECDH point S = r * P_view (33-byte compressed)
  const sharedPoint = secp256k1.getSharedSecret(r, pView, true)
  const sHash = keccak_256(sharedPoint)
  const viewTag = sHash[0]
  const tweakScalar = BigInt(bytesToHex(sHash)) % CURVE_N
  if (tweakScalar === 0n) {
    return deriveStealthAddress(metaAddressHex)
  }

  const spendPt = secp256k1.ProjectivePoint.fromHex(pSpend)
  const tweakPt = secp256k1.ProjectivePoint.BASE.multiply(tweakScalar)
  const stealthPt = spendPt.add(tweakPt)
  const stealthAddress = pubkeyToAddress(stealthPt.toRawBytes(false))
  const secretSalt = crypto.getRandomValues(new Uint8Array(32))

  return {
    ephemeralPrivHex: bytesToHex(r),
    ephemeralPubHex: bytesToHex(ephPub),
    viewTag,
    sharedSecretHashHex: bytesToHex(sHash),
    stealthAddress,
    secretSaltHex: bytesToHex(secretSalt)
  }
}

/**
 * Receiver-side EIP-5564 check & private key recovery:
 * Checks viewTag in O(1), then recovers k_stealth = (k_spend + keccak256(k_view * R)) mod n.
 */
export function recoverStealthPrivateKey(params: {
  readonly spendingPrivHex: string
  readonly viewingPrivHex: string
  readonly ephemeralPubHex: string
  readonly expectedViewTag: number
}): { readonly matched: boolean; readonly stealthPrivHex: string | null; readonly recoveredAddress: string | null } {
  const kView = hexToBytes(params.viewingPrivHex)
  const rPub = hexToBytes(params.ephemeralPubHex)
  const sharedPoint = secp256k1.getSharedSecret(kView, rPub, true)
  const sHash = keccak_256(sharedPoint)
  if (sHash[0] !== params.expectedViewTag) {
    return { matched: false, stealthPrivHex: null, recoveredAddress: null }
  }

  const kSpend = BigInt(params.spendingPrivHex)
  const tweak = BigInt(bytesToHex(sHash)) % CURVE_N
  const kStealth = (kSpend + tweak) % CURVE_N
  const kStealthHex = '0x' + kStealth.toString(16).padStart(64, '0')
  const pub = secp256k1.getPublicKey(hexToBytes(kStealthHex), false)
  const recoveredAddress = pubkeyToAddress(pub)

  return {
    matched: true,
    stealthPrivHex: kStealthHex,
    recoveredAddress
  }
}

/**
 * Matches Solidity: keccak256(abi.encodePacked(address stealthRecipient, bytes32 secretSalt, uint256 amount, uint256 chainId))
 */
export function computeVaultCommitment(params: {
  readonly stealthRecipient: string
  readonly secretSaltHex: string
  readonly amountWei: bigint
  readonly chainId: number
}): string {
  const addrBytes = hexToBytes(params.stealthRecipient.toLowerCase())
  const saltBytes = hexToBytes(params.secretSaltHex)
  const amtHex = params.amountWei.toString(16).padStart(64, '0')
  const cidHex = BigInt(params.chainId).toString(16).padStart(64, '0')
  const amtBytes = hexToBytes(amtHex)
  const cidBytes = hexToBytes(cidHex)

  const packed = new Uint8Array(20 + 32 + 32 + 32)
  packed.set(addrBytes, 0)
  packed.set(saltBytes, 20)
  packed.set(amtBytes, 52)
  packed.set(cidBytes, 84)

  return bytesToHex(keccak_256(packed))
}
