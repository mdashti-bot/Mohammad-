/**
 * The Notion databases as the website and Worker see them.
 * `name` is the exact property name in Notion. Totals that Notion rolls up from other rows are left
 * out on purpose: its API only reads the first 25 linked rows, so totals are calculated from the rows.
 */

export type FieldKind =
  | 'title'
  | 'text'
  | 'number'
  | 'select'
  | 'multiSelect'
  | 'checkbox'
  | 'date'
  | 'datetime'
  | 'relation'
  | 'url'
  | 'formula'
  | 'files';

export interface Field {
  kind: FieldKind;
  name: string;
  required?: boolean;
  min?: number;
  max?: number;
  options?: readonly string[];
}

export interface Resource {
  /** Database title in Notion. */
  title: string;
  fields: Readonly<Record<string, Field>>;
  /** Field that identifies a row. Creating the same value twice returns the first row. */
  unique?: string;
  /** Field used for from/to filters and newest-first order. */
  dateField?: string;
}

const title = () => ({ kind: 'title' as const, name: 'Name', required: true });
const text = (name: string) => ({ kind: 'text' as const, name });
const num = (name: string, min = 0, max = 100_000) => ({ kind: 'number' as const, name, min, max });
const select = (name: string, ...options: string[]) => ({ kind: 'select' as const, name, options });
const multi = (name: string, ...options: string[]) => ({ kind: 'multiSelect' as const, name, options });
const check = (name: string) => ({ kind: 'checkbox' as const, name });
const date = (name: string) => ({ kind: 'date' as const, name });
const datetime = (name: string) => ({ kind: 'datetime' as const, name });
const relation = (name: string) => ({ kind: 'relation' as const, name });
const url = (name: string) => ({ kind: 'url' as const, name });
const formula = (name: string) => ({ kind: 'formula' as const, name });
const files = (name: string) => ({ kind: 'files' as const, name });
const required = <F extends Field>(field: F) => ({ ...field, required: true });

const macros = {
  calories: num('Calories'),
  protein: num('Protein (g)'),
  carbs: num('Carbs (g)'),
  fat: num('Fat (g)'),
};
const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
const MUSCLES = [
  'Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core',
];
const SCORE_STATES = ['Scored', 'Pending', 'Unscorable'];

