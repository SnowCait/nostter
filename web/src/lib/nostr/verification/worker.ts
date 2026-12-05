import { startVerificationServiceHost } from '@rx-nostr/crypto';
import { initSync, verify } from '@nostter/nostr-verify';
import wasmDataUrl from '@nostter/nostr-verify/nostr_verify_bg.wasm?url&inline';

const wasmBytes = Uint8Array.from(atob(wasmDataUrl.split(',')[1]), (char) => char.charCodeAt(0));

initSync({ module: wasmBytes });

startVerificationServiceHost(async (event) => verify(event));
