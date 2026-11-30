import { detectCardQuads } from "@/recognizer/detectMulti";
import { rectify } from "@/recognizer/detect";
import { inside } from "@/recognizer/multiLayout";
import { Embedder } from "@/recognizer/embedder";
import { TextReader } from "@/recognizer/ocr";
import { Recognizer, MIN_VISUAL_FOR_EXACT } from "@/recognizer/recognize";
import { decodeCards, decodeFloat16, type IndexManifest } from "@/recognizer/search";
const bytes = async (u: string) => (await fetch(u)).arrayBuffer();
(async () => {
  const manifest = (await (await fetch("mobile/manifest.json")).json()) as IndexManifest;
  const index = { manifest, cards: decodeCards(await (await fetch("mobile/cards.json")).json()), full: decodeFloat16(await bytes("mobile/emb_full.f16")), art: decodeFloat16(await bytes("mobile/emb_art.f16")) };
  const rec = new Recognizer(index, await Embedder.load("model.onnx", manifest, "./"), await TextReader.load("ocr_det.onnx", "ocr_rec.onnx", await (await fetch("ocr_keys.json")).json()));
  const out: Record<string, unknown> = {};
  for (const mode of ["binder", "multi"]) {
    const files: string[] = await (await fetch(`evalsets/${mode}.json`)).json();
    let labelled = 0, detected = 0, matched = 0, top1 = 0, exact = 0, wrongExact = 0, complete = 0, phantom = 0; const ms: number[] = [];
    for (const f of files) {
      const truth = await (await fetch(`evalsets/${mode}/${f}.json`)).json();
      const bitmap = await createImageBitmap(await (await fetch(`evalsets/${mode}/${f}.jpg`)).blob());
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext("2d")!; ctx.drawImage(bitmap, 0, 0);
      const image = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      const t = performance.now();
      const found = await detectCardQuads(image, mode === "binder");
      const results = []; for (const d of found) results.push(await rec.identifyCard(await rectify(image, d.quad)));
      ms.push(performance.now() - t);
      labelled += truth.length; detected += found.length; let hit = 0; const used = new Set<number>();
      for (const item of truth) {
        const pt: [number, number] = [item.center[0] * image.width, item.center[1] * image.height];
        const i = found.findIndex((d) => inside(pt, d.quad));
        if (i < 0) continue; hit++; used.add(i);
        const r = results[i]; const got = r.match?.card.id ?? "";
        if (got === item.card_id) top1++;
        if (r.status === "exact") { exact++; if (got !== item.card_id) wrongExact++; }
      }
      found.forEach((d, i) => { if (!used.has(i)) { const r = results[i]; const shown = !(d.inferred && (!r.match || r.match.visual < MIN_VISUAL_FOR_EXACT)); if (shown && r.match) phantom++; } });
      matched += hit; if (hit === truth.length) complete++;
    }
    const s = [...ms].sort((a, b) => a - b);
    out[mode] = { photos: files.length, labelled, detected, matched, complete, top1, exact, wrongExact, phantom, secPerPhoto: +(s[s.length >> 1] / 1000).toFixed(1) };
  }
  (window as never as { RESULT: unknown }).RESULT = out;
})().catch((e) => { (window as never as { RESULT: unknown }).RESULT = { error: String(e && e.stack || e) }; });
