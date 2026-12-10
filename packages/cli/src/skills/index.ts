export type { AuditReport, Finding, Severity } from "@missing-ai-patterns/core";
export { auditSkill, isSafeRelativePath } from "@missing-ai-patterns/core";
export type { CatalogSkill, SkillCatalog } from "./catalog.ts";
export { buildCatalog, discoverSkills, findSkill, searchSkills } from "./catalog.ts";
export type { LockedSkill, LockedTarget, SkillsLock } from "./lockfile.ts";
export { LOCKFILE, emptyLock, parseLock, serializeLock } from "./lockfile.ts";
export type { MetadataResult, SkillMetadata } from "@missing-ai-patterns/core";
export { parseSkillMetadata, purposeOf } from "@missing-ai-patterns/core";
export type { SkillGap, SkillRecommendation, SkillRecommendations, SkillRule } from "./recommend.ts";
export { SKILL_RULES, recommendSkills } from "./recommend.ts";
export type { SkillSourceConfig, SourceSnapshot } from "@missing-ai-patterns/core";
export { DEFAULT_SKILL_SOURCES, mapHome, resolveSource } from "@missing-ai-patterns/core";
export type { InstallOptions, LoadedCatalog, PreparedSkill, SkillResult, SkillsEnv, TargetResult } from "./service.ts";
export {
  addSkills,
  auditInstalled,
  installFromLock,
  loadCatalog,
  prepareSkill,
  readLock,
  removeSkills,
  updateSkills,
} from "./service.ts";
export { contentIntegrity as skillIntegrity } from "@missing-ai-patterns/core";
