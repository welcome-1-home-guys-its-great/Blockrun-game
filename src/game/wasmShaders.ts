// Real compiled WebAssembly lighting & shader uniform kernel loaded exclusively when Shaders are enabled & refreshed.

export interface WasmShaderFrame {
  sunBoost: number;
  shaftStrength: number;
  exposure: number;
  waterWave: number;
  lightPulse: number;
}

export interface WasmShaderKernel {
  readonly isWasmReady: () => boolean;
  computeFrame(time: number, warmth: number, out: WasmShaderFrame): void;
  dispose(): void;
}

function uleb(n: number): number[] {
  const out: number[] = [];
  let v = n >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function section(id: number, payload: number[]): number[] {
  return [id, ...uleb(payload.length), ...payload];
}

function strBytes(s: string): number[] {
  const enc = new TextEncoder().encode(s);
  return [...uleb(enc.length), ...Array.from(enc)];
}

function f32Bytes(value: number): number[] {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setFloat32(0, value, true);
  return [0x43, ...Array.from(new Uint8Array(buf))];
}

function buildShaderWasmModule(): Uint8Array {
  // Signature 0: (param f32 f32 i32) -> ()
  // param 0 = time, param 1 = warmth (0..1), param 2 = outPtr (byte offset in linear memory)
  const typeSection = section(1, [
    0x01, // 1 type
    0x60, 0x03, 0x7d, 0x7d, 0x7f, 0x00,
  ]);

  const funcSection = section(3, [
    0x01, // 1 function
    0x00, // type index 0
  ]);

  const memSection = section(5, [
    0x01, // 1 memory
    0x00, 0x01, // min 1 page (64 KiB)
  ]);

  const exportSection = section(7, [
    0x02, // 2 exports
    ...strBytes('memory'), 0x02, 0x00,
    ...strBytes('computeShaderFrame'), 0x00, 0x00,
  ]);

  // Triangle wave in [0, 1]: 1.0 - 2.0 * abs(frac(time * freq) - 0.5)
  const triWave01 = (freq: number): number[] => [
    ...f32Bytes(1.0),
    0x20, 0x00, ...f32Bytes(freq), 0x94,
    0x20, 0x00, ...f32Bytes(freq), 0x94, 0x8e,
    0x93,
    ...f32Bytes(0.5), 0x93,
    0x8b,
    ...f32Bytes(2.0), 0x94,
    0x93,
  ];

  const funcBody: number[] = [
    0x00, // 0 extra local groups

    // outPtr[0] = sunBoost = 1.15 + warmth * 0.14 + triWave01(0.08) * 0.05
    0x20, 0x02,
    ...f32Bytes(1.15),
    0x20, 0x01, ...f32Bytes(0.14), 0x94, 0x92,
    ...triWave01(0.08), ...f32Bytes(0.05), 0x94, 0x92,
    0x38, 0x02, 0x00,

    // outPtr[4] = shaftStrength = 0.24 + warmth * 0.12 + triWave01(0.12) * 0.04
    0x20, 0x02,
    ...f32Bytes(0.24),
    0x20, 0x01, ...f32Bytes(0.12), 0x94, 0x92,
    ...triWave01(0.12), ...f32Bytes(0.04), 0x94, 0x92,
    0x38, 0x02, 0x04,

    // outPtr[8] = exposure = 0.96 + warmth * 0.03 + triWave01(0.06) * 0.015
    0x20, 0x02,
    ...f32Bytes(0.96),
    0x20, 0x01, ...f32Bytes(0.03), 0x94, 0x92,
    ...triWave01(0.06), ...f32Bytes(0.015), 0x94, 0x92,
    0x38, 0x02, 0x08,

    // outPtr[12] = waterWave = (triWave01(0.55) - 0.5) * 2.0
    0x20, 0x02,
    ...triWave01(0.55), ...f32Bytes(0.5), 0x93, ...f32Bytes(2.0), 0x94,
    0x38, 0x02, 0x0c,

    // outPtr[16] = lightPulse = 0.94 + triWave01(0.95) * 0.12
    0x20, 0x02,
    ...f32Bytes(0.94),
    ...triWave01(0.95), ...f32Bytes(0.12), 0x94, 0x92,
    0x38, 0x02, 0x10,

    0x0b, // end
  ];

  const codeSection = section(10, [
    0x01, // 1 body
    ...uleb(funcBody.length),
    ...funcBody,
  ]);

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, // "\0asm"
    0x01, 0x00, 0x00, 0x00, // version 1
    ...typeSection,
    ...funcSection,
    ...memSection,
    ...exportSection,
    ...codeSection,
  ]);
}

export function createWasmShaderKernel(): WasmShaderKernel {
  let wasmReady = false;
  let memView: Float32Array | null = null;
  let computeFn: ((time: number, warmth: number, outPtr: number) => void) | null = null;
  let disposed = false;

  const bytes = buildShaderWasmModule();
  if (typeof WebAssembly !== 'undefined') {
    WebAssembly.instantiate(bytes)
      .then((result) => {
        if (disposed) return;
        const exp = result.instance.exports as {
          memory?: WebAssembly.Memory;
          computeShaderFrame?: (t: number, w: number, p: number) => void;
        };
        if (exp.memory && exp.computeShaderFrame) {
          memView = new Float32Array(exp.memory.buffer);
          computeFn = exp.computeShaderFrame;
          wasmReady = true;
        }
      })
      .catch(() => {
        wasmReady = false;
      });
  }

  return {
    isWasmReady: () => wasmReady,
    computeFrame(time: number, warmth: number, out: WasmShaderFrame) {
      if (wasmReady && computeFn && memView) {
        computeFn(time, warmth, 0);
        out.sunBoost = memView[0];
        out.shaftStrength = memView[1];
        out.exposure = memView[2];
        out.waterWave = memView[3];
        out.lightPulse = memView[4];
        return;
      }
      out.sunBoost = 1.15 + warmth * 0.14;
      out.shaftStrength = 0.24 + warmth * 0.12;
      out.exposure = 0.96 + warmth * 0.03;
      out.waterWave = Math.sin(time * 2.1);
      out.lightPulse = 1.0;
    },
    dispose() {
      disposed = true;
      memView = null;
      computeFn = null;
      wasmReady = false;
    },
  };
}
