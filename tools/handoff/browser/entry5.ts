import { Embedder } from "@/recognizer/embedder";
import { TextReader } from "@/recognizer/ocr";
import { Recognizer } from "@/recognizer/recognize";
import { decodeCards, type IndexManifest } from "@/recognizer/search";
const bytes = async (u: string) => (await fetch(u)).arrayBuffer();
(async () => {
  const manifest = (await (await fetch("mobile/manifest.json")).json()) as IndexManifest;
  const index = { manifest, cards: decodeCards(await (await fetch("mobile/cards.json")).json()), full: new Int8Array(await bytes("mobile/emb_full.i8")), art: new Int8Array(await bytes("mobile/emb_art.i8")) };
  const embedder = await Embedder.load("model.onnx", manifest, "./");
  const reader = await TextReader.load("ocr_det.onnx", "ocr_rec.onnx", await (await fetch("ocr_keys.json")).json());
  const rec = new Recognizer(index, embedder, reader);
  const items = await (await fetch("photos.json")).json();
  const status: Record<string, number> = {}; let top1 = 0, top5 = 0, exact = 0, wrongExact = 0; const ms: number[] = [], misses: unknown[] = [], bad: unknown[] = [];
  for (const item of items) {
    const bitmap = await createImageBitmap(await (await fetch("photos/" + item.file)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    const t = performance.now(); const out = await rec.identify(image); ms.push(performance.now() - t);
    status[out.status] = (status[out.status] ?? 0) + 1;
    const got = out.match?.card.id ?? "";
    if (got === item.truth) top1++; else if (misses.length < 14) misses.push([item.truth, got, out.status]);
    if (got === item.truth || out.alternates.slice(0, 4).some((a) => a.card.id === item.truth)) top5++;
    if (out.status === "exact") { exact++; if (got !== item.truth) { wrongExact++; bad.push([item.truth, got, out.match?.visual.toFixed(3), out.ocr?.rawText.slice(0, 50)]); } }
  }
  const sorted = [...ms].sort((a, b) => a - b);
  (window as never as { RESULT: unknown }).RESULT = { photos: items.length, top1, top5, exact, wrongExact, status, msPerPhoto: { p50: Math.round(sorted[sorted.length >> 1]), p95: Math.round(sorted[Math.floor(sorted.length * 0.95)]) }, wrongExactCases: bad, misses };
})().catch((e) => { (window as never as { RESULT: unknown }).RESULT = { error: String(e && e.stack || e) }; });
