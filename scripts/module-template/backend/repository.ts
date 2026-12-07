import type { Prisma } from '../../../database/generated/client'

export class ItemRepository {
  constructor(private readonly db: Pick<Prisma.TransactionClient, '__DELEGATE__Item'>) {}
  count() { return this.db.__DELEGATE__Item.count() }
}
