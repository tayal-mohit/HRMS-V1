import { z } from "zod";

const IsoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format");

export const PostalAddressSchema = z
  .object({
    line1: z.string().trim().max(200).optional(),
    line2: z.string().trim().max(200).optional(),
    city: z.string().trim().max(100).optional(),
    state: z.string().trim().max(100).optional(),
    country: z.string().trim().max(80).optional(),
    postalCode: z.string().trim().max(16).optional(),
  })
  .strict();

export const CreateEmployeeSchema = z
  .object({
    employeeCode: z.string().trim().min(2).max(40).optional(),
    title: z.string().trim().max(16).optional(),
    firstName: z.string().trim().min(1).max(100),
    middleName: z.string().trim().max(100).optional(),
    lastName: z.string().trim().min(1).max(100),
    gender: z.enum(["male", "female", "other", "prefer_not_to_say"]).optional(),
    dob: IsoDate.optional(),
    maritalStatus: z.enum(["single", "married", "divorced", "widowed"]).optional(),
    bloodGroup: z.string().trim().max(12).optional(),
    workEmail: z.string().trim().email().max(255),
    personalEmail: z.string().trim().email().max(255).optional().or(z.literal("")),
    mobileNumber: z.string().trim().min(8).max(20),
    departmentId: z.string().uuid().optional().nullable(),
    subDepartmentId: z.string().uuid().optional().nullable(),
    designationId: z.string().uuid().optional().nullable(),
    gradeId: z.string().uuid().optional().nullable(),
    bandId: z.string().uuid().optional().nullable(),
    locationId: z.string().uuid().optional().nullable(),
    reportingManagerId: z.string().uuid().optional().nullable(),
    employmentType: z
      .enum(["full_time", "part_time", "probation", "intern", "consultant", "contract"])
      .default("full_time"),
    workforceType: z.enum(["onroll", "offroll"]).default("onroll"),
    contractorId: z.string().uuid().optional().nullable(),
    joiningDate: IsoDate,
    noticePeriodDays: z.number().int().min(0).max(180).default(30),
    probationDays: z.number().int().min(0).max(365).optional(),
    sensitivityRank: z.number().int().min(0).max(7).default(1),
    isConfidentialComp: z.boolean().default(false),
    currentCardNo: z.string().trim().max(64).optional(),
    // Encrypted PII Vault optional onboarding inputs
    aadhaar: z
      .string()
      .trim()
      .regex(/^\d{4}[\s-]?\d{4}[\s-]?\d{4}$/, "Aadhaar must be 12 digits")
      .optional()
      .or(z.literal("")),
    pan: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "PAN must match AAAAA9999A format")
      .optional()
      .or(z.literal("")),
    bankName: z.string().trim().max(120).optional(),
    bankAccount: z.string().trim().min(6).max(32).optional().or(z.literal("")),
    bankIfsc: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid 11-char Indian IFSC code")
      .optional()
      .or(z.literal("")),
    uanNumber: z.string().trim().max(20).optional(),
    temporaryPassword: z.string().min(10).max(128).optional(),
  })
  .strict();

export const UpdateEmployeeSchema = z
  .object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    mobileNumber: z.string().trim().min(8).max(20).optional(),
    personalEmail: z.string().trim().email().max(255).optional().or(z.literal("")),
    emergencyContactName: z.string().trim().max(120).optional(),
    emergencyContactRelation: z.string().trim().max(64).optional(),
    emergencyContactNumber: z.string().trim().max(24).optional(),
    currentAddress: PostalAddressSchema.optional(),
    permanentAddress: PostalAddressSchema.optional(),
    departmentId: z.string().uuid().optional().nullable(),
    designationId: z.string().uuid().optional().nullable(),
    gradeId: z.string().uuid().optional().nullable(),
    locationId: z.string().uuid().optional().nullable(),
    reportingManagerId: z.string().uuid().optional().nullable(),
    employmentType: z
      .enum(["full_time", "part_time", "probation", "intern", "consultant", "contract"])
      .optional(),
    noticePeriodDays: z.number().int().min(0).max(180).optional(),
    geotaggingMode: z
      .enum(["disabled", "geofence_only", "geotagging_anywhere"])
      .optional(),
    pfOpted: z.boolean().optional(),
    isEsiEligible: z.boolean().optional(),
    aadhaar: z
      .string()
      .trim()
      .regex(/^\d{4}[\s-]?\d{4}[\s-]?\d{4}$/, "Aadhaar must be 12 digits")
      .optional(),
    pan: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, "PAN must match AAAAA9999A format")
      .optional(),
    bankName: z.string().trim().max(120).optional(),
    bankAccount: z.string().trim().min(6).max(32).optional(),
    bankIfsc: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Invalid 11-char Indian IFSC code")
      .optional(),
    uanNumber: z.string().trim().max(20).optional(),
  })
  .strict();

