/**
 * dependencyMatcher.ts
 * Infers dependencies between tools by matching semantic entities.
 * Tool A → Tool B if A produces an entity that B requires.
 */

import type {
  Dependency,
  DependencyType,
  NormalizedTool,
  SemanticEntityType,
} from "./types.ts";
import { classifyField } from "./entityExtractor.ts";

// ─── Dependency Type Heuristics ───────────────────────────────────────────────

/**
 * Classify the dependency type based on entity and tool context.
 */
function classifyDependencyType(
  entity: SemanticEntityType,
  sourceTool: string,
  targetTool: string,
  isRequired: boolean
): DependencyType {
  if (!isRequired) return "optional";

  const src = sourceTool.toLowerCase();
  const tgt = targetTool.toLowerCase();

  // Lookup: source is a list/search/get operation
  if (/list|search|find|get|fetch|query/.test(src)) return "lookup";

  // Enrichment: source adds extra info (e.g. contacts → email)
  if (/contact|user|profile|member/.test(src) && /email|send|message/.test(tgt)) {
    return "enrichment";
  }

  // Direct: same entity type flows directly
  return "direct";
}

/**
 * Build a human-readable reasoning string for a dependency.
 */
function buildReasoning(
  sourceTool: string,
  targetTool: string,
  entity: SemanticEntityType,
  rawField: string
): string {
  return (
    `${sourceTool} produces '${rawField}' (${entity}), ` +
    `which is required by ${targetTool} as input.`
  );
}

/**
 * Infer all dependencies across a set of annotated tools.
 *
 * Algorithm:
 *   For each tool B that requires entity E:
 *     For each tool A (≠ B) that produces entity E:
 *       Create edge A → B if:
 *         - Same toolkit OR entity is a strong cross-toolkit signal
 *         - Combined confidence >= threshold
 *         - Source is a "provider" tool (list/get/search/fetch)
 *         - Not a trivial same-entity-type self-match
 */
export function inferDependencies(tools: NormalizedTool[]): Dependency[] {
  const dependencies: Dependency[] = [];

  // Build lookup: entity → tools that produce it, grouped by toolkit
  const producerMap = new Map<SemanticEntityType, NormalizedTool[]>();
  for (const tool of tools) {
    for (const entity of tool.entitiesProduced) {
      if (!producerMap.has(entity.type)) producerMap.set(entity.type, []);
      producerMap.get(entity.type)!.push(tool);
    }
  }

  // Entities that are meaningful cross-toolkit (e.g. EMAIL can flow from contacts to gmail)
  const CROSS_TOOLKIT_ENTITIES = new Set<SemanticEntityType>([
    "EMAIL", "CONTACT", "USER", "ORGANIZATION",
  ]);

  // Source tools must look like "providers" (list/get/search/fetch/find)
  const PROVIDER_PATTERN = /list|get|fetch|search|find|query|read|show/i;

  // For high-cardinality entities (REPOSITORY, USER, ORG), require the source
  // to be a more specific provider (not just any tool that happens to list repos)
  const HIGH_CARDINALITY_ENTITIES = new Set<SemanticEntityType>([
    "REPOSITORY", "USER", "ORGANIZATION",
  ]);

  // For high-cardinality entities, source must specifically be about that entity
  const SPECIFIC_PROVIDER_PATTERNS: Partial<Record<SemanticEntityType, RegExp>> = {
    REPOSITORY: /list.*repo|get.*repo|search.*repo|repo.*list|repo.*get/i,
    USER:       /list.*user|get.*user|search.*user|list.*member|get.*member/i,
    ORGANIZATION: /list.*org|get.*org|search.*org/i,
  };

  for (const targetTool of tools) {
    for (const requiredEntity of targetTool.entitiesRequired) {
      // Only process required params (not optional) for cleaner graph
      const isStrictlyRequired = targetTool.requiredParams.some((p) =>
        classifyField(p).type === requiredEntity.type
      );
      if (!isStrictlyRequired) continue;

      const producers = producerMap.get(requiredEntity.type) ?? [];

      for (const sourceTool of producers) {
        if (sourceTool.name === targetTool.name) continue;

        // Cross-toolkit: only allow for specific entity types
        const sameToolkit = sourceTool.toolkit === targetTool.toolkit;
        if (!sameToolkit && !CROSS_TOOLKIT_ENTITIES.has(requiredEntity.type)) continue;

        // Source must be a provider-style tool
        if (!PROVIDER_PATTERN.test(sourceTool.name)) continue;

        // For high-cardinality entities, require specific provider pattern
        if (HIGH_CARDINALITY_ENTITIES.has(requiredEntity.type)) {
          const specificPattern = SPECIFIC_PROVIDER_PATTERNS[requiredEntity.type];
          if (specificPattern && !specificPattern.test(sourceTool.name)) continue;
        }

        // Confidence calculation
        const producerConf =
          sourceTool.entitiesProduced.find((e) => e.type === requiredEntity.type)
            ?.confidence ?? 0.5;
        const combinedConf = requiredEntity.confidence * producerConf;

        // Minimum confidence threshold
        if (combinedConf < 0.55) continue;

        const depType = classifyDependencyType(
          requiredEntity.type,
          sourceTool.name,
          targetTool.name,
          true
        );

        dependencies.push({
          sourceTool: sourceTool.name,
          targetTool: targetTool.name,
          sharedEntity: requiredEntity.type,
          rawField: requiredEntity.rawField,
          confidence: Math.round(combinedConf * 100) / 100,
          dependencyType: depType,
          reasoning: buildReasoning(
            sourceTool.name,
            targetTool.name,
            requiredEntity.type,
            requiredEntity.rawField
          ),
        });
      }
    }
  }

  // Deduplicate: keep highest-confidence edge per (source, target, entity)
  const seen = new Map<string, Dependency>();
  for (const dep of dependencies) {
    const key = `${dep.sourceTool}→${dep.targetTool}:${dep.sharedEntity}`;
    const existing = seen.get(key);
    if (!existing || dep.confidence > existing.confidence) {
      seen.set(key, dep);
    }
  }

  const result = [...seen.values()].sort((a, b) => b.confidence - a.confidence);
  console.log(`Inferred ${result.length} dependencies across ${tools.length} tools`);
  return result;
}
