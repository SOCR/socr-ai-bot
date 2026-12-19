import { z } from 'zod';
import type { DataRow } from './dataExplorer';
import type { UploadedDataset } from './dataUpload';

const finite = z.number().finite();
export const variableSchema = z.object({
  name: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,39}$/, 'Use a letter followed by letters, numbers or underscores (max 40).'),
  type: z.enum(['normal', 'uniform', 'categorical', 'binary']),
  mean: finite.default(50), sd: finite.positive().default(10),
  min: finite.min(-1e9).default(0), max: finite.max(1e9).default(100),
  integer: z.boolean().default(false),
  labels: z.array(z.string().trim().min(1).max(80)).max(20).default(['A', 'B']),
  weights: z.array(finite.nonnegative().max(1e6)).max(20).default([1, 1]),
  probability: finite.min(0).max(1).default(0.5),
  missing: finite.min(0).max(100).default(0),
  correlateWith: z.string().default(''), rho: finite.min(-1).max(1).default(0),
}).strict();
export type CohortVariable = z.infer<typeof variableSchema>;
export const recipeSchema = z.object({
  version: z.literal(1), name: z.string().trim().min(1).max(80),
  rows: finite.int().min(1).max(10000), seed: finite.int().min(0).max(4294967295),
  variables: z.array(variableSchema).min(1).max(30),
  constraints: z.array(z.object({
    left: z.string(), operator: z.enum(['<', '<=', '>', '>=']),
    right: z.string(), // another numeric column
  }).strict()).max(30),
}).strict().superRefine((recipe, ctx) => {
  const error = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  const names = recipe.variables.map(v => v.name);
  if (new Set(names).size !== names.length) error('Variable names must be unique.');
  const reserved = new Set(['if', 'else', 'repeat', 'while', 'function', 'for', 'in', 'next', 'break', 'TRUE', 'FALSE', 'NULL', 'Inf', 'NaN', 'NA', 'NA_integer_', 'NA_real_', 'NA_complex_', 'NA_character_']);
  if (names.some(name => reserved.has(name))) error('Variable names cannot be reserved R words, such as if, NA or TRUE.');
  const numeric = (v?: CohortVariable) => v && ['normal', 'uniform'].includes(v.type);
  recipe.variables.forEach((v, index) => {
    if (numeric(v)) {
      if (v.min >= v.max) error(`${v.name}: minimum must be below maximum.`);
      if (v.integer && Math.ceil(v.min) > Math.floor(v.max)) error(`${v.name}: bounds contain no integer.`);
      if (v.type === 'normal' && (Math.abs(v.mean) > 1e9 || v.sd > 1e9)) error(`${v.name}: mean and standard deviation must be within 1 billion.`);
    }
    if (v.type === 'categorical' && (v.labels.length < 2 || new Set(v.labels).size !== v.labels.length ||
      v.labels.length !== v.weights.length || v.weights.reduce((a, b) => a + b, 0) <= 0)) {
      error(`${v.name}: provide 2–20 unique labels and one nonnegative weight per label, with a positive total.`);
    }
    if (v.correlateWith && (v.type !== 'normal' || !recipe.variables.slice(0, index).some(p => p.name === v.correlateWith && p.type === 'normal'))) {
      error(`${v.name}: correlation must reference an earlier normal variable.`);
    }
  });
  for (const c of recipe.constraints) {
    if (c.left === c.right || !numeric(recipe.variables.find(v => v.name === c.left)) || !numeric(recipe.variables.find(v => v.name === c.right))) {
      error('Each constraint must compare two different numeric variables.');
    }
  }
});
export type CohortRecipe = z.infer<typeof recipeSchema>;
export interface CohortResult { recipe: CohortRecipe; data: DataRow[]; attempts: number }
export interface CohortWorkspace { recipe: CohortRecipe; result: CohortResult | null }
export const initialCohortWorkspace = (): CohortWorkspace => ({ recipe: defaultRecipe(), result: null });

export function cohortDataset(result: CohortResult): UploadedDataset & { summary: string } {
  return { name: `${result.recipe.name} (synthetic)`, rows: result.data.length, columns: result.recipe.variables.length, data: result.data,
    summary: `Fictional synthetic cohort: ${result.data.length} rows. Variables: ${result.recipe.variables.map(v => `${v.name} (${v.type})`).join(', ')}. Seed ${result.recipe.seed}. Not real patient data.` };
}

