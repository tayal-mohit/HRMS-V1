import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from "@nestjs/common";
import type { FastifyReply, FastifyRequest } from "fastify";
import { APP_ERROR_CODE, type ApiErrorResponse } from "@hrms/contracts";
import { SecurityPolicyError } from "@hrms/security";

/**
 * Global exception filter preserving exact HTTP 401/403 security semantics (fixes SEC-13).
 */
@Catch()
export class GlobalHttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const reply = ctx.getResponse<FastifyReply>();
    const req = ctx.getRequest<FastifyRequest>();
    const requestId = req.id ? String(req.id) : undefined;

    if (exception instanceof SecurityPolicyError) {
      const body: ApiErrorResponse = {
        statusCode: HttpStatus.FORBIDDEN,
        code: exception.code,
        message: exception.message,
        requestId,
      };
      void reply.status(HttpStatus.FORBIDDEN).send(body);
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const raw = exception.getResponse();
      if (typeof raw === "object" && raw !== null && "code" in raw) {
        const obj = raw as ApiErrorResponse;
        void reply.status(status).send({ ...obj, statusCode: status, requestId });
        return;
      }
      const message =
        typeof raw === "string"
          ? raw
          : ((raw as { message?: string | string[] }).message ??
            exception.message);
      const body: ApiErrorResponse = {
        statusCode: status,
        code:
          status === HttpStatus.FORBIDDEN
            ? APP_ERROR_CODE.FORBIDDEN_PERMISSION
            : status === HttpStatus.UNAUTHORIZED
              ? APP_ERROR_CODE.UNAUTHORIZED
              : APP_ERROR_CODE.INTERNAL_ERROR,
        message: Array.isArray(message) ? message.join("; ") : String(message),
        requestId,
      };
      void reply.status(status).send(body);
      return;
    }

    if (process.env.NODE_ENV !== "production") {
      console.error("[GlobalHttpExceptionFilter] Unhandled error:", exception);
    }

    const body: ApiErrorResponse = {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: APP_ERROR_CODE.INTERNAL_ERROR,
      message: "An unexpected internal error occurred.",
      requestId,
    };
    void reply.status(HttpStatus.INTERNAL_SERVER_ERROR).send(body);
  }
}
