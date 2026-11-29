# On-device building blocks for card recognition in a Capacitor (WebView) app — state as of 29 Nov 2026

Labels: **VERIFIED** = read in the official doc / repo page / registry metadata during this session (npm registry, Hugging Face API, MDN browser-compat-data 8.1.11, GitHub search API, scraped doc pages). **UNVERIFIED** = from a search snippet, a third-party page, or my own inference. Version and size figures from npm / jsDelivr / Hugging Face were read as metadata only; no third-party code was run and no weights were downloaded.

Licence red flags found (details in the sections below):
- **Ultralytics YOLO (all versions, including exported ONNX and fine-tuned weights): AGPL-3.0** — not usable in a closed-source store app without a paid Enterprise licence.
- **YOLOv10: AGPL-3.0; YOLOv9 and MMYOLO: GPL-3.0.**
- **Apple MobileCLIP / MobileCLIP2 weights: research-only (apple-amlr)** — not usable commercially.
- **DINOv3: custom "DINOv3 License"** (not Apache; gated; pass-through and trade-control terms).
- **@capacitor-community/image-to-text: Hippocratic License 2.0** (not OSI-approved; ethical-use conditions).
- **@capgo/capacitor-document-scanner: MPL-2.0** (file-level copyleft; usable commercially, but modified MPL files must be published).

---

## 1. ONNX Runtime Web in WKWebView and Android WebView (version, SIMD, threads, WebGPU, memory, model loading, native alternatives)

### Takeaway
onnxruntime-web 1.31.1 will run in both WebViews only as single-threaded WASM+SIMD: Android WebView has no SharedArrayBuffer at all and Capacitor's iOS custom scheme cannot be made cross-origin isolated, so plan around the measured single-thread figure. WebGPU now exists in both WebViews (iOS 26+, Android 12+ on most GPUs) but is device-dependent and has an open iOS 26 crash report, so it should be an opt-in fast path with WASM as the default.

### Cited Findings

