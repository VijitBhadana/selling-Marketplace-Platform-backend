import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IMAGE_URL_PATTERN, MAX_IMAGE_URL_LENGTH, MaxJsonSize } from '../../common/validators';
import { PartialType } from '@nestjs/swagger';
import { CertificateDto } from './shop-certificate';

export enum PriceTypeDto {
  FIXED = 'FIXED',
  CONTACT_FOR_PRICE = 'CONTACT_FOR_PRICE',
}

export class CreateListingDto {
  @IsString()
  cloudeId: string;

  @IsString()
  categoryId: string;

  @IsString()
  @MaxLength(70)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(4096)
  description?: string;

  // Shop / business name shown on the listing card (optional — Post Your Ad, Step 1).
  @IsOptional()
  @IsString()
  @MaxLength(80)
  shopName?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price?: number;

  @IsOptional()
  @IsEnum(PriceTypeDto)
  priceType?: PriceTypeDto;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  pincode?: string;

  // House / shop no., block, street, area — typed by the seller.
  @IsOptional()
  @IsString()
  @MaxLength(200)
  addressLine?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  landmark?: string;

  // Filled when the seller used "Use current location" — lets buyers ~25 km away find the shop.
  @IsOptional()
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @IsNumber()
  longitude?: number;

  // Dynamic fields defined by the category's attributeSchema (Section 6.1, Step 3)
  @IsOptional()
  @IsObject()
  @MaxJsonSize(10_000)
  attributes?: Record<string, any>;

  // Post Your Ad allows up to 12 photos; each one a resized photo or an https link.
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @Matches(IMAGE_URL_PATTERN, { each: true, message: 'Each photo must be a JPG, PNG or WebP image' })
  @MaxLength(MAX_IMAGE_URL_LENGTH, { each: true, message: 'A photo is too large — please choose a smaller one' })
  images?: string[];

  // Food, Clinic & Doctors and Sports & Fitness shops only — the licence / certificate photo,
  // required when the shop is set up (see shop-certificate.ts).
  @IsOptional()
  @ValidateNested()
  @Type(() => CertificateDto)
  certificate?: CertificateDto;
}

// A real class (not `Partial<CreateListingDto>`, which is erased at runtime) so the
// ValidationPipe checks edits too: same rules as create, every field optional, and
// anything else — sellerId, status, id… — is rejected.
export class UpdateListingDto extends PartialType(CreateListingDto) {}

export const SELLER_LISTING_STATUSES = ['SOLD', 'BOOKED', 'ACTIVE', 'REMOVED'] as const;

export class UpdateListingStatusDto {
  @IsIn(SELLER_LISTING_STATUSES)
  status: (typeof SELLER_LISTING_STATUSES)[number];
}

export class ListingQueryDto {
  @IsOptional()
  @IsString()
  cloudeSlug?: string;

  @IsOptional()
  @IsString()
  categoryId?: string;

  // Matches the frontend's /cloudes/:slug?category=:categorySlug links.
  @IsOptional()
  @IsString()
  categorySlug?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  q?: string;

  // The visitor's area from the navbar location picker — see common/nearby.ts.
  @IsOptional()
  @IsString()
  pincode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lng?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  minPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  maxPrice?: number;

  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  pageSize?: number = 20;
}

export class FreshQueryDto {
  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  pincode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lng?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  limit?: number;
}
