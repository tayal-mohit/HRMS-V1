import { HttpStatus, type PipeTransform } from "@nestjs/common";
import type { ZodSchema } from "zod";
import { APP_ERROR_CODE } from "@hrms/contracts";
import { AppHttpException } from "../errors/app.exception.js";

export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) {
      throw new AppHttpException(
        APP_ERROR_CODE.VALIDATION_FAILED,
        "Request payload validation failed.",
        HttpStatus.BAD_REQUEST,
        parsed.error.flatten()
      );
    }
    return parsed.data;
  }
}
