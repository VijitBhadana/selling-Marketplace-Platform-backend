import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { json, urlencoded, type NextFunction, type Request, type Response } from 'express';
import { AppModule } from './app.module';
import { acceptsLargeBody, LARGE_BODY_LIMIT, SMALL_BODY_LIMIT } from './common/body-limits';
import { securityHeaders } from './common/security-headers';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Behind Render's proxies in production (req.protocol / req.secure). Rate limits don't use
  // req.ip — on Render it is one of a few shared proxy addresses; see common/client-ip.ts.
  if (process.env.NODE_ENV === 'production') {
    app.getHttpAdapter().getInstance().set('trust proxy', 1);
  }

  const express = app.getHttpAdapter().getInstance();
  // Don't advertise the framework (X-Powered-By: Express).
  express.disable('x-powered-by');
  app.use(securityHeaders);

  // Photos and papers (listing / product photos, KYC, resumes, finance documents...) are
  // sent as base64 data URLs in the JSON body, so the routes that carry them accept up to
  // 15 MB. Every other route gets a small limit — a 15 MB body anywhere else is junk or abuse.
  const jsonOptions = {
    // Razorpay signs the exact bytes it sent, so its webhook needs the body unparsed too.
    verify: (req: any, _res: unknown, buf: Buffer) => {
      if (req.originalUrl?.startsWith('/api/payments/webhook')) req.rawBody = buf;
    },
  };
  const largeJson = json({ ...jsonOptions, limit: LARGE_BODY_LIMIT });
  const smallJson = json({ ...jsonOptions, limit: SMALL_BODY_LIMIT });
  app.use((req: Request, res: Response, next: NextFunction) =>
    (acceptsLargeBody(req.method, req.originalUrl ?? req.url) ? largeJson : smallJson)(req, res, next),
  );
  // No client posts HTML forms; keep the form parser for compatibility, but small.
  app.use(urlencoded({ extended: false, limit: SMALL_BODY_LIMIT }));

  const corsOrigins = process.env.CORS_ORIGIN?.split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors({
    // Never reflect an arbitrary origin: with credentials enabled that would let any
    // website make authenticated calls on a signed-in user's behalf. If CORS_ORIGIN is
    // unset, production closes cross-origin entirely; dev falls back to localhost.
    origin: corsOrigins?.length
      ? corsOrigins
      : process.env.NODE_ENV === 'production'
        ? false
        : ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:3002'],
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  app.setGlobalPrefix('api');

  // API docs expose every route and schema, which makes recon trivial. Keep them off in
  // production unless explicitly turned on with ENABLE_SWAGGER=true.
  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true') {
    const config = new DocumentBuilder()
      .setTitle('Marketplace Platform API')
      .setDescription('API for the multi-category "Cloude" marketplace')
      .setVersion('0.1')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = process.env.PORT ?? 4000;
  await app.listen(port);
  console.log(`Backend running on http://localhost:${port}/api`);
  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_SWAGGER === 'true') {
    console.log(`Swagger docs on http://localhost:${port}/api/docs`);
  }
}
bootstrap();
