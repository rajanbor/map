/** Prints a new Ed25519 signing key. The public key goes to stderr. */

import { generateSigningKey } from "@missing-ai-patterns/core";

const { privateKeyPem, keyId } = generateSigningKey();
process.stdout.write(privateKeyPem);
process.stderr.write(`Public key for registry.trustedKeys: ${keyId}\n`);