export function makeVariable(name: string, changes: Partial<CohortVariable> = {}): CohortVariable {
  return variableSchema.parse({ name, type: 'normal', ...changes });
}
export function defaultRecipe(): CohortRecipe {
  return { version: 1, name: 'Fictional patient cohort', rows: 500, seed: 42,
    variables: [
      makeVariable('age', { mean: 50, sd: 15, min: 18, max: 90, integer: true }),
      makeVariable('systolic_bp', { mean: 125, sd: 18, min: 80, max: 200, correlateWith: 'age', rho: 0.6 }),
      makeVariable('disease', { type: 'binary', probability: 0.2 }),
      makeVariable('group', { type: 'categorical', labels: ['Control', 'Treatment'], missing: 10 }),
    ], constraints: [] };
}

// Mulberry32 + Box–Muller: all randomness, including missingness, follows the recipe seed.
function randomSource(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function generateCohort(input: unknown): CohortResult {
  const recipe = recipeSchema.parse(input);
  const random = randomSource(recipe.seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const data: DataRow[] = [];
  const limit = Math.min(100000, recipe.rows * 100 + 1000);
  let attempts = 0;
  while (data.length < recipe.rows && attempts < limit) {
    attempts++;
    const row: DataRow = {};
    const latent: Record<string, number> = {};
    let accepted = true;
    for (const v of recipe.variables) {
      let value: string | number;
      if (v.type === 'normal' || v.type === 'uniform') {
        if (v.type === 'normal') {
          const noise = normal();
          const z = v.correlateWith ? v.rho * latent[v.correlateWith] + Math.sqrt(1 - v.rho ** 2) * noise : noise;
          latent[v.name] = z;
          value = v.mean + v.sd * z;
          if (value < v.min || value > v.max) { accepted = false; break; }
          if (v.integer) value = Math.max(Math.ceil(v.min), Math.min(Math.floor(v.max), Math.round(value)));
        } else {
          value = v.integer ? Math.ceil(v.min) + Math.floor(random() * (Math.floor(v.max) - Math.ceil(v.min) + 1)) : v.min + random() * (v.max - v.min);
        }
      } else if (v.type === 'binary') value = random() < v.probability ? 1 : 0;
      else {
        let target = random() * v.weights.reduce((a, b) => a + b, 0);
        let index = 0;
        while (index < v.weights.length - 1 && target >= v.weights[index]) { target -= v.weights[index]; index++; }
        value = v.labels[index];
      }
      row[v.name] = value;
    }
    if (accepted && recipe.constraints.every(c => {
      const left = row[c.left] as number, right = row[c.right] as number;
      return c.operator === '<' ? left < right : c.operator === '<=' ? left <= right : c.operator === '>' ? left > right : left >= right;
    })) data.push(row);
  }
  if (data.length !== recipe.rows) throw new Error(`Could only generate ${data.length} of ${recipe.rows} rows after ${attempts.toLocaleString()} attempts. Widen bounds or relax conflicting/rare constraints.`);
  // Exact rounded count, sampled without replacement independently for each column.
  for (const v of recipe.variables) {
    const indices = Array.from({ length: recipe.rows }, (_, i) => i);
    const count = Math.round(recipe.rows * v.missing / 100);
    for (let i = 0; i < count; i++) {
      const j = i + Math.floor(random() * (recipe.rows - i));
      [indices[i], indices[j]] = [indices[j], indices[i]];
      data[indices[i]][v.name] = null;
    }
  }
  return { recipe, data, attempts };
}

export function observedCorrelation(data: DataRow[], left: string, right: string): number | null {
  const pairs = data.filter(row => typeof row[left] === 'number' && typeof row[right] === 'number');
  if (pairs.length < 2) return null;
  const x = pairs.map(r => r[left] as number), y = pairs.map(r => r[right] as number);
  const mx = x.reduce((a, b) => a + b, 0) / x.length, my = y.reduce((a, b) => a + b, 0) / y.length;
  const xx = x.reduce((a, b) => a + (b - mx) ** 2, 0), yy = y.reduce((a, b) => a + (b - my) ** 2, 0);
  return xx && yy ? x.reduce((a, b, i) => a + (b - mx) * (y[i] - my), 0) / Math.sqrt(xx * yy) : null;
}

export function parseRecipe(text: string): CohortRecipe {
  return recipeSchema.parse(JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')));
}
export function cohortError(error: unknown): string {
  return error instanceof z.ZodError ? error.issues.map(i => `${i.path.length ? `${i.path.join('.')}: ` : ''}${i.message}`).slice(0, 5).join(' ') : error instanceof Error ? error.message : 'Could not generate cohort.';
}
