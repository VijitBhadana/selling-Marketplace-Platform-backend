// A checked, priced bucket list, ready to become orders. Cash orders are placed from it at
// once; an online checkout stores it on the Payment row and places it only once Razorpay
// confirms the money — so it must stay plain JSON (no Dates, no Decimals).

export type OrderPlanLine = {
  productId: string;
  productName: string;
  unitPrice: number;
  quantity: number;
  bookingDetails?: Record<string, unknown>;
};

/** One shop's share of the bucket list — becomes one Order. */
export type OrderPlanGroup = {
  listingId: string;
  sellerId: string;
  shopName: string;
  isBooking: boolean;
  channel: 'TAKEAWAY' | 'DELIVERY' | 'DINE_IN' | 'SERVICE' | 'BOOKING';
  /** Takeaway / dine-in / service: counted from when the order is placed, not when it was planned. */
  pickupEtaMinutes: number | null;
  /** Bookings: the no-show cut-off (ISO), fixed by the booking dates. */
  bookingNoShowAfter: string | null;
  address: string | null;
  /** A delivery partner is needed (delivery channel, not a booking). */
  needsDeliveryPartner: boolean;
  note: string | null;
  totalAmount: number;
  lines: OrderPlanLine[];
};

export type OrderPlan = {
  buyerName: string | null;
  paymentMethod: 'ONLINE' | 'COD';
  /** The cart rows this plan was made from — removed from the bucket list once it's placed. */
  cartItemIds: string[];
  totalAmount: number;
  groups: OrderPlanGroup[];
};
