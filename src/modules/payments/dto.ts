import { IsString, IsUUID, MaxLength } from 'class-validator';

/** What Razorpay's checkout hands back on success, plus our payment attempt's id. */
export class VerifyPaymentDto {
  @IsUUID()
  paymentId: string;

  @IsString()
  @MaxLength(64)
  razorpayOrderId: string;

  @IsString()
  @MaxLength(64)
  razorpayPaymentId: string;

  @IsString()
  @MaxLength(256)
  razorpaySignature: string;
}
