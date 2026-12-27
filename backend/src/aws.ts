// Signed requests to AWS services that don't need a whole client library of their own.
import { createHash, createHmac } from 'node:crypto';
import { defaultProvider } from '@aws-sdk/credential-provider-node';
import { SignatureV4 } from '@smithy/signature-v4';

type Bytes = string | ArrayBuffer | ArrayBufferView;
const bytes = (d: Bytes) => typeof d === 'string' ? Buffer.from(d) : ArrayBuffer.isView(d) ? Buffer.from(d.buffer, d.byteOffset, d.byteLength) : Buffer.from(d);
class Sha256 {
  readonly #secret: Bytes | undefined;
  #hash;
  constructor(secret?: Bytes) { this.#secret = secret; this.#hash = this.#fresh(); }
  #fresh() { return this.#secret === undefined ? createHash('sha256') : createHmac('sha256', bytes(this.#secret)); }
  update(data: Bytes) { this.#hash.update(bytes(data)); }
  async digest() { return new Uint8Array(this.#hash.digest()); }
  reset() { this.#hash = this.#fresh(); }
}

export interface AwsRequest { service: string; region: string; host: string; method: 'GET' | 'POST'; path: string; body?: string; type?: string }
export type AwsCall = (request: AwsRequest) => Promise<{ status: number; text: string }>;

const credentials = defaultProvider();
export const awsCall: AwsCall = async ({ service, region, host, method, path, body, type = 'application/json' }) => {
  const signer = new SignatureV4({ service, region, credentials, sha256: Sha256 });
  const signed = await signer.sign({
    method, protocol: 'https:', hostname: host, path, query: {}, headers: { host, ...(body === undefined ? {} : { 'content-type': type }) }, body,
  });
  const { host: _, ...headers } = signed.headers;
  const res = await fetch(`https://${host}${path}`, { method, headers, ...(body === undefined ? {} : { body }), redirect: 'error', signal: AbortSignal.timeout(30_000) });
  return { status: res.status, text: await res.text() };
};
