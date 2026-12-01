import { Injectable, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { pushEnabled, sendPush } from '../push/fcm';

// Supabase's pooler closes idle connections; the next query on one fails with
// P1017 ("Server has closed the connection") and Prisma reconnects right after.
// Reads are safe to replay once. Writes are never retried — the first attempt
// may already have committed.
const READ_ACTIONS = new Set<Prisma.PrismaAction>([
  'findUnique',
  'findUniqueOrThrow',
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'count',
  'aggregate',
  'groupBy',
]);

function isClosedConnection(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P1017';
}

type NotificationRow = {
  id?: string;
  userId?: string;
  type?: string;
  title?: string;
  body?: string;
  orderId?: string | null;
  jobId?: string | null;
  listingId?: string | null;
};

// A notification written inside a transaction only counts once the transaction commits.
const PUSH_DELAY_MS = 1500;

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super();
    // $use is deprecated in favour of client extensions, but $extends returns a
    // new client and can't be applied to this injected subclass.
    this.$use(async (params, next) => {
      try {
        const result = await next(params);
        if (params.model === 'Notification' && (params.action === 'create' || params.action === 'createMany')) {
          this.pushNotifications(params.action, params.args?.data, result);
        }
        return result;
      } catch (err) {
        if (!params.runInTransaction && READ_ACTIONS.has(params.action) && isClosedConnection(err)) {
          return next(params);
        }
        throw err;
      }
    });
  }

  /**
   * Every in-app notification (order placed, delivery request, job application, interview,
   * finance decision...) also goes to the person's phone as a push — off until
   * FIREBASE_SERVICE_ACCOUNT is set. Runs after the write, never blocks or fails it.
   */
  private pushNotifications(action: string, data: unknown, result: unknown) {
    if (!pushEnabled()) return;
    const rows = (Array.isArray(data) ? data : [data]) as NotificationRow[];
    setTimeout(() => {
      void (async () => {
        for (const row of rows) {
          if (!row?.userId || !row.title) continue;
          // A single create inside a rolled-back transaction leaves no row — no push then.
          if (action === 'create') {
            const id = (result as NotificationRow | undefined)?.id;
            if (id && !(await this.notification.findUnique({ where: { id }, select: { id: true } }).catch(() => null))) continue;
          }
          await sendPush(this, [row.userId], {
            title: row.title,
            body: row.body ?? '',
            data: { type: row.type, orderId: row.orderId, jobId: row.jobId, listingId: row.listingId },
          });
        }
      })();
    }, PUSH_DELAY_MS);
  }

  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
