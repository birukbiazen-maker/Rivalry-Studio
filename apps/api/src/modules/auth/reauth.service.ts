import { Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors';
import { PrismaService } from '../../common/prisma.service';
import { RedisService } from '../../common/redis.service';
import { verifyPassword } from './password';

const CONFIRMED_SEC = 10 * 60;

/**
 * "Is it really you?", asked before an account is deleted or its email changes. Most fans
 * answer with their password; someone who signs in with Telegram has none, and answers by
 * confirming there a moment earlier (TelegramAuthService). That counts for ten minutes, in
 * the browser that did it.
 */
@Injectable()
export class ReauthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  private key = (familyId: string) => `telegram:confirmed:${familyId}`;

  async confirmed(userId: string, familyId: string) {
    await this.redis.client.set(this.key(familyId), userId, 'EX', CONFIRMED_SEC);
  }

  async assert(user: { id: string; passwordHash: string | null }, sessionId: string, password: string | undefined, wrongPassword: () => AppError) {
    if (user.passwordHash) {
      if (!password || !(await verifyPassword(user.passwordHash, password))) throw wrongPassword();
      return;
    }
    // A session keeps its family when its tokens are renewed.
    const session = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { userId: true, familyId: true } });
    const by = session?.userId === user.id ? await this.redis.client.get(this.key(session.familyId)) : null;
    if (by !== user.id) throw new AppError(403, 'confirm_with_telegram', 'Confirm with Telegram first.');
  }
}
