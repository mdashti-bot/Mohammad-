import { normalizeBarcode, type BarcodeResult, type FoodCandidate, type Row } from '@fitness/shared';
import type { Settings } from './config.ts';
import { ApiError } from './errors.ts';
import type { Notion } from './notion.ts';
import { searchUsda } from './usda.ts';

const TIMEOUT_MS = 10_000;
const FIELDS = [
  'product_name', 'product_name_en', 'product_name_ar', 'brands', 'nutriments', 'serving_quantity',
  'serving_quantity_unit', 'product_quantity_unit',
].join();

interface OpenFoodFacts {
  status?: number;
  product?: {
    product_name?: string;
    product_name_en?: string;
    product_name_ar?: string;
    brands?: string;
    nutriments?: Record<string, unknown>;
    serving_quantity?: number | string;
    serving_quantity_unit?: string;
    product_quantity_unit?: string;
  };
}

const unavailable = () =>
  new ApiError(503, 'barcode_unavailable', 'The product databases are not available right now.');

/** Open Food Facts: https://openfoodfacts.github.io/openfoodfacts-server/api/. Entered by volunteers. */
async function openFoodFacts(
  settings: Settings,
  barcode: string,
  fetcher: typeof fetch,
): Promise<FoodCandidate | null> {
  const base = settings.OFF_API_BASE || 'https://world.openfoodfacts.org';
  let data: OpenFoodFacts;
  try {
    const res = await fetcher(`${base}/api/v2/product/${barcode}?fields=${FIELDS}`, {
      headers: { 'User-Agent': 'FitnessSystem/1.0' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      console.warn(JSON.stringify({ event: 'off_error', status: res.status }));
      throw unavailable();
    }
    data = (await res.json()) as OpenFoodFacts;
  } catch {
    throw unavailable();
  }
  const { product } = data;
  if (!data.status || !product) return null;
  const value = (key: string, max: number) => {
    const found = product.nutriments?.[`${key}_100g`];
    const number = typeof found === 'string' ? Number(found) : found;
    return typeof number === 'number' && number >= 0 && number <= max ? Math.round(number * 100) / 100 : null;
  };
  const text = (entry: string | undefined) => entry?.trim().slice(0, 200) || null;
  const unit = product.serving_quantity_unit ?? product.product_quantity_unit;
  const serving = Number(product.serving_quantity);
  const arabicName = text(product.product_name_ar);
  return {
    source: 'Barcode lookup',
    name: text(product.product_name_en) ?? text(product.product_name) ?? arabicName ?? '',
    arabicName,
    brand: text(product.brands?.split(',')[0]),
    basis: unit === 'ml' || product.product_quantity_unit === 'ml' ? 'per 100 ml' : 'per 100 g',
    servingSize: serving > 0 && serving <= 5000 ? serving : null,
    sourceId: barcode,
    barcode,
    calories: value('energy-kcal', 1000),
    protein: value('proteins', 100),
    carbs: value('carbohydrates', 100),
    fat: value('fat', 100),
  };
}

/** Looks in the owner's foods first, then in public databases. */
export async function lookUpBarcode(
  settings: Settings,
  notion: Notion,
  text: string,
  fetcher: typeof fetch = (...args) => fetch(...args),
): Promise<BarcodeResult> {
  const barcode = normalizeBarcode(text);
  if (!barcode) throw new ApiError(400, 'invalid_barcode', 'That is not a product barcode.');
  // A code saved by USDA or typed by hand may lack its leading zero.
  const short = barcode.length === 13 && barcode.startsWith('0') ? barcode.slice(1) : null;
  for (const code of short ? [barcode, short] : [barcode]) {
    const own = await notion.list('foods', { where: { barcode: code, archived: 'false' }, limit: 1 });
    if (own.items[0]) return { barcode, food: own.items[0] as Row<'foods'>, candidate: null };
  }
  // Codes starting with 0 are mostly North American, which USDA covers from the makers' own data.
  if (short && settings.USDA_API_KEY) {
    const found = await searchUsda(settings, short, true, fetcher).catch(() => []);
    const match = found.find((food) => food.barcode && normalizeBarcode(food.barcode) === barcode);
    if (match) return { barcode, food: null, candidate: { ...match, barcode } };
  }
  return { barcode, food: null, candidate: await openFoodFacts(settings, barcode, fetcher) };
}
