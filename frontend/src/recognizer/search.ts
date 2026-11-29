/** The on-device fingerprint index: loading, decoding and nearest-card search. */

export interface IndexManifest {
  format: number;
  rows: number;
  dim: number;
  embedder_id: string;
  input_size: number;
  card_size: [number, number];
  artwork_box: [number, number, number, number];
  resample: string;
  mean: [number, number, number];
  std: [number, number, number];
  languages: string[];
  built_at: string;
  /** Every data file with its size and hash, so only changed files are downloaded. */
  files: DataFile[];
  /** Optional language packs published beside the base data. */
  packs?: LanguagePack[];
}

export interface DataFile {
  name: string;
  bytes: number;
  sha256: string;
}

export interface LanguagePack {
  lang: string;
  name: string;
  rows: number;
  /** How many of its cards have a picture to show. */
  with_picture: number;
  files: DataFile[];
}

export interface IndexedCard {
  id: string;
  lang: string;
  name: string;
  set_id: string;
  set_name: string;
  number: string;
  total: number | null;
  year: number | null;
  rarity: string | null;
  normal: boolean;
  holo: boolean;
  reverse: boolean;
  first_edition: boolean;
  image: string | null;
}

export interface Match {
  row: number;
  score: number;
}

/** Decode one IEEE half float. */
export function halfToFloat(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exponent = (h >> 10) & 0x1f;
  const fraction = h & 0x3ff;
  if (exponent === 0) return sign * 2 ** -14 * (fraction / 1024);
  if (exponent === 31) return fraction ? NaN : sign * Infinity;
  return sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
}

/** Dot product of one row of a half-float matrix with a vector, decoding only that row. */
export function halfRowDot(matrix: Uint16Array, row: number, dim: number, vector: Float32Array): number {
  let sum = 0;
  for (let k = 0, base = row * dim; k < dim; k++) sum += halfToFloat(matrix[base + k]) * vector[k];
  return sum;
}

/** Decode little-endian IEEE half floats. (`Float16Array` is too new for older phones.) */
export function decodeFloat16(bytes: ArrayBuffer): Float32Array {
  const half = new Uint16Array(bytes);
  const out = new Float32Array(half.length);
  for (let i = 0; i < half.length; i++) {
    const h = half[i];
    const sign = h & 0x8000 ? -1 : 1;
    const exponent = (h >> 10) & 0x1f;
    const fraction = h & 0x3ff;
    if (exponent === 0) out[i] = sign * 2 ** -14 * (fraction / 1024);
    else if (exponent === 31) out[i] = fraction ? NaN : sign * Infinity;
    else out[i] = sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
  }
  return out;
}

/** Turn the compact `cards.json` rows into objects. */
export function decodeCards(payload: { fields: string[]; rows: unknown[][] }): IndexedCard[] {
  const at = (name: string) => payload.fields.indexOf(name);
  const f = {
    id: at("id"), lang: at("lang"), name: at("name"), set_id: at("set_id"),
    set_name: at("set_name"), number: at("number"), total: at("total"), year: at("year"),
    rarity: at("rarity"), normal: at("normal"), holo: at("holo"), reverse: at("reverse"),
    first_edition: at("first_edition"), image: at("image"),
  };
  return payload.rows.map((row) => ({
    id: row[f.id] as string,
    lang: row[f.lang] as string,
    name: row[f.name] as string,
    set_id: row[f.set_id] as string,
    set_name: row[f.set_name] as string,
    number: row[f.number] as string,
    total: row[f.total] as number | null,
    year: row[f.year] as number | null,
    rarity: row[f.rarity] as string | null,
    normal: Boolean(row[f.normal]),
    holo: Boolean(row[f.holo]),
    reverse: Boolean(row[f.reverse]),
    first_edition: Boolean(row[f.first_edition]),
    image: row[f.image] as string | null,
  }));
}

/** Scale a vector to unit length in place and return it. */
export function normalise(vector: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < vector.length; i++) sum += vector[i] * vector[i];
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < vector.length; i++) vector[i] /= norm;
  return vector;
}

/**
 * Cosine similarity of a unit query against every row of a unit-row matrix.
 *
 * A plain loop: 24,000 x 384 is about nine million multiply-adds, a few
 * milliseconds, so no approximate index is needed.
 */
export function scoreAll(matrix: Float32Array, dim: number, query: Float32Array): Float32Array {
  const rows = matrix.length / dim;
  const scores = new Float32Array(rows);
  for (let r = 0; r < rows; r++) {
    let s = 0;
    const base = r * dim;
    for (let k = 0; k < dim; k++) s += matrix[base + k] * query[k];
    scores[r] = s;
  }
  return scores;
}

/** The `k` best rows of a score array, best first; `allow` restricts the search. */
export function topK(scores: Float32Array, k: number, allow?: (row: number) => boolean): Match[] {
  const best: Match[] = [];
  for (let row = 0; row < scores.length; row++) {
    const score = scores[row];
    if (best.length === k && score <= best[k - 1].score) continue;
    if (allow && !allow(row)) continue;
    let i = best.length;
    while (i > 0 && best[i - 1].score < score) i--;
    best.splice(i, 0, { row, score });
    if (best.length > k) best.pop();
  }
  return best;
}
