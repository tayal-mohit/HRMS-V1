import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import fastifyHelmet from "@fastify/helmet";
import pino from "pino";
import { AppModule } from "./app.module.js";
import { loadApiEnv } from "./config/env.js";

async function bootstrap(): Promise<void> {
  const env = loadApiEnv();
  const logger = pino({
    level: env.NODE_ENV === "production" ? "info" : "debug",
    redact: {
      paths: [
        "req.headers.cookie",
        "req.headers.authorization",
        "*.password",
        "*.passwordHash",
        "*.token",
        "*.aadhaar",
        "*.pan",
        "*.bankAccount",
        "*.mfaSecret",
      ],
      censor: "[REDACTED]",
    },
  });

  const adapter = new FastifyAdapter({
    bodyLimit: 1_048_576, // 1 MB strict JSON payload ceiling (fixes SEC-14)
    trustProxy: true,
  });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    adapter,
    { bufferLogs: false }
  );

  app.setGlobalPrefix("api");

  await app.register(fastifyHelmet as never, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    hsts: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
  });

  await app.register(fastifyCors as never, {
    origin: env.WEB_BASE_URL,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token", "X-Request-ID"],
  });

  await app.register(fastifyCookie as never);

  // OpenAPI 3.1 Swagger enabled only outside production (fixes SEC-10)
  if (env.NODE_ENV !== "production") {
    const swaggerConfig = new DocumentBuilder()
      .setTitle("HRMS Platform API")
      .setDescription("Zero-Trust Multi-Tenant SaaS HRMS REST API")
      .setVersion("1.0.0")
      .build();
    const doc = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup("api/docs", app, doc);
  }

  await app.listen(env.API_PORT, "0.0.0.0");
  logger.info({ port: env.API_PORT }, "HRMS Fastify API listening");
}

bootstrap().catch((err: unknown) => {
  console.error("Fatal API bootstrap error:", err);
  process.exit(1);
});
