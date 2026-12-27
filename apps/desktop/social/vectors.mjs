import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import {
  identityFromSeed, createRecoveryCode, sealSeedForRecovery, sealConversationKey, openConversationKey,
  encryptMessage, decryptMessage, encryptCallSignal, decryptCallSignal,
  linkCheckCode, sealDeviceSeed, openDeviceSeed, sealSeedForLink, openLinkSeed, openRecoverySeed,
} from '../../../packages/core/src/social/crypto.ts'
import { messageBodySchema, callSignalSchema } from '../../../packages/core/src/social/schemas.ts'

const message = { conversationId: 'room', epoch: 3, senderId: 'a', messageId: 'msg' }
const call = {
  conversationId: 'room', epoch: 3, callId: 'ring',
  fromUserId: 'a', fromDeviceId: 'one', toUserId: 'b',
}
const context = (a, b) => ({
  conversationId: 'room', epoch: 3, senderId: 'a', senderPublicKey: a.publicKey,
  recipientId: 'b', recipientPublicKey: b.publicKey,
})

if (process.argv[2] === 'generate') {
  const key = randomBytes(32)
  const a = identityFromSeed(randomBytes(32))
  const b = identityFromSeed(randomBytes(32))
  const code = createRecoveryCode(randomBytes)
  const recovery = sealSeedForRecovery(b.seed, code, "b", randomBytes)
  const envelope = sealConversationKey(key, a.privateKey, context(a,b), randomBytes)
  const values = [
    { v: 1, text: 'Morning · नमस्ते' },
    { type: 'media', audio: true, video: false, n: 1, toDeviceId: 'two' },
  ]
  const packets = [
    encryptMessage(key, values[0], message, randomBytes),
    encryptCallSignal(key, values[1], call, randomBytes),
  ]
  writeFileSync('input.json', JSON.stringify({
    a: a.seed.toString('base64url'), b: b.seed.toString('base64url'),
    digits: linkCheckCode(a.publicKey, b.publicKey, 'b'),
    device: sealDeviceSeed(b.seed, a.publicKey, 'request', 'b', randomBytes),
    box: sealSeedForLink(b.seed, a.publicKey, 'b', randomBytes),
    code, recovery, envelope, key: key.toString('base64url'), values, packets,
  }), { mode: 0o600 })
} else {
  const input = JSON.parse(readFileSync('input.json'))
  const key = Buffer.from(input.key, 'base64url')
  const [text, signal, envelope, box, code, recovery] = JSON.parse(readFileSync('output.json'))
  const a = identityFromSeed(Buffer.from(input.a, 'base64url'))
  const b = identityFromSeed(Buffer.from(input.b, 'base64url'))
  if (!Buffer.from(b.seed).equals(openDeviceSeed(input.device, a, 'request', 'b', b.publicKey))) {
    throw Error('Computer sign-in mismatch')
  }
  if (!Buffer.from(b.seed).equals(openLinkSeed(box, a, b.publicKey, 'b')) ||
      !Buffer.from(b.seed).equals(openRecoverySeed(recovery, code, 'b'))) {
    throw Error('Device verification failed')
  }
  if (!key.equals(openConversationKey(envelope, b.privateKey, context(a,b)))) {
    throw Error('Envelope mismatch')
  }
  const values = [decryptMessage(key,text,message), decryptCallSignal(key,signal,call)]
  if (!messageBodySchema.safeParse(values[0]).success ||
      !callSignalSchema.safeParse(values[1]).success ||
      !isDeepStrictEqual(input.values, values)) {
    throw Error('Cross-client mismatch')
  }
}
