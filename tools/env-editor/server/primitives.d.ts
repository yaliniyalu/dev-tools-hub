declare module '@dotenvx/primitives' {
  export function encrypt(publicKey: string, value: string): string
  export function decrypt(privateKey: string, value: string): string
  export function derive(privateKey: string): string
  export function keypair(privateKey?: string): { privateKey: string; publicKey: string }
  export function scan(
    src: string,
    options?: Record<string, unknown>,
    transform?: (entry: { name: string; value: string; quote?: string; comment?: string }) => string,
  ): {
    parsed: Record<string, string[]>
    comments?: Record<string, Array<string | null | undefined>>
  }
  export function upsert(src: string, key: string, value: string | string[]): string
  export function remove(src: string, key: string): string
  export function publickeys(src: string): string[]
  export function sealed(src: string): boolean
  export function encrypted(value: string): boolean
}
