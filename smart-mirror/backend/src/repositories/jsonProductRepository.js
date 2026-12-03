/**
 * File-backed product repository.
 *
 * Every repository implementation (this one, a future Supabase one, …) exposes
 * the same async interface so controllers never care where data lives:
 *
 *   listCategories(): Promise<Array<{ slug, label, count }>>
 *   listProducts({ category?, q?, limit, offset }): Promise<{ items, total }>
 *   getProductById(id): Promise<Product | null>
 */
import { readFile } from 'node:fs/promises';
import { catalogueSchema } from './productSchema.js';

const normalise = (s) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

export async function createJsonProductRepository(filePath) {
  const raw = JSON.parse(await readFile(filePath, 'utf8'));
  const parsed = catalogueSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues
      .slice(0, 10)
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid catalogue in ${filePath}:\n${details}`);
  }

  const { categories, products } = parsed.data;
  const byId = new Map(products.map((p) => [p.id, p]));
  const categoryLabel = new Map(categories.map((c) => [c.slug, c.label]));

  // Pre-compute a search haystack per product.
  const haystack = new Map(
    products.map((p) => [
      p.id,
      normalise([p.name, p.description, categoryLabel.get(p.category), ...p.colors, ...p.tags].join(' ')),
    ]),
  );

  return {
    async listCategories() {
      return categories.map((c) => ({
        ...c,
        count: products.filter((p) => p.category === c.slug).length,
      }));
    },

    async listProducts({ category, q, limit = 50, offset = 0 } = {}) {
      let result = products;
      if (category) result = result.filter((p) => p.category === category);
      if (q) {
        const terms = normalise(q).split(/\s+/).filter(Boolean);
        result = result.filter((p) => terms.every((t) => haystack.get(p.id).includes(t)));
      }
      return { total: result.length, items: result.slice(offset, offset + limit) };
    },

    async getProductById(id) {
      return byId.get(id) ?? null;
    },
  };
}
