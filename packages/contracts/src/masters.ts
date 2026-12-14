import { z } from "zod";

const UpperCode = z
  .string()
  .trim()
  .min(2)
  .max(32)
  .regex(/^[A-Z0-9_-]+$/, "Code must be uppercase alphanumeric with _ or -");

export const CreateRegionSchema = z
  .object({
    code: UpperCode,
    name: z.string().trim().min(2).max(120),
  })
  .strict();

export const CreateAreaSchema = z
  .object({
    regionId: z.string().uuid(),
    code: UpperCode,
    name: z.string().trim().min(2).max(120),
  })
  .strict();

export const CreateClusterSchema = z
  .object({
    regionId: z.string().uuid(),
    areaId: z.string().uuid(),
    code: UpperCode,
    name: z.string().trim().min(2).max(120),
  })
  .strict();

export const CreateLocationSchema = z
  .object({
    code: UpperCode,
    shortCode: z.string().trim().min(1).max(16).optional(),
    name: z.string().trim().min(2).max(160),
    locationType: z
      .enum(["headquarters", "branch", "store", "warehouse", "site", "remote"])
      .default("branch"),
    regionId: z.string().uuid().optional().nullable(),
    areaId: z.string().uuid().optional().nullable(),
    clusterId: z.string().uuid().optional().nullable(),
    stateId: z.string().uuid().optional().nullable(),
    cityCategoryId: z.string().uuid().optional().nullable(),
    city: z.string().trim().max(120).optional(),
    address: z.string().trim().max(500).optional(),
    postalCode: z.string().trim().max(16).optional(),
    pfApplicable: z.boolean().default(true),
    esicApplicable: z.boolean().default(true),
    lwfApplicable: z.boolean().default(true),
    ptaxApplicable: z.boolean().default(true),
    locationEmail: z.string().trim().email().optional().or(z.literal("")),
  })
  .strict();

export const CreateDepartmentSchema = z
  .object({
    code: UpperCode,
    name: z.string().trim().min(2).max(140),
    departmentType: z
      .enum(["headquarters", "branch", "store", "warehouse", "site", "remote"])
      .default("branch"),
    costCentreCode: z.string().trim().max(40).optional(),
  })
  .strict();

export const CreateSubDepartmentSchema = z
  .object({
    departmentId: z.string().uuid(),
    code: UpperCode,
    name: z.string().trim().min(2).max(140),
  })
  .strict();

export const CreateBandSchema = z
  .object({
    code: UpperCode,
    name: z.string().trim().min(2).max(100),
    level: z.number().int().min(1).max(20).default(1),
    description: z.string().trim().max(400).optional(),
  })
  .strict();

export const CreateGradeSchema = z
  .object({
    code: UpperCode,
    name: z.string().trim().min(2).max(100),
    bandId: z.string().uuid().optional().nullable(),
    minSensitivityRank: z.number().int().min(0).max(8).default(1),
    isConfidentialCompDefault: z.boolean().default(false),
  })
  .strict();

export const CreateDesignationSchema = z
  .object({
    code: UpperCode,
    name: z.string().trim().min(2).max(140),
    departmentId: z.string().uuid().optional().nullable(),
    bandId: z.string().uuid().optional().nullable(),
    requiresBgv: z.boolean().default(false),
    keyResponsibilities: z.string().trim().max(2000).optional(),
  })
  .strict();

export const CreateNoticePeriodSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    departmentId: z.string().uuid().optional().nullable(),
    designationId: z.string().uuid().optional().nullable(),
    employmentType: z
      .enum(["full_time", "part_time", "probation", "intern", "consultant", "contract"])
      .default("full_time"),
    noticeDays: z.number().int().min(0).max(180),
    probationNoticeDays: z.number().int().min(0).max(90).default(15),
  })
  .strict();

export const CreateResignationReasonSchema = z
  .object({
    code: UpperCode,
    name: z.string().trim().min(2).max(140),
    isVoluntary: z.boolean().default(true),
  })
  .strict();

export const CreateLetterTemplateSchema = z
  .object({
    code: UpperCode,
    name: z.string().trim().min(2).max(160),
    templateType: z.enum([
      "offer",
      "appointment",
      "confirmation",
      "internship",
      "promotion",
      "transfer",
      "relieving",
      "warning",
      "absconding",
      "fnf",
      "custom",
    ]),
    languageCode: z.enum(["en", "hi"]).default("en"),
    subject: z.string().trim().max(200).optional(),
    bodyHtml: z.string().trim().min(10).max(50_000),
    acknowledgementRequired: z.boolean().default(true),
    signatureRequired: z.boolean().default(false),
  })
  .strict();

export const CreateContractorSchema = z
  .object({
    code: UpperCode,
    name: z.string().trim().min(2).max(180),
    licenseNumber: z.string().trim().max(64).optional(),
    contactName: z.string().trim().max(120).optional(),
    contactPhone: z.string().trim().max(24).optional(),
    contactEmail: z.string().trim().email().optional().or(z.literal("")),
    address: z.string().trim().max(500).optional(),
  })
  .strict();

export type CreateRegionDto = z.infer<typeof CreateRegionSchema>;
export type CreateAreaDto = z.infer<typeof CreateAreaSchema>;
export type CreateClusterDto = z.infer<typeof CreateClusterSchema>;
export type CreateLocationDto = z.infer<typeof CreateLocationSchema>;
export type CreateDepartmentDto = z.infer<typeof CreateDepartmentSchema>;
export type CreateSubDepartmentDto = z.infer<typeof CreateSubDepartmentSchema>;
export type CreateBandDto = z.infer<typeof CreateBandSchema>;
export type CreateGradeDto = z.infer<typeof CreateGradeSchema>;
export type CreateDesignationDto = z.infer<typeof CreateDesignationSchema>;
export type CreateNoticePeriodDto = z.infer<typeof CreateNoticePeriodSchema>;
export type CreateResignationReasonDto = z.infer<typeof CreateResignationReasonSchema>;
export type CreateLetterTemplateDto = z.infer<typeof CreateLetterTemplateSchema>;
export type CreateContractorDto = z.infer<typeof CreateContractorSchema>;
