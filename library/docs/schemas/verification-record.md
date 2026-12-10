# Verification record v1

A verification record is a signed statement that a registry reviewed one exact version of
a resource. Authors cannot issue one. The trust model is
[ADR-0011](../../../.map/decisions/0011-verification-trust-model.md).

Machine contract:
[`verification-record.schema.json`](../../schemas/verification-record.schema.json).

| Field | Meaning |
|---|---|
| `ref`, `version`, `integrity` | The resource version and the digest of its content. |
| `policyVersion` | The verification policy that was applied. |
| `checks` | Every check with `status`, `method` (`automated` or `human`), and an optional `detail`. A result that needed review also has `acknowledged`. |
| `decision` | Always `approved`. Rejected versions get no record. |
| `reviewedAt`, `reviewer`, `registry` | Who approved it, when, and where. |
| `keyId` | The Ed25519 public key, as `ed25519:<base64url>`. |
| `signature` | Base64url signature over the record without `signature`, as JSON with sorted keys. |

All fields are required except where noted.

## How clients use it

A version is shown as verified only when all of these hold:

1. `keyId` is in the user's `registry.trustedKeys` or `MAP_TRUSTED_KEYS`.
2. The signature is valid.
3. `ref`, `version`, and `integrity` match the content.
4. The version is not revoked.

Otherwise it is shown as not verified, invalid, or revoked. Invalid and revoked versions
are not installed.

## Example

See [`signed.json`](../../schemas/fixtures/verification-record/valid/signed.json). The
fixture shows the shape only; its signature is a placeholder. Invalid fixtures cover an
unsigned record, a rejected decision, an empty check list, and a missing version.

## Compatibility

New in this release.
