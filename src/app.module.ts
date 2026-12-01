import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { GLOBAL_RATE_LIMIT } from './common/rate-limits';
import { HealthController } from './health.controller';
import { AppVersionController } from './app-version.controller';
import { PrismaModule } from './common/prisma/prisma.module';
import { MailModule } from './common/mail/mail.module';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { CloudesModule } from './modules/cloudes/cloudes.module';
import { CategoriesModule } from './modules/categories/categories.module';
import { ListingsModule } from './modules/listings/listings.module';
import { ProductsModule } from './modules/products/products.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { FinanceModule } from './modules/finance/finance.module';
import { WishlistModule } from './modules/wishlist/wishlist.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { MessagesModule } from './modules/messages/messages.module';
import { CartModule } from './modules/cart/cart.module';
import { OrdersModule } from './modules/orders/orders.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AdminModule } from './modules/admin/admin.module';
import { AdvertisementsModule } from './modules/advertisements/advertisements.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { GeoModule } from './modules/geo/geo.module';
import { DevicesModule } from './modules/devices/devices.module';
import { UploadsModule } from './modules/uploads/uploads.module';
import { PaymentsModule } from './modules/payments/payments.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ThrottlerModule.forRoot(GLOBAL_RATE_LIMIT),
    PrismaModule,
    MailModule,
    AuthModule,
    UsersModule,
    CloudesModule,
    CategoriesModule,
    ListingsModule,
    ProductsModule,
    JobsModule,
    FinanceModule,
    WishlistModule,
    ReviewsModule,
    MessagesModule,
    CartModule,
    OrdersModule,
    NotificationsModule,
    AdminModule,
    AdvertisementsModule,
    DeliveryModule,
    GeoModule,
    DevicesModule,
    UploadsModule,
    PaymentsModule,
  ],
  controllers: [HealthController, AppVersionController],
  // Every route is rate limited per client IP (see common/rate-limits.ts); the auth
  // routes add a tighter limit of their own with @Throttle.
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
