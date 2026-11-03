import { z } from 'zod';

// Request and response shapes for /api/categories, what a ticket can be about (F-05).

export const categoryNameSchema = z
  .string()
  .trim()
  .min(2, 'Enter a category name.')
  .max(50, 'The name may be at most 50 characters long.');

export const categorySchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  isActive: z.boolean(),
});
export type Category = z.infer<typeof categorySchema>;

export const createCategoryRequestSchema = z.object({
  name: categoryNameSchema,
});
export type CreateCategoryRequest = z.infer<typeof createCategoryRequestSchema>;

/** An admin may rename a category, deactivate it, or both. */
export const updateCategoryRequestSchema = z
  .object({
    name: categoryNameSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Change at least one field.',
  });
export type UpdateCategoryRequest = z.infer<typeof updateCategoryRequestSchema>;
