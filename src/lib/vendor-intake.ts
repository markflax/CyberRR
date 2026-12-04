/** Twelve intake questions from the platform specification (G22). */

export const VENDOR_INTAKE_QUESTIONS = [
  { questionKey: "service_purchased", prompt: "What service is being purchased?", questionType: "FREE_TEXT" as const, isMandatory: true },
  { questionKey: "business_relationship_owner", prompt: "Who owns the business relationship?", questionType: "FREE_TEXT" as const, isMandatory: true },
  { questionKey: "systems_data_access", prompt: "What systems and data will the vendor access?", questionType: "FREE_TEXT" as const, isMandatory: true },
  { questionKey: "personal_sensitive_info", prompt: "Will personal or sensitive information be processed?", questionType: "YES_NO" as const, isMandatory: true },
  { questionKey: "production_access", prompt: "Will the vendor access production environments?", questionType: "YES_NO" as const, isMandatory: true },
  { questionKey: "uses_ai", prompt: "Will AI be used?", questionType: "YES_NO" as const, isMandatory: true },
  { questionKey: "subcontractors", prompt: "Will subcontractors process company information?", questionType: "YES_NO" as const, isMandatory: true },
  { questionKey: "storage_locations", prompt: "Where will information be stored?", questionType: "FREE_TEXT" as const, isMandatory: true },
  { questionKey: "critical_process", prompt: "Is the vendor supporting a critical business process?", questionType: "YES_NO" as const, isMandatory: true },
  {
    questionKey: "outage_impact",
    prompt: "What is the impact of a vendor outage?",
    questionType: "SINGLE_CHOICE" as const,
    isMandatory: true,
    choices: ["LOW", "MODERATE", "HIGH", "CRITICAL"],
  },
  { questionKey: "regulatory_obligations", prompt: "Are regulatory or contractual obligations involved?", questionType: "YES_NO" as const, isMandatory: true },
  { questionKey: "material_exposure", prompt: "Is the contract value or data volume material to the organization?", questionType: "YES_NO" as const, isMandatory: true },
] as const;