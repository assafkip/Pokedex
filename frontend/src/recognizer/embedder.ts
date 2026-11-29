/** Runs the image encoder on the device and turns a straightened card into fingerprints. */

import * as ort from "onnxruntime-web/wasm";

import { cropFraction, resizeBicubic } from "@/recognizer/resample";
import { normalise, type IndexManifest } from "@/recognizer/search";

export interface CardFingerprints {
  /** Fingerprint of the whole card. */
  full: Float32Array;
  /** Fingerprint of the artwork window. */
  art: Float32Array;
}

export class Embedder {
  private constructor(
    private readonly session: ort.InferenceSession,
    private readonly manifest: IndexManifest,
  ) {}

  /**
   * Load the encoder.
   *
   * @param model The ONNX model bytes or a URL to them.
   * @param manifest The index manifest (carries the preprocessing to mirror).
   * @param wasmPath Directory the ONNX Runtime `.wasm` files are served from.
   */
  static async load(
    model: ArrayBuffer | string,
    manifest: IndexManifest,
    wasmPath?: string,
  ): Promise<Embedder> {
    if (manifest.fingerprint_format !== "int8") {
      throw new Error("This card data is in an older format. Update the card data.");
    }
    if (manifest.resample !== "pil-bicubic") {
      throw new Error(`index built with unsupported resampling: ${manifest.resample}`);
    }
    if (wasmPath) ort.env.wasm.wasmPaths = wasmPath;
    // WebViews cannot be cross-origin isolated, so threads are unavailable.
    ort.env.wasm.numThreads = 1;
    const source = typeof model === "string" ? model : new Uint8Array(model);
    const session = await ort.InferenceSession.create(source as never, {
      executionProviders: ["wasm"],
    });
    return new Embedder(session, manifest);
  }

  /** Encode interleaved RGB pixels of any size into one unit-length fingerprint. */
  async embedRgb(rgb: Uint8Array, width: number, height: number): Promise<Float32Array> {
    const size = this.manifest.input_size;
    const small = resizeBicubic(rgb, width, height, 3, size, size);
    const plane = size * size;
    const input = new Float32Array(3 * plane);
    const { mean, std } = this.manifest;
    for (let i = 0; i < plane; i++) {
      for (let c = 0; c < 3; c++) input[c * plane + i] = (small[i * 3 + c] / 255 - mean[c]) / std[c];
    }
    const feeds = { [this.session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, size, size]) };
    const output = (await this.session.run(feeds))[this.session.outputNames[0]];
    return normalise(Float32Array.from(output.data as Float32Array));
  }

  /**
   * Fingerprint a straightened card.
   *
   * @param rgb Interleaved RGB pixels of the card at the index's card size.
   * @param width Card width in pixels.
   * @param height Card height in pixels.
   */
  async fingerprints(rgb: Uint8Array, width: number, height: number): Promise<CardFingerprints> {
    const art = cropFraction(rgb, width, height, this.manifest.artwork_box);
    return {
      full: await this.embedRgb(rgb, width, height),
      art: await this.embedRgb(art.data, art.width, art.height),
    };
  }
}
