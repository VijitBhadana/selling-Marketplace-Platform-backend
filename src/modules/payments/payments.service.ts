import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Payment } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CheckoutDto, PaymentMethodDto } from '../orders/dto';
import { OrderPlan } from '../orders/order-plan';
import { OrdersService } from '../orders/orders.service';
import { VerifyPaymentDto } from './dto';
import {
  capturePayment,
  checkoutSignatureValid,
  createOrder,
  fetchPayment,
  RazorpayError,
  RazorpayPayment,
  razorpayEnabled,
  razorpayKeyId,
  toPaise,
  webhookSignatureValid,
} from './razorpay';

/** An unpaid attempt for the same bucket list is reused for this long instead of making a new Razorpay order. */
const REUSE_ATTEMPT_MS = 30 * 60_000;

/** The payment doesn't match what we asked for — retrying won't fix it. */
class PaymentMismatch extends Error {}

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger('Payments');

  constructor(
    private prisma: PrismaService,
    private orders: OrdersService,
  ) {}

  config() {
    const enabled = razorpayEnabled();
    return { enabled, keyId: enabled ? razorpayKeyId() : null };
  }

  /**
   * Checks and prices the bucket list exactly like a cash checkout, then opens a Razorpay
   * order for it. Nothing is ordered yet — the orders are placed once the payment is confirmed.
   */
  async startCheckout(buyerId: string, dto: CheckoutDto) {
    if (!razorpayEnabled()) throw new ServiceUnavailableException('Online payment is not available right now.');
    if (dto.paymentMethod !== PaymentMethodDto.ONLINE) {
      throw new BadRequestException('Cash orders are placed directly, without Razorpay.');
    }

    const plan = await this.orders.buildPlan(buyerId, dto);
    const amountPaise = toPaise(plan.totalAmount);
    if (amountPaise < 100) throw new BadRequestException('Online payment needs an amount of at least ₹1.');

    // Pressing "Pay Online" again (after closing the Razorpay window) for the same bucket
    // list reuses the open attempt, so the buyer can't end up with two payable orders.
    const fingerprint = createHash('sha256').update(JSON.stringify({ ...plan, buyerName: null })).digest('hex');
    let payment = await this.prisma.payment.findFirst({
      where: { buyerId, status: 'CREATED', fingerprint, createdAt: { gte: new Date(Date.now() - REUSE_ATTEMPT_MS) } },
      orderBy: { createdAt: 'desc' },
    });

    if (!payment) {
      const id = randomUUID();
      let razorpayOrderId: string;
      try {
        razorpayOrderId = (await createOrder(amountPaise, id, { paymentId: id, buyerId })).id;
      } catch (err) {
        this.logger.error(`Could not create Razorpay order: ${(err as Error).message}`);
        throw new ServiceUnavailableException('Online payment is not available right now — please try again in a moment.');
      }
      payment = await this.prisma.payment.create({
        data: { id, buyerId, amount: amountPaise / 100, razorpayOrderId, plan: plan as any, fingerprint },
      });
    }

    const buyer = await this.prisma.user.findUnique({ where: { id: buyerId }, select: { name: true, email: true, phone: true } });
    const shops = plan.groups.map((g) => g.shopName);
    return {
      paymentId: payment.id,
      keyId: razorpayKeyId(),
      razorpayOrderId: payment.razorpayOrderId,
      amount: toPaise(Number(payment.amount)),
      currency: payment.currency,
      description: shops.length === 1 ? `Order at ${shops[0]}` : `Order at ${shops.length} shops`,
      prefill: { name: buyer?.name ?? '', email: buyer?.email ?? '', contact: buyer?.phone ?? '' },
    };
  }

  /** The Razorpay checkout's success callback, sent on by the buyer's browser / app. */
  async verify(buyerId: string, dto: VerifyPaymentDto) {
    const payment = await this.prisma.payment.findUnique({ where: { id: dto.paymentId } });
    if (!payment || payment.buyerId !== buyerId) throw new NotFoundException('Payment not found.');
    if (
      payment.razorpayOrderId !== dto.razorpayOrderId ||
      !checkoutSignatureValid(dto.razorpayOrderId, dto.razorpayPaymentId, dto.razorpaySignature)
    ) {
      throw new BadRequestException('We could not verify this payment here. If money was deducted, your order will appear in My Orders shortly.');
    }
    if (payment.status === 'PAID') return this.result(payment.id);

    let rp: RazorpayPayment;
    try {
      rp = await fetchPayment(dto.razorpayPaymentId);
    } catch (err) {
      this.logger.error(`Could not fetch payment ${dto.razorpayPaymentId}: ${(err as Error).message}`);
      throw new ServiceUnavailableException(
        'Payment received — we are confirming it. Your order will appear in My Orders in a minute.',
      );
    }
    try {
      await this.settle(payment, rp);
    } catch (err) {
      if (err instanceof PaymentMismatch) {
        this.logger.error(`Payment ${payment.id}: ${err.message}`);
        throw new BadRequestException('This payment does not match your order. Please contact support with your payment ID.');
      }
      throw err;
    }
    return this.result(payment.id);
  }

  /** Razorpay → us, server to server. Confirms payments even if the buyer closed the tab. */
  async handleWebhook(rawBody: Buffer | undefined, signature: string | undefined, body: any) {
    if (!rawBody || !signature || !webhookSignatureValid(rawBody, signature)) {
      throw new BadRequestException('Invalid webhook signature.');
    }
    const event: string = body?.event ?? '';
    const entity: RazorpayPayment | undefined = body?.payload?.payment?.entity;
    if (!entity?.order_id) return { ok: true };

    const payment = await this.prisma.payment.findUnique({ where: { razorpayOrderId: entity.order_id } });
    if (!payment) return { ok: true }; // Not a checkout of ours.

    if (event === 'payment.failed') {
      if (payment.status === 'CREATED') {
        await this.prisma.payment.update({
          where: { id: payment.id },
          data: { lastError: (entity.error_description ?? 'Payment failed').slice(0, 300) },
        });
      }
      return { ok: true };
    }

    if (['payment.captured', 'payment.authorized', 'order.paid'].includes(event) && payment.status === 'CREATED') {
      try {
        await this.settle(payment, entity);
      } catch (err) {
        // A mismatch won't get better on a retry — log it for the admin and acknowledge.
        // Anything else (DB / network) is rethrown so Razorpay retries the webhook later.
        if (err instanceof PaymentMismatch) this.logger.error(`Payment ${payment.id}: ${err.message}`);
        else throw err;
      }
    }
    return { ok: true };
  }

  /** Makes sure the money is captured for exactly this attempt, then places its orders. */
  private async settle(payment: Payment, rp: RazorpayPayment) {
    const expected = toPaise(Number(payment.amount));
    if (rp.order_id !== payment.razorpayOrderId) {
      throw new PaymentMismatch(`Razorpay payment ${rp.id} belongs to order ${rp.order_id}, not ${payment.razorpayOrderId}`);
    }
    if (rp.amount !== expected) {
      throw new PaymentMismatch(`Razorpay payment ${rp.id} is for ${rp.amount} paise, expected ${expected}`);
    }

    let status = rp.status;
    if (status === 'authorized') {
      try {
        status = (await capturePayment(rp.id, expected)).status;
      } catch (err) {
        // Captured meanwhile by the other path (webhook vs. callback) or auto-capture.
        if (!(err instanceof RazorpayError) || err.status !== 400) throw err;
        status = (await fetchPayment(rp.id)).status;
      }
    }
    if (status !== 'captured') {
      throw new BadRequestException('Your payment is not complete yet. If money was deducted, your order will be confirmed shortly.');
    }

    await this.confirm(payment.id, rp.id);
  }

  /** Places the attempt's orders exactly once, however many times the payment is reported. */
  private async confirm(paymentId: string, razorpayPaymentId: string) {
    const placed = await this.prisma.$transaction(
      async (tx) => {
        // The callback and the webhook can arrive together: only the one that flips the row
        // from CREATED places the orders; the other waits on the row lock, then finds it PAID.
        const claimed = await tx.payment.updateMany({
          where: { id: paymentId, status: 'CREATED' },
          data: { status: 'PAID', razorpayPaymentId, paidAt: new Date(), lastError: null },
        });
        if (claimed.count === 0) return null;

        const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
        const plan = payment.plan as unknown as OrderPlan;
        const orders = await this.orders.placeOrders(tx, payment.buyerId, plan, 'PAID');
        // The money is in, so the orders stand even if the bucket list changed meanwhile.
        await tx.cartItem.deleteMany({ where: { id: { in: plan.cartItemIds }, userId: payment.buyerId } });
        await tx.payment.update({ where: { id: paymentId }, data: { orderIds: orders.map((o) => o.id) } });
        return orders;
      },
      { timeout: 20_000 },
    );
    if (placed) {
      this.logger.log(`Payment ${paymentId} confirmed (${razorpayPaymentId}) → ${placed.length} order(s)`);
      await this.orders.afterOrdersPlaced(placed);
    }
  }

  private async result(paymentId: string) {
    const payment = await this.prisma.payment.findUniqueOrThrow({
      where: { id: paymentId },
      select: { status: true, orderIds: true, razorpayPaymentId: true },
    });
    return payment;
  }
}
