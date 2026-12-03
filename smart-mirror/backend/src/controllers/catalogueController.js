import { z } from 'zod';
import { AppError } from '../utils/AppError.js';

const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60);

export const listProductsQuery = z
  .object({
    category: slug.optional(),
    q: z.string().trim().max(80).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
  })
  .strict();

export const productParams = z.object({ id: slug });

export const createCatalogueController = (repo) => ({
  listCategories: async (_req, res) => {
    res.json({ items: await repo.listCategories() });
  },

  listProducts: async (req, res) => {
    const { category, q, limit, offset } = req.valid.query;
    const { items, total } = await repo.listProducts({ category, q: q || undefined, limit, offset });
    res.json({ items, total, limit, offset });
  },

  getProduct: async (req, res) => {
    const product = await repo.getProductById(req.valid.params.id);
    if (!product) throw AppError.notFound('Product not found');
    res.json(product);
  },
});
