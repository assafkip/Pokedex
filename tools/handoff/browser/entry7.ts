import { Embedder } from "@/recognizer/embedder";
import { TextReader } from "@/recognizer/ocr";
import { Recognizer } from "@/recognizer/recognize";
import { decodeCards, decodeFloat16, type IndexManifest } from "@/recognizer/search";
const bytes = async (u: string) => (await fetch(u)).arrayBuffer();
const load = async (u: string) => { const b = await createImageBitmap(await (await fetch(u)).blob()); const c = new OffscreenCanvas(b.width, b.height), x = c.getContext("2d")!; x.drawImage(b, 0, 0); return x.getImageData(0, 0, b.width, b.height); };
(async () => {
  const manifest = (await (await fetch("all/manifest.json")).json()) as IndexManifest;
  const index = { manifest, cards: decodeCards(await (await fetch("all/cards.json")).json()), full: decodeFloat16(await bytes("all/emb_full.f16")), art: decodeFloat16(await bytes("all/emb_art.f16")) };
  const rec = new Recognizer(index, await Embedder.load("model.onnx", manifest, "./"), await TextReader.load("ocr_det.onnx", "ocr_rec.onnx", await (await fetch("ocr_keys.json")).json()));
  const out: Record<string, unknown> = { cards: index.cards.length };
  const tally = () => ({ n: 0, top1: 0, rightLanguage: 0, exact: 0, wrongExact: 0, wrongLanguageExact: 0, status: {} as Record<string, number> });
  const score = (t: ReturnType<typeof tally>, r: { status: string; match: { card: { id: string; lang: string } } | null }, id: string, lang: string) => {
    t.n++; t.status[r.status] = (t.status[r.status] ?? 0) + 1; const got = r.match?.card;
    if (got?.id === id) t.top1++; if (got?.lang === lang) t.rightLanguage++;
    if (r.status === "exact") { t.exact++; if (got?.id !== id) t.wrongExact++; if (got?.lang !== lang) t.wrongLanguageExact++; }
  };
  const gen: Record<string, ReturnType<typeof tally>> = {};
  for (const item of await (await fetch("l10n/manifest.json")).json()) {
    const img = await load("l10n/" + item.file), rgb = new Uint8Array(img.width * img.height * 3);
    for (let i = 0, j = 0; i < img.data.length; i += 4) { rgb[j++] = img.data[i]; rgb[j++] = img.data[i + 1]; rgb[j++] = img.data[i + 2]; }
    score((gen[item.lang] ??= tally()), await rec.identifyCard(rgb), item.id, item.lang);
  }
  out.generated = gen;
  const ja = tally(); const jaRows: unknown[] = [];
  for (const item of await (await fetch("l10n/real.json")).json()) { const r = await rec.identify(await load("real_l10n/" + item.file)); score(ja, r, item.id, item.lang); jaRows.push([item.id, r.match?.card.id, r.status]); }
  out.realJapanese = ja; out.realJapaneseRows = jaRows;
  const en = tally(); const ms: number[] = [];
  for (const item of await (await fetch("photos.json")).json()) { const img = await load("photos/" + item.file); const t = performance.now(); score(en, await rec.identify(img), item.truth, "en"); ms.push(performance.now() - t); }
  out.realEnglish = en; ms.sort((a, b) => a - b); out.realEnglishSecPerPhoto = +(ms[ms.length >> 1] / 1000).toFixed(1);
  (window as never as { RESULT: unknown }).RESULT = out;
})().catch((e) => { (window as never as { RESULT: unknown }).RESULT = { error: String(e && e.stack || e) }; });
