import { z } from "zod";

export const PaginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

export const CreateRoleSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[A-Z0-9_]+$/, "Role code must be UPPER_SNAKE_CASE"),
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(500).optional(),
    rankLevel: z.number().int().min(0).max(8),
    canViewConfidentialComp: z.boolean().default(false),
    permissionCodes: z.array(z.string().trim().min(3)).default([]),
  })
  .strict();

export const UpdateRolePermissionsSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    canViewConfidentialComp: z.boolean().optional(),
    permissionCodes: z.array(z.string().trim().min(3)),
  })
  .strict();

export const CreateUserSchema = z
  .object({
    email: z.string().trim().email().max(255),
    fullName: z.string().trim().min(2).max(200),
    mobileNumber: z.string().trim().max(20).optional(),
    temporaryPassword: z.string().min(10).max(128),
    roleIds: z.array(z.string().uuid()).min(1),
    scopeType: z
      .enum([
        "SELF",
        "SUBTREE",
        "LOCATION",
        "CLUSTER",
        "AREA",
        "REGION",
        "DEPARTMENT",
        "ORG",
      ])
      .default("SELF"),
    scopeEntityId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const AssignUserRolesSchema = z
  .object({
    roleIds: z.array(z.string().uuid()).min(1),
    scopeType: z.enum([
      "SELF",
      "SUBTREE",
      "LOCATION",
      "CLUSTER",
      "AREA",
      "REGION",
      "DEPARTMENT",
      "ORG",
    ]),
    scopeEntityId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const UpdateOrganizationSettingsSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    legalName: z.string().trim().min(2).max(200).optional(),
    brandTheme: z
      .object({
        primaryHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        accentHex: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
        darkModeDefault: z.boolean(),
      })
      .strict()
      .optional(),
    hierarchyLabels: z
      .object({
        region: z.string().trim().min(1).max(40),
        area: z.string().trim().min(1).max(40),
        cluster: z.string().trim().min(1).max(40),
        location: z.string().trim().min(1).max(40),
      })
      .strict()
      .optional(),
    featureFlags: z
      .object({
        biometricSync: z.boolean(),
        facePunch: z.boolean(),
        reimbursements: z.boolean(),
        incomeTax: z.boolean(),
        recruitment: z.boolean(),
        offroll: z.boolean(),
        aiAts: z.boolean(),
        bgv: z.boolean(),
      })
      .strict()
      .optional(),
    policySettings: z
      .object({
        idleTimeoutMins: z.number().int().min(5).max(120),
        salaryApprovalRequired: z.boolean(),
        applicantSignatureRequired: z.boolean(),
        salaryDecimalPlaces: z.number().int().min(0).max(2),
        faceMatchThreshold: z.number().min(0.4).max(0.95),
        livenessTtlMs: z.number().int().min(30_000).max(300_000),
        defaultNoticePeriodDays: z.number().int().min(0).max(180),
        reapplyRestrictionMonths: z.number().int().min(0).max(36),
      })
      .strict()
      .optional(),
  })
  .strict();

export const PresignedUploadRequestSchema = z
  .object({
    originalName: z.string().trim().min(1).max(255),
    mimeType: z.enum([
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/webp",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "text/csv",
    ]),
    sizeBytes: z
      .number()
      .int()
      .min(1)
      .max(10 * 1024 * 1024),
    entityType: z.string().trim().min(2).max(64).optional(),
    entityId: z.string().uuid().optional(),
  })
  .strict();

export const NextSequenceSchema = z
  .object({
    sequenceKey: z.enum([
      "employee_code",
      "card_no",
      "requisition",
      "payment_no",
      "reimb_plan",
      "letter_ref",
    ]),
    prefix: z.string().trim().min(1).max(32).optional(),
  })
  .strict();

export type CreateRoleDto = z.infer<typeof CreateRoleSchema>;
export type UpdateRolePermissionsDto = z.infer<typeof UpdateRolePermissionsSchema>;
export type CreateUserDto = z.infer<typeof CreateUserSchema>;
export type AssignUserRolesDto = z.infer<typeof AssignUserRolesSchema>;
export type UpdateOrganizationSettingsDto = z.infer<
  typeof UpdateOrganizationSettingsSchema
>;
export type PresignedUploadRequestDto = z.infer<
  typeof PresignedUploadRequestSchema
>;
export type NextSequenceDto = z.infer<typeof NextSequenceSchema>;
