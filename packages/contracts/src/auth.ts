import { z } from "zod";

export const LoginSchema = z
  .object({
    email: z.string().trim().email().max(255),
    password: z.string().min(1).max(128),
    totpCode: z
      .string()
      .trim()
      .regex(/^\d{6}$/)
      .optional(),
  })
  .strict();

export const OtpSendSchema = z
  .object({
    mobileNumber: z
      .string()
      .trim()
      .regex(/^\+?[1-9]\d{7,14}$/, "Valid E.164 mobile number required"),
  })
  .strict();

export const OtpVerifySchema = z
  .object({
    mobileNumber: z
      .string()
      .trim()
      .regex(/^\+?[1-9]\d{7,14}$/),
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/),
  })
  .strict();

export const ChangePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: z.string().min(10).max(128),
  })
  .strict();

export const AdminResetPasswordSchema = z
  .object({
    userId: z.string().uuid(),
    temporaryPassword: z.string().min(10).max(128),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();

export const MfaVerifyEnrollSchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^\d{6}$/),
  })
  .strict();

export type LoginDto = z.infer<typeof LoginSchema>;
export type OtpSendDto = z.infer<typeof OtpSendSchema>;
export type OtpVerifyDto = z.infer<typeof OtpVerifySchema>;
export type ChangePasswordDto = z.infer<typeof ChangePasswordSchema>;
export type AdminResetPasswordDto = z.infer<typeof AdminResetPasswordSchema>;
export type MfaVerifyEnrollDto = z.infer<typeof MfaVerifyEnrollSchema>;

export interface AuthenticatedUserDto {
  userId: string;
  organizationId: string;
  organizationName: string;
  employeeId: string | null;
  email: string;
  fullName: string;
  maxRank: number;
  canViewConfidentialComp: boolean;
  scopeType: string;
  mfaEnabled: boolean;
  mustChangePassword: boolean;
  permissions: string[];
  brandTheme: {
    primaryHex: string;
    accentHex: string;
    darkModeDefault: boolean;
  };
  hierarchyLabels: {
    region: string;
    area: string;
    cluster: string;
    location: string;
  };
  idleTimeoutMins: number;
}