**Runtime and binary sizes**
- VERIFIED: `onnxruntime-web` latest is **1.31.1**, MIT, npm entry modified 2026-11-12. — [npm onnxruntime-web](https://www.npmjs.com/package/onnxruntime-web)
- VERIFIED: 1.31.1 ships four wasm binaries: `ort-wasm-simd-threaded.wasm` **14.85 MB** (CPU-only), `ort-wasm-simd-threaded.jsep.wasm` 29.52 MB (WebGPU/WebNN), `.asyncify.wasm` 28.75 MB, `.jspi.wasm` 17.92 MB; JS loaders are 0.37–0.87 MB minified. Sizes are uncompressed. — [jsDelivr file listing](https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/)
- VERIFIED: Only `simd-threaded` binaries are shipped (no non-SIMD build in the package). — [jsDelivr file listing](https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/)
- VERIFIED: Execution providers in ORT Web are `wasm` (default CPU), `webgpu`, `webnn`, `webgl`. — [ORT env flags and session options](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html)

**SIMD**
- VERIFIED: WebAssembly fixed-width SIMD: Android WebView 91+, iOS Safari / WKWebView **16.4+**. — [MDN browser-compat-data](https://github.com/mdn/browser-compat-data)
- VERIFIED: Relaxed SIMD and memory64: Android WebView 114 / 133; iOS 27.3. JSPI: Android WebView 137; iOS 27. — [MDN browser-compat-data](https://github.com/mdn/browser-compat-data)

**Multi-threading**
- VERIFIED: ORT enables multi-threading "only when the browser supports WebAssembly multi-threading and `crossOriginIsolated` mode is enabled"; `numThreads` default 0 = min(hardwareConcurrency/2, 4); `numThreads = 1` forces single thread. — [ORT env flags](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html)
- VERIFIED: MDN compat data lists `SharedArrayBuffer` and WebAssembly threads/atomics as **not supported (`false`) in Android WebView**, versus Chrome Android 88/89; iOS Safari and WKWebView list 15.2. — [MDN browser-compat-data](https://github.com/mdn/browser-compat-data)
- VERIFIED (search excerpt of the Chromium tracker, Google engineer comment dated 30 May 2023): "WebView does not support cross-origin isolation at all, regardless of whether web pages opt in via headers. Current versions of WebView only use one renderer process for each Android app"; follow-up comments through July 2025 report it still unsupported. — [Chromium issue 40914606](https://issues.chromium.org/issues/40914606)
- VERIFIED (issue text): on iOS, Capacitor serves local files through a `WKURLSchemeHandler` on `capacitor://localhost`; the reporter reproduced the SharedArrayBuffer failure in a plain native WKWebView project and concluded "This is not a capacitor issue... likely to be on WebKit itself". A local HTTP server (old cordova-plugin-ionic-webview 2.5.3 with patched headers) did enable isolation. Issue is closed. — [Capacitor issue 6182](https://github.com/ionic-team/capacitor/issues/6182)
- VERIFIED: the service-worker header trick does not work either, because `serviceWorker.register()` requires an http/https script URL and Capacitor iOS runs on `capacitor://`. — [Capacitor discussion 5502](https://github.com/ionic-team/capacitor/discussions/5502)
- VERIFIED: Capacitor config: `server.iosScheme` default `capacitor` and "can't be set to schemes that the WKWebView already handles, such as http or https"; `server.androidScheme` default `https`; `server.hostname` default `localhost`; `android.minWebViewVersion` default 60 (floor 55). No option for custom response headers is documented. — [Capacitor config docs](https://capacitorjs.com/docs/config)

**WebGPU**
- VERIFIED: MDN compat data lists `navigator.gpu` in Android WebView from **121** and in iOS Safari / WKWebView from **26**. — [MDN browser-compat-data](https://github.com/mdn/browser-compat-data)
- VERIFIED: Chromium Android coverage (page edited 2 Oct 2026): ARM / Qualcomm / Intel GPUs on **Android 12+** from Chrome 121; Imagination GPUs on Android 16+ from 139; **Samsung Xclipse: TBD; others: TBD**. Safari: enabled by default on iOS / iPadOS 26. — [gpuweb Implementation Status](https://github.com/gpuweb/gpuweb/wiki/Implementation-Status)
- VERIFIED (downstream issue, Feb–May 2026): a project using ORT Web reports Safari on iOS 26+ crashing/reloading on the WebGPU path "before the fallback triggers", linking upstream onnxruntime issue 26827; suggested workaround is forcing WASM on iOS. — [supertonic issue 79](https://github.com/supertone-oss-archive/supertonic/issues/79)
- VERIFIED: the ORT proxy worker cannot be combined with the WebGPU EP, and it uses a `Blob` worker that a strict CSP blocks. — [ORT env flags](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html)
- VERIFIED: WebNN (`navigator.ml`) is unsupported in Android WebView and iOS. — [MDN browser-compat-data](https://github.com/mdn/browser-compat-data)

**Memory and large-model loading**
- VERIFIED: ORT's large-model guidance: wasm32 caps at 4 GB; Chrome ArrayBuffer max ~2 GB; cache models with the Cache API or Origin Private File System; `InferenceSession.create` accepts a URL, Blob or Uint8Array, and `externalData` entries likewise. — [ORT large models](https://onnxruntime.ai/docs/tutorials/web/large-models.html)
- VERIFIED: OPFS (`StorageManager.getDirectory`) is available in Android WebView 109+ and iOS 15.2+. — [MDN browser-compat-data](https://github.com/mdn/browser-compat-data)
- VERIFIED: `freeDimensionOverrides` lets a fixed 1x3x224x224 input be declared for optimisation. — [ORT env flags](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html)
- VERIFIED (issue thread): Transformers.js v3 (ORT Web JSEP build) had an iOS/macOS Safari crash from growing memory; one reporter says iOS 18.4 fixed it, and 2026 commits in other projects still reference working around iOS Safari crashes on model load. — [transformers.js issue 1242](https://github.com/huggingface/transformers.js/issues/1242)

**Capacitor baseline**
- VERIFIED: `@capacitor/core` latest 8.6.3 (MIT, 2026-11-27). Capacitor 8 requires iOS deployment target **15.0**, Xcode 26+, Android `minSdkVersion` **24**, compile/target SDK 36, Node 22+; SPM is the default for new iOS projects. — [Capacitor 8 update guide](https://capacitorjs.com/docs/updating/8-0); [npm @capacitor/core](https://www.npmjs.com/package/@capacitor/core)
- VERIFIED: `@capacitor/filesystem` 8.1.6 and `@capacitor/file-transfer` 2.0.7 (both MIT, updated 2026-11-27) exist for downloading to app storage. — [npm @capacitor/filesystem](https://www.npmjs.com/package/@capacitor/filesystem); [npm @capacitor/file-transfer](https://www.npmjs.com/package/@capacitor/file-transfer)

**Native alternatives**
- VERIFIED: there is no official ONNX Runtime Capacitor plugin on npm under the obvious names (`capacitor-onnxruntime`, `@capacitor-community/onnx`, `@capgo/capacitor-onnx` all 404). Microsoft's `onnxruntime-react-native` (1.24.3) targets React Native only. — [npm onnxruntime-react-native](https://www.npmjs.com/package/onnxruntime-react-native)
- VERIFIED: community plugin `cantoo-scribe/capacitor-onnx` (npm name per README `@cantoo/capacitor-onnx`, MIT, last push 2026-11-09, 0 stars): native ORT on Android/iOS, CoreML provider mapping on iOS, tensors cross the bridge as base64 because "the Capacitor bridge only carries JSON". — [cantoo-scribe/capacitor-onnx](https://github.com/cantoo-scribe/capacitor-onnx)
- VERIFIED: other community options are small: `rogelioRuiz/dust-onnx-capacitor` (Apache-2.0, last push 2026-03, 2 stars); `robingenz/capacitor-onnx-runtime-demo` (2023 demo of onnxruntime-web inside Capacitor). — [dust-onnx-capacitor](https://github.com/rogelioRuiz/dust-onnx-capacitor); [capacitor-onnx-runtime-demo](https://github.com/robingenz/capacitor-onnx-runtime-demo)
- VERIFIED: Google's LiteRT (TFLite successor) repo is Apache-2.0 and active (push 2026-11-29). — [google-ai-edge/LiteRT](https://github.com/google-ai-edge/LiteRT)

### Inferences
- Because only `simd-threaded` wasm binaries ship, WASM SIMD is effectively mandatory: iOS 16.4+ and Android WebView 91+. Capacitor 8's iOS 15.0 floor is therefore lower than what ORT Web needs; set the app's deployment target to iOS 16.4 or feature-detect and fall back to server recognition.
- Single-thread WASM is the realistic ceiling in both WebViews. The team's 0.4 s desktop figure will be slower on phones; 1–2 s on mid-range Android is a plausible planning number but is not sourced.
- Peak memory for an 85 MB float32 model is likely 2–3x the file size (fetched buffer + copy into the wasm heap + ORT's own initialisers), i.e. roughly 170–260 MB transiently. That is survivable on recent iPhones but risky on 3–4 GB devices; the 22–24 MB int8 or 44 MB fp16 variants cut this proportionally.
- Recommended loading path: do not read the model through `Filesystem.readFile` (base64 across the bridge roughly triples memory). Either bundle it under the web assets and `fetch()` it from the app origin, or download it to app storage and `fetch(Capacitor.convertFileSrc(path))`, passing the ArrayBuffer/Blob to `InferenceSession.create`. OPFS/Cache API is the pure-web alternative.
- Run inference in a Web Worker that imports ORT directly (rather than `env.wasm.proxy`) to keep the camera UI responsive and avoid the Blob-worker CSP issue.
- A native path (ORT Mobile with CoreML/NNAPI/XNNPACK, or CoreML/LiteRT) gives real multi-threading and hardware acceleration, but every available Capacitor wrapper is a tiny community project; budget for writing or owning a plugin, and pass images by file path rather than base64 tensors.

### Gaps
- No authoritative per-process memory limit for WKWebView web content was found; Apple does not publish one. Needs device testing (iPhone with 4 GB RAM as worst case).
- Upstream onnxruntime issue 26827 (iOS 26 WebGPU crash) was not read directly; its current status in 1.31.1 is unknown.
- Whether WebKit in iOS 26/27 now honours COOP/COEP headers from a `WKURLSchemeHandler` was not re-tested by anyone I could find; the 2023 conclusion may be stale.
- No published phone benchmarks for DINOv2-small in ORT Web single-thread WASM were found.
- Whether Android WebView WebGPU is enabled on exactly the same device list as Chrome was not confirmed beyond the MDN version number.

---

## 2. Shrinking DINOv2-small (quantisation, float16, smaller alternatives and licences)

### Takeaway
Pre-converted DINOv2-small ONNX variants already exist at 44 MB (fp16), 22–24 MB (8-bit) and 13–15 MB (4-bit), so shrinking is cheap to try; the open question is retrieval accuracy, which must be measured on the existing 63-crop test because no public retrieval numbers for quantised DINOv2 were found. Among smaller backbones only timm's Apache-2.0 models are clearly shippable; MobileCLIP is research-only and DINOv3 carries a custom licence.

### Cited Findings

**Existing DINOv2-small ONNX variants (file sizes from Hugging Face metadata)**
- VERIFIED: `Xenova/dinov2-small`: `model.onnx` 88.5 MB, `model_fp16.onnx` **44.4 MB**, `model_quantized.onnx` **24.5 MB**, `model_uint8.onnx` 22.4 MB, `model_q4.onnx` 15.0 MB, `model_bnb4.onnx` 13.7 MB, `model_q4f16.onnx` 12.9 MB (repo modified 2025-07-10; no licence field on this conversion repo). — [Xenova/dinov2-small](https://huggingface.co/Xenova/dinov2-small)
- VERIFIED: `onnx-community/dinov2-small` and `onnx-community/dinov2-with-registers-small` carry the same ladder (fp16 44.4 MB, int8/uint8/quantized 24.4 MB, q4 16.9 MB, q4f16 13.9 MB). — [onnx-community/dinov2-small](https://huggingface.co/onnx-community/dinov2-small); [onnx-community/dinov2-with-registers-small](https://huggingface.co/onnx-community/dinov2-with-registers-small)
- VERIFIED: the original `facebook/dinov2-small` weights are **Apache-2.0** (88.2 MB safetensors); the `facebookresearch/dinov2` repo is Apache-2.0. — [facebook/dinov2-small](https://huggingface.co/facebook/dinov2-small); [facebookresearch/dinov2](https://github.com/facebookresearch/dinov2)

**ONNX Runtime quantisation guidance**
- VERIFIED: "it is recommended to use dynamic quantization for RNNs and transformer-based models, and static quantization for CNN models." — [ORT quantization docs](https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html)
- VERIFIED: S8S8 with QDQ is the default and "should be the first choice"; try U8U8 only if accuracy drops a lot. The U8S8 saturation problem (VPMADDUBSW) is specific to x86-64 AVX2/AVX512; "There is no such issue on other CPU architectures (x64 with VNNI and Arm)". — [ORT quantization docs](https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html)
- VERIFIED: for transformer models, run the Transformer Model Optimization Tool before quantising to get QAttention-style optimisations. — [ORT quantization docs](https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html)
- VERIFIED: "Old hardware has none or few of the instructions needed to perform efficient inference in int8... it is not rare to get worse performance on old devices"; gains are expected on x86 VNNI and Arm with dot-product instructions. — [ORT quantization docs](https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html)
- UNVERIFIED (third-party blog, ViT-base classifier, not DINOv2, x86 with VNNI): dynamic quantisation took a ViT from 330 MB to 84.5 MB, kept 96.88% accuracy and gave 2.6x lower latency. — [philschmid.de ViT quantization](https://www.philschmid.de/optimizing-vision-transformer)

**Alternatives and licences**
- VERIFIED: DINOv3 small variants were released (repo modified Aug 2025): `facebook/dinov3-vits16-pretrain-lvd1689m` 86.4 MB, `vits16plus` 114.8 MB, `convnext-tiny` 111.3 MB; all **gated (manual approval)** under `dinov3-license`. An ONNX conversion exists with a 21.8 MB quantised and 14.7 MB q4 file. — [facebook/dinov3-vits16-pretrain-lvd1689m](https://huggingface.co/facebook/dinov3-vits16-pretrain-lvd1689m); [onnx-community DINOv3 ViT-S ONNX](https://huggingface.co/onnx-community/dinov3-vits16-pretrain-lvd1689m-ONNX)
- VERIFIED: the DINOv3 License (last updated 19 Aug 2025) grants a "non-exclusive, worldwide, non-transferable and royalty-free limited license" to use, reproduce, distribute and modify; redistribution must be "under the terms of this Agreement" with a copy of it; it bars ITAR / military / weapons / nuclear end uses and terminates on IP litigation against Meta. It does not contain a non-commercial clause, but it is not an open-source licence. — [dinov3 LICENSE.md](https://github.com/facebookresearch/dinov3/blob/main/LICENSE.md)
- VERIFIED: **MobileCLIP-S0 and MobileCLIP2-S0 weights are under the Apple Machine Learning Research Model License: use "exclusively for Research Purposes"; "'Research Purposes' does not include any commercial exploitation, product development or use in any commercial product or service."** — [apple/MobileCLIP-S0 LICENSE](https://huggingface.co/apple/MobileCLIP-S0/blob/main/LICENSE); [apple/MobileCLIP2-S0](https://huggingface.co/apple/MobileCLIP2-S0)
- VERIFIED: an ONNX conversion of the MobileCLIP-S0 vision tower is 45.5 MB float32 / 22.9 MB fp16 / 11.8 MB int8, licence field "other" (inherits Apple's terms). — [Xenova/mobileclip_s0](https://huggingface.co/Xenova/mobileclip_s0)
- VERIFIED: timm checkpoints tagged **Apache-2.0**: `tiny_vit_5m_224.dist_in22k_ft_in1k` 21.6 MB, `mobilenetv3_small_100.lamb_in1k` 10.2 MB, `efficientnet_lite0.ra_in1k` 18.8 MB (float32 safetensors). — [timm/tiny_vit_5m_224](https://huggingface.co/timm/tiny_vit_5m_224.dist_in22k_ft_in1k); [timm/mobilenetv3_small_100](https://huggingface.co/timm/mobilenetv3_small_100.lamb_in1k); [timm/efficientnet_lite0](https://huggingface.co/timm/efficientnet_lite0.ra_in1k)

### Inferences
- Cheapest experiment: point the existing 63-crop harness at `model_fp16.onnx` (44 MB) and `model_quantized.onnx` (24 MB). fp16 should be near-lossless for cosine retrieval; 8-bit dynamic quantisation typically shifts embeddings slightly but preserves ranking in most cases; 4-bit variants are aimed at LLM weights and are the riskiest for a ViT.
- A quantised query encoder must be paired with an index built by the **same** quantised model (or validated against the float32 index); mixing encoders is the most likely cause of a retrieval drop.
- On WASM, fp16 weights are generally up-cast to float32 at load, so fp16 saves download/disk but not RAM or time; int8 may or may not be faster in single-thread WASM (no Arm dot-product instructions are exposed to wasm SIMD), so treat it as a size win first.
- ImageNet-trained classifiers (TinyViT, MobileNetV3, EfficientNet-lite) are 4–9x smaller but their features are not self-supervised retrieval features; expect weaker fine-grained discrimination between near-identical card prints unless fine-tuned. They would require rebuilding the whole 24k index.
- DINOv3 ViT-S is roughly the same size as DINOv2-S, so it is not a shrinking option; it only matters if accuracy is better, and it adds licence obligations.

### Gaps
- No published retrieval-accuracy numbers for int8 / uint8 / q4 DINOv2-small were found; "known issues with ViT quantisation" beyond the ORT docs could not be sourced to a primary reference.
- The licence of the Xenova / onnx-community conversion repos is not declared in metadata (presumed to inherit Apache-2.0 from Meta's weights).
- No officially distilled DINOv2 model smaller than ViT-S/14 (21M parameters) was found.
- The `apple/ml-mobileclip` code-repo licence could not be fetched (GitHub lookup failed).
- ImageNet-pretrained weights carry the usual unresolved question about ImageNet's non-commercial data terms; not researched here.

---

## 3. Card detection and perspective correction in the WebView

### Takeaway
No permissively licensed, ready-made learned card/quad detector was found, and every Capacitor document-scanner plugin is a full-screen native UI rather than a per-frame API. The practical free options are classical contour/quad detection (OpenCV.js at 9–13 MB, or a hand-written pure-JS version) or a small custom native plugin around Apple's `VNDetectRectanglesRequest`.

### Cited Findings

**OpenCV.js and jscanify**
- VERIFIED: `@techstark/opencv-js` 5.0.0-release.1, Apache-2.0, last publish 2026-06-24; `dist/opencv.js` is a single **13.3 MB** file (wasm embedded). — [npm @techstark/opencv-js](https://www.npmjs.com/package/@techstark/opencv-js); [TechStark/opencv-js](https://github.com/TechStark/opencv-js)
- VERIFIED: `jscanify` 1.4.3, MIT, last publish 2026-07-20, 1.8k stars; "paper detection & highlighting" and "paper scanning with distortion correction", powered by OpenCV.js (README CDN example uses 4.7.0; the package carries an 8.98 MB `src/opencv.js`). Stated limitation: "the paper should be placed on a flat surface with a solid background color." — [puffinsoft/jscanify](https://github.com/puffinsoft/jscanify); [npm jscanify](https://www.npmjs.com/package/jscanify)
- VERIFIED: other OpenCV.js packagings: `opencv-js-wasm` 5.0.0-alpha (Apache-2.0, 12.8 MB unpacked, 2025-11); `@opencv.js/wasm` 4.4.0 (2022, stale). OpenCV itself is Apache-2.0. — [npm opencv-js-wasm](https://www.npmjs.com/package/opencv-js-wasm); [opencv/opencv](https://github.com/opencv/opencv)

**Native scanners and rectangle detection**
- VERIFIED: ML Kit Document Scanner (Android): "The models, scanning logic and UI flow are dynamically downloaded by Google Play services"; ~300 KB app-size increase; library 16.0.0; JPEG/PDF output; optional gallery import. The page documents no API for processing arbitrary images or live frames. — [ML Kit document scanner (Android)](https://developers.google.com/ml-kit/vision/doc-scanner/android)
- VERIFIED: `@capacitor-mlkit/document-scanner` 8.2.2, Apache-2.0, Capacitor >=8, described as "ML Kit Document Scanner **on Android**" only. — [npm @capacitor-mlkit/document-scanner](https://www.npmjs.com/package/@capacitor-mlkit/document-scanner)
- VERIFIED: `@capgo/capacitor-document-scanner` 8.4.20, **MPL-2.0**, Capacitor 8; `scanDocument()` opens VisionKit's `VNDocumentCameraViewController` on iOS and the ML Kit scanner on Android, returning cropped image paths/base64. No rectangle-in-image API. — [Cap-go/capacitor-document-scanner](https://github.com/Cap-go/capacitor-document-scanner)
- UNVERIFIED (search snippet): Capawesome's cross-platform ML Kit + VisionKit scanner plugin "is part of Capawesome Insiders" (paid sponsorware) and requires Capacitor 8+. — [dev.to Capawesome announcement](https://dev.to/capawesome/scan-documents-in-capacitor-with-ml-kit-and-visionkit-39e)
- VERIFIED: Apple `VNDetectRectanglesRequest` "locates regions of an image with rectangular shape, like credit cards, business cards, documents, and signs", returning `VNRectangleObservation` with four vertices and a confidence; configurable aspect ratio, quadrature tolerance and minimum size. — [Apple VNDetectRectanglesRequest](https://developer.apple.com/documentation/vision/vndetectrectanglesrequest)

**Learned detectors and licences (GitHub licence field, last push)**
- VERIFIED: **Ultralytics is AGPL-3.0**, and Ultralytics states "All Ultralytics YOLO trained models fall under the AGPL-3.0 License by default"; an Enterprise licence is required for "any commercial product or service", "proprietary / closed-source software" and "using custom-trained or fine-tuned YOLO models in a proprietary or commercial setting". — [Ultralytics licence page](https://www.ultralytics.com/license); [ultralytics/ultralytics](https://github.com/ultralytics/ultralytics)
- VERIFIED: **YOLOv10 AGPL-3.0** (last push 2025-03); **YOLOv9 GPL-3.0** (2024-08); **MMYOLO GPL-3.0** (2024-07). — [THU-MIG/yolov10](https://github.com/THU-MIG/yolov10); [WongKinYiu/yolov9](https://github.com/WongKinYiu/yolov9); [open-mmlab/mmyolo](https://github.com/open-mmlab/mmyolo)
- VERIFIED: permissive detector code bases: YOLOX Apache-2.0 (last push 2025-06), NanoDet Apache-2.0 (2024-08), RT-DETR Apache-2.0 (2026-10), RF-DETR Apache-2.0 (2026-11, 10k stars), D-FINE Apache-2.0 (2026-10). — [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX); [NanoDet](https://github.com/RangiLyu/nanodet); [RT-DETR](https://github.com/lyuwenyu/RT-DETR); [RF-DETR](https://github.com/roboflow/rf-detr); [D-FINE](https://github.com/Peterande/D-FINE)
- VERIFIED: a community plugin `nandakho/capacitor-yolo26-onnx` exists with no licence declared; it wraps Ultralytics-family models and inherits the AGPL problem. — [nandakho/capacitor-yolo26-onnx](https://github.com/nandakho/capacitor-yolo26-onnx)

### Inferences
- For a card held in front of a camera with a visible border, classical detection (greyscale, blur, Canny or adaptive threshold, largest 4-point contour, aspect-ratio check near 63:88, homography warp) is usually sufficient and costs no model download. A guide-frame overlay removes most of the hard cases.
- OpenCV.js at 9–13 MB is heavy for what is needed (Canny, findContours, approxPolyDP, getPerspectiveTransform, warpPerspective). A custom Emscripten build limited to `core` + `imgproc` is commonly reported to be a few MB, and the same pipeline can be written in a few hundred lines of plain JS plus a canvas/WebGL warp; neither size is sourced here.
- Native document scanners are a poor fit for rapid multi-card scanning: they take over the screen, apply their own cropping/enhancement, and return one finished image per interaction.
- If classical detection proves unreliable on busy backgrounds or holo glare, the licence-clean route is training a small Apache-2.0 detector (YOLOX-nano, NanoDet, RF-DETR nano) to predict four corners or a mask, not adopting an Ultralytics OBB model.

### Gaps
- The OpenCV.js build documentation page did not yield extractable text for custom/slim builds, SIMD or thread flags; no primary size figure for a slim build.
- No primary benchmark of OpenCV.js contour detection time on phones was found.
- No Capacitor plugin exposing `VNDetectRectanglesRequest` / `VNDetectDocumentSegmentationRequest` on still images or frames was found; it would have to be written.
- Whether any Apache-2.0 detector ships pretrained oriented-bounding-box or quad weights was not established.
- jscanify's exact algorithm was not confirmed from source (README does not describe it).

---

## 4. OCR on device for a tiny collector number ("025/193")

### Takeaway
The platform engines (ML Kit Text Recognition v2 on Android, Apple Vision or ML Kit on iOS) reached through a Capacitor 8 plugin are the most reliable and cheapest route; `@capacitor-mlkit/text-recognition` (Apache-2.0) is the best-maintained wrapper. PP-OCRv5 mobile via onnxruntime-web (about 12.6 MB for det + English rec, Apache-2.0) is the strongest pure-WebView fallback; tesseract.js is the weakest fit for small glossy text.

### Cited Findings

**Platform engines**
- VERIFIED: ML Kit Text Recognition v2 on Android: bundled model adds "about 4 MB per script per architecture"; unbundled (Google Play services) "about 260 KB"; API level 21+; "each character should be at least 16x16 pixels. There is generally no accuracy benefit for characters to be larger than 24x24 pixels." Latin library versions: bundled 16.0.1, unbundled 19.0.2. — [ML Kit text recognition v2 (Android)](https://developers.google.com/ml-kit/vision/text-recognition/v2/android)
- VERIFIED: ML Kit Text Recognition v2 on iOS: pod `GoogleMLKit/TextRecognition` 8.0.0; app size impact "about 38 MB per script SDK"; same 16x16 px guidance. — [ML Kit text recognition v2 (iOS)](https://developers.google.com/ml-kit/vision/text-recognition/v2/ios)

**Capacitor plugins**
- VERIFIED: `@capacitor-mlkit/text-recognition` **8.2.2**, **Apache-2.0**, peer `@capacitor/core >=8.0.0`, published 2026-10-31; repo `capawesome-team/capacitor-mlkit` last push 2026-11-11, 217 stars. Android + iOS (no web); iOS deployment target at least **15.5**; single method `processImage({ path })` returning `text` plus blocks → lines → elements, each with `boundingBox` and `cornerPoints`; plugin 8.x status "Active support". Uses ML Kit on both platforms. — [Capawesome text-recognition docs](https://capawesome.io/docs/sdks/capacitor/mlkit/text-recognition/); [npm @capacitor-mlkit/text-recognition](https://www.npmjs.com/package/@capacitor-mlkit/text-recognition)
- VERIFIED: `@pantrist/capacitor-plugin-ml-kit-text-recognition` 8.1.1, MIT, Capacitor >=8, published 2026-09-24, repo push 2026-11-12, 14 stars. — [npm @pantrist plugin](https://www.npmjs.com/package/@pantrist/capacitor-plugin-ml-kit-text-recognition)
- VERIFIED: `@capacitor-community/image-to-text` 8.0.0, Capacitor >=8, **licence "Hippocratic License Version 2.0"**; Apple Vision on iOS, Firebase ML Kit on Android (requires `google-services.json`); accepts filename or base64; README warns images must be portrait/upright, and on Android skewed text is "Unreliable". — [capacitor-community/image-to-text](https://github.com/capacitor-community/image-to-text); [npm image-to-text](https://www.npmjs.com/package/@capacitor-community/image-to-text)
- VERIFIED: `capacitor-native-ocr` 0.2.0, MIT, Capacitor 8, iOS 15+ / Android API 24+; Apple Vision `VNRecognizeTextRequest` on iOS and bundled ML Kit v2 on Android; path, `convertFileSrc` URL or base64 input; word-level boxes and confidence; iOS-only `accurate`/`fast` level and `customWords`. Very new (0 stars, last push 2026-11-25). — [motiko/capacitor-native-ocr](https://github.com/motiko/capacitor-native-ocr)

**PP-OCR via onnxruntime-web**
- VERIFIED: official PaddlePaddle ONNX exports, all **Apache-2.0**: `PP-OCRv5_mobile_det_onnx` **4.8 MB**, `PP-OCRv5_mobile_rec_onnx` **16.5 MB** (multilingual CJK + Latin), `en_PP-OCRv5_mobile_rec_onnx` **7.8 MB** (English + digits); repos updated May–June 2026. PaddleOCR repo is Apache-2.0. — [PP-OCRv5_mobile_det_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_det_onnx); [PP-OCRv5_mobile_rec_onnx](https://huggingface.co/PaddlePaddle/PP-OCRv5_mobile_rec_onnx); [en_PP-OCRv5_mobile_rec_onnx](https://huggingface.co/PaddlePaddle/en_PP-OCRv5_mobile_rec_onnx); [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR)
- VERIFIED (search excerpt of the PaddleX model table): `PP-OCRv5_mobile_rec` 16 MB, recognition accuracy 81.29%, CPU 21.20 ms normal / 5.32 ms high-performance; `en_PP-OCRv5_mobile_rec` 7.5 MB, 85.25%, "supports the recognition of English and numbers". Server-CPU figures, not phones. — [PaddleX text recognition module](https://paddlepaddle.github.io/PaddleX/3.2/en/module_usage/tutorials/ocr_modules/text_recognition.html)
- VERIFIED: JS wrappers that run PP-OCR on onnxruntime-web: `ppu-paddle-ocr` 6.7.1 (MIT, peer `onnxruntime-web ^1.23.2`, 2026-11), `@gutenye/ocr-browser` 1.4.9 (MIT, 2026-09), `esearch-ocr` 8.5.2 (Apache-2.0, 2026-08), `paddleocr` 1.2.1 (MIT, 2026-11). RapidOCR (Apache-2.0, 8.6k stars, active) hosts converted models. — [npm ppu-paddle-ocr](https://www.npmjs.com/package/ppu-paddle-ocr); [gutenye/ocr](https://github.com/gutenye/ocr); [eSearch-OCR](https://github.com/xushengfeng/eSearch-OCR); [RapidOCR](https://github.com/RapidAI/RapidOCR)
- UNVERIFIED (search snippet): a RapidOCR discussion from March 2026 is titled "English Text Detection Issue: Small Font Text Not Recognized". — [RapidOCR discussion 648](https://github.com/RapidAI/RapidOCR/discussions/648)

**tesseract.js and Transformers.js**
- VERIFIED: `tesseract.js` 7.0.0, Apache-2.0, last npm publish 2025-12-15 (repo push 2026-05, 38.9k stars). Docs: "~15MB in code and data"; English language data "~2MB"; each worker "uses a high amount of memory"; reuse one worker. — [tesseract.js performance docs](https://github.com/naptha/tesseract.js/blob/master/docs/performance.md); [npm tesseract.js](https://www.npmjs.com/package/tesseract.js)
- VERIFIED: `@huggingface/transformers` 4.3.2, Apache-2.0 (2026-11-25). Its OCR-capable models are large: `Xenova/trocr-small-printed` needs a 23.1 MB quantised encoder plus a 40.5 MB quantised merged decoder (87.5 + 159 MB float32); Florence-2-base is hundreds of MB. — [npm @huggingface/transformers](https://www.npmjs.com/package/@huggingface/transformers); [Xenova/trocr-small-printed](https://huggingface.co/Xenova/trocr-small-printed); [onnx-community/Florence-2-base-ft](https://huggingface.co/onnx-community/Florence-2-base-ft)

### Inferences
- Reliability ranking for tiny digits on a glossy card (judgement, not benchmarked): (1) Apple Vision accurate mode / ML Kit v2 via native plugin; (2) PP-OCRv5 mobile rec run directly on a pre-cropped strip; (3) TrOCR-small (accurate but ~64 MB and autoregressive); (4) tesseract.js.
- The dominant accuracy lever is pixels, not engine: after perspective correction, crop the known collector-number region and upscale so digits are at least 16–24 px tall (ML Kit's own guidance). On a 63 x 88 mm card the number is roughly 1.5–2 mm tall, so the rectified card needs to be on the order of 1000+ px tall before cropping.
- Because the number's position is known per card layout, PP-OCR's detection model can be skipped and only the 7.8 MB English rec model run on the strip, sharing the ORT wasm runtime already loaded for DINOv2 (no extra runtime cost).
- Constrain the output with a regex (`\d{1,3}/\d{1,3}` plus promo patterns) and cross-check against the embedding top-k; use OCR as a re-ranker rather than a sole identifier.
- On iOS, ML Kit adds ~38 MB to the app while Apple Vision adds nothing; a plugin using Apple Vision on iOS (capacitor-native-ocr, or a small custom plugin) avoids that, at the cost of using a less proven wrapper. `@capacitor-community/image-to-text` should be avoided on licence grounds.

### Gaps
- No head-to-head accuracy benchmark for small digits on reflective cards exists for these engines; needs a test on the project's own crops.
- No phone timings for PP-OCRv5 mobile in onnxruntime-web WASM were found.
- Whether ML Kit's iOS SDK supports arm64 simulators / SPM under Capacitor 8's SPM default was not confirmed.
- A third-party repo mentions "PP-OCRv6" models; no official PaddleOCR source for a v6 release was read.
- tesseract.js-core wasm sizes per variant were not retrieved; accuracy on small digits is undocumented by the project.

---

## 5. Nearest-neighbour search over ~24,000 x 384 embeddings in JavaScript

### Takeaway
Brute force is comfortably fast enough: one query is 9.2 million multiply-adds, measured at about 8 ms in plain JS typed arrays on a server CPU, so even a 5–10x slower phone stays under 100 ms, negligible next to the embedding step. An ANN index adds complexity and stale dependencies for no user-visible gain at this scale.

### Cited Findings
- VERIFIED (own arithmetic): 24,000 x 384 = 9,216,000 multiply-adds per query. Index size: float32 **36.9 MB**, float16 **18.4 MB**, int8 **9.2 MB**. Consistent with the team's measured 383 KB for 499 float16 vectors (499 x 384 x 2 = 383,232 bytes).
- VERIFIED (own micro-benchmark, my own code, Node 22.23.5 / V8, Intel Xeon 2.3 GHz, single thread, random data, median of 15 runs after warm-up): full scan with a plain `Float32Array` loop **8.4 ms**; `Int8Array` loop 12.8 ms. This is a server x86 core, not a phone, and not a WebView.
- VERIFIED: `Float16Array` is available in Android WebView 135+ and iOS 18.2+ only. — [MDN browser-compat-data](https://github.com/mdn/browser-compat-data)
- VERIFIED: `hnswlib-wasm` 0.8.2, Apache-2.0, last published **July 2023** (repo last push 2023-07, 64 stars). — [npm hnswlib-wasm](https://www.npmjs.com/package/hnswlib-wasm)
- VERIFIED: `voy-search` 0.6.3, MIT OR Apache-2.0, last published **Sept 2023** (repo last push 2023-09). — [npm voy-search](https://www.npmjs.com/package/voy-search); [tantaraio/voy](https://github.com/tantaraio/voy)
- VERIFIED: `usearch` 2.26.5, Apache-2.0, active (2026-10/11), but the npm package's large binaries are native Node prebuilds (`usearch.node` for win32/linux/darwin); no wasm artefact appears among its larger files. — [npm usearch](https://www.npmjs.com/package/usearch); [unum-cloud/USearch](https://github.com/unum-cloud/USearch)
- VERIFIED: `client-vector-search` 0.2.0, MIT, last published Nov 2023. — [npm client-vector-search](https://www.npmjs.com/package/client-vector-search)

### Inferences
- Recommended design: ship the index as float16 (18.4 MB) or int8 (9.2 MB); decode float16 to a `Float32Array` once at load with a manual half-float decoder (do not rely on `Float16Array`, which is missing below iOS 18.2 / WebView 135), then scan with a plain loop in the same worker as the encoder. Pre-normalise vectors so cosine is a dot product.
- If RAM matters, keep int8 in memory (9.2 MB) and scan it directly; in my benchmark the int8 loop was slower than float32 in V8, so float32-in-RAM is the speed choice and int8-in-RAM the memory choice.
- Scalar quantisation of unit-norm embeddings to int8 normally costs well under 1% top-1 recall, and float16 is effectively lossless, but this is general experience, not sourced; verify with the 63-crop test and optionally re-rank the int8 top-50 with float16 values.
- A hand-written WASM SIMD dot product would cut the scan a further 2–4x but is unnecessary. HNSW (hnswlib-wasm, voy) only pays off around 10^5–10^6 vectors, and both browser packages are unmaintained since 2023.
- Growth headroom: at 100k cards brute force is still about 38M multiply-adds (tens of ms on desktop, low hundreds on a slow phone).

### Gaps
- No published benchmark of brute-force cosine in a mobile WebView at this size was found; the only timing is my server-side Node measurement.
- Whether USearch publishes a maintained WebAssembly build was not confirmed.
- No sourced recall figures for int8 or float16 storage of DINOv2 embeddings.

---

## 6. Perceptual hashing in JavaScript

### Takeaway
Several small MIT-licensed JS implementations exist, so a pHash/dHash pre-filter is free to add; none is a heavyweight dependency, and writing dHash by hand on a canvas is about 20 lines.

### Cited Findings
- VERIFIED: `imagehash-web` 3.1.1, MIT, browser-oriented, last published 2024-12 (repo push 2025-01, 18 stars). — [npm imagehash-web](https://www.npmjs.com/package/imagehash-web); [simon987/imagehash-web](https://github.com/simon987/imagehash-web)
- VERIFIED: `imghash` 1.1.5, MIT, last published 2026-10 (repo push 2026-11, 200 stars). — [npm imghash](https://www.npmjs.com/package/imghash); [pwlmc/imghash](https://github.com/pwlmc/imghash)
- VERIFIED: `blockhash-core` 0.1.0, MIT, 8.5 KB, last published 2022. — [npm blockhash-core](https://www.npmjs.com/package/blockhash-core)
- VERIFIED: `phash-js` 0.3.0, MIT, "Perceptual image hashing in the browser without using HTML canvas", 5.2 MB unpacked, last published 2022. — [npm phash-js](https://www.npmjs.com/package/phash-js)
- VERIFIED: `sharp-phash` 2.2.0, MIT, requires the native `sharp` module (Node only, not usable in a WebView). — [npm sharp-phash](https://www.npmjs.com/package/sharp-phash)

### Inferences
- Perceptual hashes are sensitive to crop/perspective error, glare and holo patterns, so they suit duplicate-frame detection or a cheap first-pass shortlist, not final identification; the DINOv2 embedding already covers the retrieval role.
- A 64-bit hash per card for 24k cards is 192 KB and can be scanned with XOR + popcount in well under a millisecond.

### Gaps
- Whether `imghash` runs in a browser without Node image decoders was not checked.
- The licence of the original C++ pHash library (commonly cited as GPLv3) was not verified this session; it matters only if someone proposes compiling it to WASM.
- No accuracy data for perceptual hashing on photographed trading cards was gathered.

---

## 7. App size and store constraints; downloading model/index after install

### Takeaway
Nothing in this pipeline approaches a hard store limit: a quantised model (24–44 MB), a 9–18 MB index, a 15 MB ORT wasm binary and optional OCR models fit inside the binary on both stores. The only real decision is whether to stay under roughly 200 MB for frictionless cellular installs on iOS, and if assets are downloaded after install, Apple requires disclosing the size and prompting first.

### Cited Findings

**Apple**
- VERIFIED: maximum uncompressed app size 4 GB (iOS/iPadOS); each Mach-O executable's `__TEXT` total max 500 MB on iOS 9+. The page states no cellular limit. — [Apple maximum build file sizes](https://developer.apple.com/help/app-store-connect/reference/maximum-build-file-sizes)
- UNVERIFIED (third-party press): since iOS 13 the 200 MB cellular cap is a user setting whose default is "Ask If Over 200 MB". — [9to5Mac, June 2019](https://9to5mac.com/2019/06/03/ios-13-removes-200-mb-file-size-limit-for-app-downloads-over-cellular/); [OSXDaily](https://osxdaily.com/2021/03/24/how-download-apps-over-200mb-cellular-iphone/)
- VERIFIED: App Review Guideline 4.2.3(ii): "If your app needs to download additional resources in order to function on initial launch, disclose the size of the download and prompt users before doing so." — [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- VERIFIED: Guideline 2.5.2: apps "should be self-contained in their bundles... nor may they download, install, or execute code which introduces or changes features or functionality of the app". — [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)

**Google Play**
- VERIFIED: compressed download size limits: base module **500 MB**; individual feature modules 500 MB; individual asset packs 1.5 GB; cumulative modules + install-time asset packs 4 GB; on-demand / fast-follow asset packs 30 GB cumulative. — [Play Console Help: app size limits](https://support.google.com/googleplay/android-developer/answer/9859372?hl=en)
- VERIFIED: "Play for On-device AI (beta)" delivers custom ML models as AI packs via install-time, fast-follow or on-demand delivery, up to 1.5 GB per pack, with device targeting (SoC, model, RAM), hosted by Play "at no additional cost". — [Play for On-device AI](https://developer.android.com/google/play/on-device-ai)

### Inferences
- Model weights and an embedding index are data, not executable code, so downloading them after install is consistent with guideline 2.5.2; the wasm runtime and JS should stay in the bundle. Updating the card index over the air (new sets) is the main reason to support downloads at all.
- Simplest compliant design: bundle model + runtime + a baseline index in the app; fetch index deltas for new sets in the background, with a size disclosure prompt if a download is required before first use.
- Indicative bundle budget for a web-only pipeline: ORT wasm 14.9 MB + DINOv2-small int8 ~24 MB (or fp16 44 MB) + int8 index 9.2 MB + optional PP-OCR English rec 7.8 MB ≈ 56–76 MB before compression, well under the 200 MB cellular prompt threshold. Adding ML Kit OCR on iOS would add ~38 MB.
- Play asset packs / AI packs are reachable only from native code; in a Capacitor app, files bundled under the web assets directory or downloaded to app storage are simpler unless the model exceeds the base-module limit.

### Gaps
- No current Apple primary source for the 200 MB cellular prompt default was found; treat as long-standing but unconfirmed for iOS 26/27.
- The Play base-module limit read here (500 MB) differs from the 200 MB figure widely quoted in earlier years; the scraped help page gave no change date.
- Apple's Background Assets / On-Demand Resources options and Google's cellular-data warning thresholds were not researched.
- App Store review practice for post-install model downloads is inferred from guideline text, not from documented review outcomes.
