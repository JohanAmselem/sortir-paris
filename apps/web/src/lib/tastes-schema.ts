import { z } from 'zod'
import { cleanTastes, type Tastes } from './tastes'

const slugs = z.array(z.string().max(40)).max(30).optional()

/** Goûts reçus d'un formulaire : les valeurs inconnues sont ignorées, jamais enregistrées. */
export const tastesSchema = z
  .object({ categories: slugs, genres: slugs, family: z.boolean().optional(), zones: slugs, budget: z.enum(['any', '20', 'free']).optional() })
  .transform((v): Tastes => cleanTastes(v))
