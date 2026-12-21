import { Body, Controller, Get, Headers, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CheckoutDto } from '../orders/dto';
import { VerifyPaymentDto } from './dto';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private payments: PaymentsService) {}

  /** Whether "Pay Online" goes through Razorpay, and the public key id for its checkout. */
  @Get('config')
  config() {
    return this.payments.config();
  }

  /** Same body as /orders/checkout with paymentMethod ONLINE — returns what Razorpay's checkout needs. */
  @UseGuards(JwtAuthGuard)
  @Post('checkout')
  checkout(@Req() req: any, @Body() dto: CheckoutDto) {
    return this.payments.startCheckout(req.user.userId, dto);
  }

  @UseGuards(JwtAuthGuard)
  @Post('verify')
  verify(@Req() req: any, @Body() dto: VerifyPaymentDto) {
    return this.payments.verify(req.user.userId, dto);
  }

  /** Razorpay webhooks. Authenticated by the X-Razorpay-Signature over the raw body (see main.ts). */
  @Post('webhook')
  @HttpCode(200)
  webhook(@Req() req: any, @Headers('x-razorpay-signature') signature?: string) {
    return this.payments.handleWebhook(req.rawBody, signature, req.body);
  }
}
