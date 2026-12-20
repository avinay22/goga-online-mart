import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { adminGuard } from '../middleware/admin.js';
import { sellerNextBill } from '../services/seller-bills.js';

export const sellerPreviewQuery = z.object({ sellerId: z.string().uuid() }).strict();

// Finance view of what one seller's next bill will contain. It uses the same rules as bill creation
// (partial complaint holds, configured claim window, seller-borne refunds), so a preview can
// match the bill that follows it when the underlying data is unchanged.
export function registerSellerPreview(app: FastifyInstance, pool: Pool, pepper: string, clock: () => number) {
  app.get('/admin/seller-settlements/preview',
    { preHandler: adminGuard(pool, pepper, clock, ['finance']) }, async (req, reply) => {
      reply.header('Cache-Control', 'private, no-store');
      const { sellerId } = sellerPreviewQuery.parse(req.query);
      return sellerNextBill(pool, sellerId, new Date(clock()));
    });
}
