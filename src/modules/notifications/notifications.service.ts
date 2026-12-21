import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PUBLICLY_VISIBLE_USER } from '../../common/visibility';

const EPOCH = new Date(0);

// Only products buyers can actually open: live shops of sellers the admin hasn't suspended.
const LIVE_PRODUCT: Prisma.ProductWhereInput = { listing: { status: 'ACTIVE', seller: PUBLICLY_VISIBLE_USER } };

@Injectable()
export class NotificationsService {
  constructor(private prisma: PrismaService) {}

  async list(userId: string, role: string) {
    // Sellers and delivery partners only get persisted alerts (orders, delivery requests...).
    if (role === 'SELLER' || role === 'DELIVERY') {
      const items = await this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: {
          job: { select: { id: true, title: true, companyName: true } },
          // Financing Cloude alerts link to the agency's shop page.
          listing: { select: { id: true, shopName: true, title: true } },
          // "New order received": which items were ordered (names are snapshotted on the order).
          order: { select: { items: { select: { productName: true, quantity: true, bookingDetails: true } } } },
        },
      });
      await this.prisma.notification.updateMany({
        where: { userId, read: false },
        data: { read: true },
      });
      // Only the names and counts go out — a booking's quantity is its units (rooms × nights),
      // so it's flagged rather than shown as "6×".
      return items.map(({ order, ...item }) => ({
        ...item,
        orderItems:
          order?.items.map((line) => ({ name: line.productName, quantity: line.quantity, isBooking: line.bookingDetails != null })) ??
          null,
      }));
    }

    // Buyers get a live "latest products" feed instead of persisted rows —
    // "seen" state is tracked via User.notificationsSeenAt, bumped below. Mixed
    // in are their persisted alerts (e.g. "interview scheduled" from a recruiter).
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { notificationsSeenAt: true } });
    const seenAt = user?.notificationsSeenAt ?? EPOCH;

    const [alerts, products] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: {
          job: { select: { id: true, title: true, companyName: true } },
          // Financing Cloude alerts link to the agency's shop page.
          listing: { select: { id: true, shopName: true, title: true } },
        },
      }),
      this.prisma.product.findMany({
        where: LIVE_PRODUCT,
        orderBy: { createdAt: 'desc' },
        take: 30,
        include: { listing: { select: { id: true, shopName: true, title: true, coverImageUrl: true } } },
      }),
    ]);

    await Promise.all([
      this.prisma.user.update({ where: { id: userId }, data: { notificationsSeenAt: new Date() } }),
      this.prisma.notification.updateMany({ where: { userId, read: false }, data: { read: true } }),
    ]);

    const productItems = products.map((p) => ({
      id: p.id,
      type: 'NEW_PRODUCT' as const,
      title: 'New product added',
      body: `${p.name} is now available at ${p.listing.shopName || p.listing.title}`,
      image: p.imageUrl || p.listing.coverImageUrl,
      listingId: p.listing.id,
      createdAt: p.createdAt,
      isNew: p.createdAt > seenAt,
    }));

    return [...alerts, ...productItems]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 30);
  }

  async unreadCount(userId: string, role: string) {
    if (role === 'SELLER' || role === 'DELIVERY') {
      const count = await this.prisma.notification.count({ where: { userId, read: false } });
      return { count };
    }

    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { notificationsSeenAt: true } });
    const seenAt = user?.notificationsSeenAt ?? EPOCH;
    const [newProducts, unreadAlerts] = await Promise.all([
      this.prisma.product.count({ where: { ...LIVE_PRODUCT, createdAt: { gt: seenAt } } }),
      this.prisma.notification.count({ where: { userId, read: false } }),
    ]);
    return { count: newProducts + unreadAlerts };
  }
}