export const UpdateSelfProfileSchema = z
  .object({
    personalEmail: z.string().trim().email().max(255).optional().or(z.literal("")),
    mobileNumber: z.string().trim().min(8).max(20).optional(),
    emergencyContactName: z.string().trim().max(120).optional(),
    emergencyContactRelation: z.string().trim().max(64).optional(),
    emergencyContactNumber: z.string().trim().max(24).optional(),
    currentAddress: PostalAddressSchema.optional(),
  })
  .strict();

export const UnmaskPiiSchema = z
  .object({
    fields: z.array(z.enum(["aadhaar", "pan", "bankAccount"])).min(1),
    reason: z.string().trim().min(5, "Audit reason must be at least 5 characters").max(300),
  })
  .strict();

export const AddFamilyNomineeSchema = z
  .object({
    relation: z.string().trim().min(2).max(40),
    fullName: z.string().trim().min(2).max(180),
    dob: IsoDate.optional(),
    gender: z.enum(["male", "female", "other"]).optional(),
    isNominee: z.boolean().default(false),
    nomineeSharePct: z.number().min(0).max(100).default(0),
    isDependent: z.boolean().default(false),
  })
  .strict();

export const AddQualificationSchema = z
  .object({
    degree: z.string().trim().min(2).max(120),
    institution: z.string().trim().min(2).max(180),
    boardUniversity: z.string().trim().max(180).optional(),
    passingYear: z.number().int().min(1960).max(2035).optional(),
    percentageOrCgpa: z.string().trim().max(24).optional(),
  })
  .strict();

export const AddExperienceSchema = z
  .object({
    companyName: z.string().trim().min(2).max(180),
    designation: z.string().trim().min(2).max(120),
    fromDate: IsoDate,
    toDate: IsoDate.optional(),
    lastCtc: z.number().min(0).optional(),
    refereeName: z.string().trim().max(120).optional(),
    refereeEmail: z.string().trim().email().optional().or(z.literal("")),
    refereePhone: z.string().trim().max(24).optional(),
  })
  .strict();

export const AssignCardSchema = z
  .object({
    cardNo: z.string().trim().min(2).max(64),
    effectiveFrom: IsoDate,
    reason: z.string().trim().min(3).max(300),
  })
  .strict();

// ---- Lifecycle Workflows ----
export const CreateTransferSchema = z
  .object({
    employeeId: z.string().uuid(),
    category: z.enum(["permanent", "deputation"]).default("permanent"),
    toLocationId: z.string().uuid().optional().nullable(),
    toDepartmentId: z.string().uuid().optional().nullable(),
    toDesignationId: z.string().uuid().optional().nullable(),
    newReportingManagerId: z.string().uuid().optional().nullable(),
    fromDate: IsoDate,
    toDate: IsoDate.optional().nullable(),
    allowanceAmount: z.number().min(0).default(0),
    reason: z.string().trim().min(4).max(500),
  })
  .strict();

export const WorkflowDecisionSchema = z
  .object({
    comments: z.string().trim().max(500).optional(),
    effectiveDate: IsoDate.optional(),
  })
  .strict();

export const CreateConfirmationSchema = z
  .object({
    employeeId: z.string().uuid(),
    confirmationType: z.enum(["probation", "internship"]).default("probation"),
    dueDate: IsoDate,
  })
  .strict();

export const ActionConfirmationSchema = z
  .object({
    action: z.enum(["recommend", "confirm", "extend", "reject"]),
    rating: z.number().min(1).max(5).optional(),
    extendedByDays: z.number().int().min(1).max(180).optional(),
    feedback: z.string().trim().max(600).optional(),
  })
  .strict();

export const CreatePromotionSchema = z
  .object({
    employeeId: z.string().uuid(),
    promotionCycleId: z.string().uuid().optional().nullable(),
    targetDesignationId: z.string().uuid(),
    targetGradeId: z.string().uuid().optional().nullable(),
    justification: z.string().trim().min(5).max(1000),
    keyAchievements: z.string().trim().max(1000).optional(),
    preferredEffectiveDate: IsoDate,
  })
  .strict();

export const CreatePipSchema = z
  .object({
    employeeId: z.string().uuid(),
    startDate: IsoDate,
    endDate: IsoDate,
    reason: z.string().trim().min(5).max(800),
    improvementGoals: z.string().trim().min(5).max(1500),
    milestones: z
      .array(
        z
          .object({
            title: z.string().trim().min(2).max(200),
            dueDate: IsoDate,
            done: z.boolean().default(false),
          })
          .strict()
      )
      .default([]),
  })
  .strict();

export const AddPipEventSchema = z
  .object({
    eventType: z.enum(["check_in", "milestone_update", "warning", "extension", "closure"]),
    notes: z.string().trim().min(3).max(1000),
    outcome: z.enum(["successful", "extended", "separated"]).optional(),
  })
  .strict();

