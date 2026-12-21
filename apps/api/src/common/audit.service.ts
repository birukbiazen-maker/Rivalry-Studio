import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { logger } from './logger';
import { PrismaService, type Tx } from './prisma.service';

export interface AuditEntry {
  actorId: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry, tx?: Tx) {
    const db = tx ?? this.prisma;
    try {
      await db.auditLog.create({
        data: {
          actorId: entry.actorId,
          action: entry.action,
          targetType: entry.targetType,
          targetId: entry.targetId,
          metadata: (entry.metadata ?? {}) as Prisma.InputJsonValue,
          ip: entry.ip ?? null,
        },
      });
    } catch (err) {
      // Inside a transaction the caller must see the failure; outside, never block the request.
      if (tx) throw err;
      logger.error({ err, entry }, 'audit log write failed');
    }
  }
}
