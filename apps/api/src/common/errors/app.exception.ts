import { HttpException, HttpStatus } from "@nestjs/common";
import type { AppErrorCode } from "@hrms/contracts";

export class AppHttpException extends HttpException {
  constructor(
    public readonly code: AppErrorCode,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    public readonly details?: unknown
  ) {
    super({ statusCode: status, code, message, details }, status);
  }
}