export const SubmitResignationSchema = z
  .object({
    employeeId: z.string().uuid().optional(),
    reasonId: z.string().uuid().optional().nullable(),
    requestedRelievingDate: IsoDate,
    comments: z.string().trim().max(1000).optional(),
  })
  .strict();

export const ReviewResignationSchema = z
  .object({
    action: z.enum(["manager_approve", "manager_reject", "hr_approve", "hr_reject"]),
    lastWorkingDay: IsoDate.optional(),
    comments: z.string().trim().max(800).optional(),
    desirableStatus: z.enum(["desirable", "undesirable"]).optional(),
  })
  .strict();

export const WithdrawResignationSchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const CreateAbscondingSchema = z
  .object({
    employeeId: z.string().uuid(),
    absenceStartDate: IsoDate,
    consecutiveAbsentDays: z.number().int().min(1).max(90).default(5),
    remarks: z.string().trim().max(500).optional(),
  })
  .strict();

export const AbscondingActionSchema = z
  .object({
    action: z.enum(["advance_days", "hr_decision", "mark_returned"]),
    consecutiveAbsentDays: z.number().int().min(1).max(90).optional(),
    hrDecision: z.enum(["continue_tracking", "revoke", "terminate"]).optional(),
    remarks: z.string().trim().max(500).optional(),
  })
  .strict();

export const UpdateClearanceReviewSchema = z
  .object({
    status: z.enum(["cleared", "cleared_with_recovery", "rejected"]),
    recoveryAmount: z.number().min(0).default(0),
    remark: z.string().trim().max(500).optional(),
  })
  .strict();

export const CompleteFnfSchema = z
  .object({
    noticePeriodResolution: z
      .enum(["full_served", "waive_off", "buy_out"])
      .default("full_served"),
    fnfRecoveryAmount: z.number().min(0).default(0),
    fnfRecoveryRemark: z.string().trim().max(500).optional(),
    fnfPersonalEmail: z.string().trim().email().optional().or(z.literal("")),
    isRehireable: z.boolean().default(true),
  })
  .strict();

export const IssueLetterSchema = z
  .object({
    employeeId: z.string().uuid(),
    letterTemplateId: z.string().uuid(),
    effectiveDate: IsoDate.optional(),
    customVariables: z.record(z.string(), z.string()).optional(),
  })
  .strict();

export const AcknowledgeLetterSchema = z
  .object({
    signatureText: z.string().trim().min(2).max(200).optional(),
  })
  .strict();

export const BulkEmployeeImportPreviewSchema = z
  .object({
    rows: z.array(z.record(z.string(), z.unknown())).min(1).max(500),
  })
  .strict();

export const BulkEmployeeImportCommitSchema = z
  .object({
    batchId: z.string().uuid(),
  })
  .strict();

export type CreateEmployeeDto = z.infer<typeof CreateEmployeeSchema>;
export type UpdateEmployeeDto = z.infer<typeof UpdateEmployeeSchema>;
export type UpdateSelfProfileDto = z.infer<typeof UpdateSelfProfileSchema>;
export type UnmaskPiiDto = z.infer<typeof UnmaskPiiSchema>;
export type AddFamilyNomineeDto = z.infer<typeof AddFamilyNomineeSchema>;
export type AddQualificationDto = z.infer<typeof AddQualificationSchema>;
export type AddExperienceDto = z.infer<typeof AddExperienceSchema>;
export type AssignCardDto = z.infer<typeof AssignCardSchema>;
export type CreateTransferDto = z.infer<typeof CreateTransferSchema>;
export type WorkflowDecisionDto = z.infer<typeof WorkflowDecisionSchema>;
export type CreateConfirmationDto = z.infer<typeof CreateConfirmationSchema>;
export type ActionConfirmationDto = z.infer<typeof ActionConfirmationSchema>;
export type CreatePromotionDto = z.infer<typeof CreatePromotionSchema>;
export type CreatePipDto = z.infer<typeof CreatePipSchema>;
export type AddPipEventDto = z.infer<typeof AddPipEventSchema>;
export type SubmitResignationDto = z.infer<typeof SubmitResignationSchema>;
export type ReviewResignationDto = z.infer<typeof ReviewResignationSchema>;
export type WithdrawResignationDto = z.infer<typeof WithdrawResignationSchema>;
export type CreateAbscondingDto = z.infer<typeof CreateAbscondingSchema>;
export type AbscondingActionDto = z.infer<typeof AbscondingActionSchema>;
export type UpdateClearanceReviewDto = z.infer<typeof UpdateClearanceReviewSchema>;
export type CompleteFnfDto = z.infer<typeof CompleteFnfSchema>;
export type IssueLetterDto = z.infer<typeof IssueLetterSchema>;
export type AcknowledgeLetterDto = z.infer<typeof AcknowledgeLetterSchema>;
export type BulkEmployeeImportPreviewDto = z.infer<typeof BulkEmployeeImportPreviewSchema>;
export type BulkEmployeeImportCommitDto = z.infer<typeof BulkEmployeeImportCommitSchema>;
