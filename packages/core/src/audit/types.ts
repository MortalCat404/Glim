import type { AuditEventInput } from '@glim/contracts'

export type JsonValue = NonNullable<AuditEventInput['details']>[string]

type Normalize<Key extends string> =
  Key extends `${infer Head}_${infer Tail}` ? Normalize<`${Head}${Tail}`> :
  Key extends `${infer Head}-${infer Tail}` ? Normalize<`${Head}${Tail}`> :
  Lowercase<Key>

type SensitiveName =
  | 'token' | 'tokenhash' | 'accesstoken' | 'refreshtoken'
  | 'password' | 'passwordhash' | 'passwd' | 'pwd'
  | 'secret' | 'clientsecret' | 'encryptedsecret' | 'apikey'
  | 'authorization' | 'cookie' | 'setcookie' | 'privatekey' | 'encryptionkey'
  | 'credential' | 'credentials' | 'bearer' | 'sessionid'
  | `${'invite' | 'reset'}${'path' | 'url' | 'link'}` | 'signature'

// A homomorphic mapped type also checks array and tuple elements, retaining
// their shape. Stop at the contract's recursive JsonValue for parsed events,
// where key names are no longer known and only runtime redaction can check them.
export type SafeAuditDetails<T> =
  [JsonValue] extends [T] ? T :
  T extends object ? {
    [K in keyof T]: K extends string
      ? Normalize<K> extends SensitiveName ? never : SafeAuditDetails<T[K]>
      : SafeAuditDetails<T[K]>
  } : T

export type SafeAuditEventInput<D extends Record<string, unknown> = Record<string, never>> =
  AuditEventInput & { details?: (D & SafeAuditDetails<D>) | undefined }
