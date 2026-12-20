import type { FoodCandidate } from '@fitness/shared';
import type { Settings } from './config.ts';
import { ApiError } from './errors.ts';

const TIMEOUT_MS = 10_000;

interface UsdaFood {
  fdcId: number;
  description: string;
  dataType: string;
  brandName?: string;
  brandOwner?: string;
  gtinUpc?: string;
  servingSize?: number;
  servingSizeUnit?: string;
  foodNutrients?: { nutrientId: number; value?: number }[];
}

// Nutrient ids in order of preference. Some foods only have calculated (Atwater) energy.
const ENERGY = [1008, 2048, 2047];
const PROTEIN = [1003];
const CARBS = [1005, 1050];
const FAT = [1004];

const unavailable = () =>
  new ApiError(503, 'usda_unavailable', 'The USDA food search is not available right now.');

function toCandidate(food: UsdaFood): FoodCandidate | null {
  const value = (ids: number[], max: number) => {
    for (const id of ids) {
      const found = food.foodNutrients?.find((n) => n.nutrientId === id)?.value;
      if (typeof found === 'number' && found >= 0 && found <= max) return found;
    }
    return null;
  };
  const calories = value(ENERGY, 1000);
  // Without calories an entry is not usable, and USDA has many such laboratory records.
  if (calories === null) return null;
  const unit = food.servingSizeUnit?.toLowerCase();
  const liquid = unit === 'ml' || unit === 'mlt';
  const measured = liquid || unit === 'g' || unit === 'grm';
  return {
    source: 'USDA',
    name: food.description.trim().slice(0, 200),
    brand: food.brandName?.trim() || food.brandOwner?.trim() || null,
    basis: liquid ? 'per 100 ml' : 'per 100 g',
    servingSize: (measured && food.servingSize) || null,
    sourceId: String(food.fdcId),
    barcode: food.gtinUpc?.trim() || null,
    calories,
    protein: value(PROTEIN, 100),
    carbs: value(CARBS, 100),
    fat: value(FAT, 100),
  };
}

export async function searchUsda(
  settings: Settings,
  query: string,
  branded: boolean,
  fetcher: typeof fetch = (...args) => fetch(...args),
): Promise<FoodCandidate[]> {
  if (!settings.USDA_API_KEY) {
    throw new ApiError(503, 'usda_not_configured', 'The USDA food search is not set up yet.');
  }
  let foods: UsdaFood[] | undefined;
  try {
    const res = await fetcher(`${settings.USDA_API_BASE || 'https://api.nal.usda.gov'}/fdc/v1/foods/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': settings.USDA_API_KEY },
      body: JSON.stringify({
        query,
        dataType: branded ? ['Branded'] : ['Foundation', 'SR Legacy'],
        pageSize: 30,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      console.warn(JSON.stringify({ event: 'usda_error', status: res.status }));
      throw unavailable();
    }
    ({ foods } = (await res.json()) as { foods?: UsdaFood[] });
  } catch {
    throw unavailable();
  }
  return (foods ?? []).map(toCandidate).filter((food) => food !== null);
}
