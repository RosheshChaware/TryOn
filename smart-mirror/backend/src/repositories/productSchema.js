/**
 * Canonical product + category shapes. The catalogue file is validated against
 * these on load, so a malformed catalogue fails at boot rather than in the UI.
 */
import { z } from 'zod';

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'must be a kebab-case slug');

// Relative "/media/..." paths (served by this API) or absolute https URLs (CDN).
const assetUrl = z
  .string()
  .refine((v) => v.startsWith('/media/') || /^https:\/\//.test(v), 'must be /media/... or https://');

export const categorySchema = z.object({
  slug,
  label: z.string().min(1).max(40),
});

export const productSchema = z.object({
  id: slug,
  name: z.string().min(1).max(80),
  category: slug,
  price: z.object({
    amount: z.number().nonnegative(),
    currency: z.string().length(3),
  }),
  description: z.string().max(400).default(''),
  colors: z.array(z.string().min(1).max(30)).max(12).default([]),
  sizes: z.array(z.string().min(1).max(10)).max(12).default([]),
  // Display image for the catalogue card. null => UI shows a placeholder.
  image: assetUrl.nullable().default(null),
  tryOn: z.object({
    // Legacy descriptive text for garment styling and fallback tag inference.
    prompt: z.string().min(10).max(500),
    // Clean garment photo (JPEG/PNG/WebP, >=512px, plain background).
    referenceImage: assetUrl.nullable().default(null),
    // Tailored 3D garment asset (.glb or .gltf under /media/models/...).
    model3d: assetUrl.nullable().default(null),
  }),
  tags: z.array(z.string().max(30)).max(10).default([]),
});

export const catalogueSchema = z
  .object({
    categories: z.array(categorySchema).min(1),
    products: z.array(productSchema),
  })
  .superRefine((cat, ctx) => {
    const slugs = new Set(cat.categories.map((c) => c.slug));
    const ids = new Set();
    cat.products.forEach((p, i) => {
      if (!slugs.has(p.category)) {
        ctx.addIssue({ code: 'custom', path: ['products', i, 'category'], message: `unknown category "${p.category}"` });
      }
      if (ids.has(p.id)) {
        ctx.addIssue({ code: 'custom', path: ['products', i, 'id'], message: `duplicate id "${p.id}"` });
      }
      ids.add(p.id);
    });
  });