export const resources = {
  profile: {
    title: 'User Profile',
    fields: {
      name: title(),
      birthDate: date('Birth Date'),
      heightCm: num('Height (cm)', 50, 260),
      language: select('Language', 'English', 'Arabic'),
      timeZone: text('Time Zone'),
      morningSync: text('Morning Sync'),
      eveningSync: text('Evening Sync'),
      weeklyWorkoutGoal: num('Weekly Workout Goal', 0, 14),
    },
  },
  goals: {
    title: 'Nutrition Goals',
    dateField: 'effectiveFrom',
    fields: {
      name: title(),
      effectiveFrom: required(date('Effective From')),
      ...macros,
      waterMl: num('Water (ml)'),
      profile: relation('Profile'),
    },
  },
  foods: {
    title: 'Food Database',
    fields: {
      name: title(),
      arabicName: text('Arabic Name'),
      brand: text('Brand'),
      category: select(
        'Category',
        'Meat & Poultry', 'Fish & Seafood', 'Eggs & Dairy', 'Grains & Legumes', 'Vegetables', 'Fruits',
        'Nuts & Seeds', 'Fats & Oils', 'Drinks', 'Other',
      ),
      basis: required(select('Basis', 'per 100 g', 'per 100 ml')),
      preparation: select('Preparation', 'Raw', 'Cooked', 'Not applicable'),
      calories: required(num('Calories', 0, 1000)),
      protein: required(num('Protein (g)', 0, 100)),
      carbs: required(num('Carbs (g)', 0, 100)),
      fat: required(num('Fat (g)', 0, 100)),
      servingSize: num('Serving Size'),
      source: select('Source', 'USDA', 'Product label', 'Barcode lookup', 'Custom'),
      sourceId: text('Source ID'),
      barcode: text('Barcode'),
      favorite: check('Favorite'),
      archived: check('Archived'),
    },
  },
  foodLog: {
    title: 'Daily Food Log',
    unique: 'entryId',
    dateField: 'date',
    fields: {
      name: title(),
      date: required(date('Date')),
      day: relation('Day'),
      meal: select('Meal', ...MEALS),
      food: relation('Food'),
      savedMeal: relation('Saved Meal'),
      recipe: relation('Recipe'),
      amount: num('Amount'),
      unit: select('Unit', 'g', 'ml', 'serving'),
      ...macros,
      entryId: required(text('Entry ID')),
    },
  },
  savedMeals: {
    title: 'Saved Meals',
    fields: {
      name: title(),
      meal: select('Meal', ...MEALS),
      foods: relation('Foods'),
      ingredients: text('Ingredients'),
      ...macros,
      favorite: check('Favorite'),
      archived: check('Archived'),
    },
  },
  recipes: {
    title: 'Recipes',
    fields: {
      name: title(),
      foods: relation('Foods'),
      ingredients: text('Ingredients'),
      cookedWeight: num('Cooked Weight (g)'),
      servings: num('Servings', 0, 1000),
      ...macros,
      instructions: text('Instructions'),
      favorite: check('Favorite'),
      archived: check('Archived'),
      caloriesPer100g: formula('Calories per 100 g'),
      proteinPer100g: formula('Protein per 100 g'),
      carbsPer100g: formula('Carbs per 100 g'),
      fatPer100g: formula('Fat per 100 g'),
    },
  },
  programs: {
    title: 'Workout Programs',
    fields: {
      name: title(),
      program: text('Program'),
      order: num('Order', 0, 1000),
      weekday: select(
        'Weekday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday',
      ),
      exercises: relation('Exercises'),
      plan: text('Plan'),
      active: check('Active'),
      notes: text('Notes'),
    },
  },
  exercises: {
    title: 'Exercises',
    fields: {
      name: title(),
      arabicName: text('Arabic Name'),
      muscleGroup: required(select('Muscle Group', ...MUSCLES)),
      primaryMuscle: text('Primary Muscle'),
      secondaryMuscles: multi('Secondary Muscles', ...MUSCLES, 'Forearms'),
      equipment: relation('Equipment'),
      movementPattern: select(
        'Movement Pattern',
        'Horizontal push', 'Incline push', 'Vertical push', 'Horizontal pull', 'Vertical pull', 'Squat',
        'Hinge', 'Lunge', 'Fly', 'Isolation', 'Core',
      ),
      difficulty: select('Difficulty', 'Beginner', 'Intermediate', 'Advanced'),
      instructions: text('Instructions'),
      arabicInstructions: text('Arabic Instructions'),
      video: url('Video'),
      defaultRest: num('Default Rest (s)', 0, 3600),
      preferred: check('Preferred'),
      custom: check('Custom'),
      archived: check('Archived'),
    },
  },
  equipment: {
    title: 'Equipment',
    fields: {
      name: title(),
      arabicName: text('Arabic Name'),
      type: required(
        select('Type', 'Machine', 'Smith Machine', 'Barbell', 'Dumbbell', 'Cable', 'Bodyweight', 'Other'),
      ),
      available: check('Available'),
      favorite: check('Favorite'),
      notes: text('Notes'),
    },
  },
  sessions: {
    title: 'Workout Sessions',
    unique: 'entryId',
    dateField: 'date',
    fields: {
      name: title(),
      date: required(date('Date')),
      program: relation('Program'),
      day: relation('Day'),
      status: select('Status', 'In progress', 'Completed', 'Skipped'),
      startedAt: datetime('Started At'),
      endedAt: datetime('Ended At'),
      sessionRpe: num('Session RPE', 1, 10),
      workoutStrain: num('Workout Strain', 0, 21),
      averageHr: num('Average HR', 0, 260),
      caloriesBurned: num('Calories Burned'),
      whoopWorkoutId: text('WHOOP Workout ID'),
      summary: text('Summary'),
      notes: text('Notes'),
      entryId: required(text('Entry ID')),
      durationMin: formula('Duration (min)'),
    },
  },
  sets: {
    title: 'Workout Sets',
    unique: 'entryId',
    dateField: 'date',
    fields: {
      name: title(),
      date: required(date('Date')),
      session: required(relation('Session')),
      exercise: required(relation('Exercise')),
      equipment: relation('Equipment'),
      setNumber: num('Set Number', 1, 100),
      setType: select('Set Type', 'Warm-up', 'Working', 'Drop set'),
      weightKg: num('Weight (kg)', 0, 1000),
      reps: num('Reps', 0, 1000),
      rpe: num('RPE', 1, 10),
      restSeconds: num('Rest (s)', 0, 3600),
      completed: check('Completed'),
      personalRecord: check('Personal Record'),
      notes: text('Notes'),
      entryId: required(text('Entry ID')),
      volumeKg: formula('Volume (kg)'),
      estimated1rmKg: formula('Estimated 1RM (kg)'),
    },
  },
  measurements: {
    title: 'Body Measurements',
    unique: 'date',
    dateField: 'date',
    fields: {
      name: title(),
      date: required(date('Date')),
      weightKg: num('Weight (kg)', 20, 400),
      waistCm: num('Waist (cm)', 20, 300),
      chestCm: num('Chest (cm)', 20, 300),
      armCm: num('Arm (cm)', 10, 100),
      thighCm: num('Thigh (cm)', 10, 150),
      bodyFat: num('Body Fat (%)', 1, 80),
      bodyFatMethod: select('Body Fat Method', 'Smart scale', 'Calipers', 'DEXA', 'Other'),
      /** File names. The files themselves go through `/body/photo`. */
      photos: files('Progress Photos'),
      notes: text('Notes'),
    },
  },
  recovery: {
    title: 'WHOOP Recovery',
    unique: 'whoopCycleId',
    dateField: 'date',
    fields: {
      name: title(),
      date: required(date('Date')),
      day: relation('Day'),
      sleep: relation('Sleep'),
      recovery: num('Recovery (%)', 0, 100),
      hrvMs: num('HRV (ms)', 0, 1000),
      restingHr: num('Resting HR', 0, 260),
      spo2: num('SpO2 (%)', 0, 100),
      skinTempC: num('Skin Temp (C)', 0, 60),
      scoreState: select('Score State', ...SCORE_STATES),
      whoopCycleId: required(text('WHOOP Cycle ID')),
    },
  },
  sleep: {
    title: 'Sleep Records',
    unique: 'whoopSleepId',
    dateField: 'date',
    fields: {
      name: title(),
      date: required(date('Date')),
      day: relation('Day'),
      start: datetime('Start'),
      end: datetime('End'),
      performance: num('Sleep Performance (%)', 0, 100),
      efficiency: num('Efficiency (%)', 0, 100),
      consistency: num('Consistency (%)', 0, 100),
      lightMin: num('Light (min)', 0, 1440),
      deepMin: num('Deep (min)', 0, 1440),
      remMin: num('REM (min)', 0, 1440),
      awakeMin: num('Awake (min)', 0, 1440),
      nap: check('Nap'),
      scoreState: select('Score State', ...SCORE_STATES),
      whoopSleepId: required(text('WHOOP Sleep ID')),
      durationH: formula('Duration (h)'),
    },
  },
  days: {
    title: 'Daily Activity',
    unique: 'date',
    dateField: 'date',
    fields: {
      name: title(),
      date: required(date('Date')),
      goal: relation('Nutrition Goal'),
      waterMl: num('Water (ml)'),
      sleepHours: num('Sleep Hours', 0, 24),
      sleepQuality: num('Sleep Quality', 1, 5),
      restDay: check('Rest Day'),
      soreness: num('Soreness', 1, 5),
      fatigue: num('Fatigue', 1, 5),
      energy: num('Energy', 1, 5),
      dayStrain: num('Day Strain', 0, 21),
      caloriesBurned: num('Calories Burned'),
      averageHr: num('Average HR', 0, 260),
      maxHr: num('Max HR', 0, 260),
      whoopCycleId: text('WHOOP Cycle ID'),
      notes: text('Notes'),
    },
  },
  achievements: {
    title: 'Achievements',
    unique: 'entryId',
    dateField: 'dateEarned',
    fields: {
      name: title(),
      arabicName: text('Arabic Name'),
      type: select(
        'Type',
        'Personal record', 'Workout streak', 'Nutrition consistency', 'Protein target',
        'Weekly workout goal', 'Monthly achievement',
      ),
      dateEarned: required(date('Date Earned')),
      value: num('Value', 0, 10_000_000),
      unit: text('Unit'),
      exercise: relation('Exercise'),
      equipment: relation('Equipment'),
      session: relation('Session'),
      entryId: required(text('Entry ID')),
    },
  },
} satisfies Record<string, Resource>;

export type ResourceKey = keyof typeof resources;

type ValueOf<K extends FieldKind> = K extends 'number' | 'formula'
  ? number | null
  : K extends 'checkbox'
    ? boolean
    : K extends 'relation' | 'multiSelect' | 'files'
      ? string[]
      : string | null;

export type FieldValue = number | boolean | string | string[] | null;
export type Values = Record<string, FieldValue>;

/** A row as the API returns it, for example `Row<'foods'>`. */
export type Row<R extends ResourceKey = ResourceKey> = { id: string } & {
  [F in keyof (typeof resources)[R]['fields']]: (typeof resources)[R]['fields'][F] extends {
    kind: infer K extends FieldKind;
  }
    ? ValueOf<K>
    : never;
};

export const isResourceKey = (key: string): key is ResourceKey => Object.hasOwn(resources, key);
export const resourceOf = (key: ResourceKey): Resource => resources[key];
