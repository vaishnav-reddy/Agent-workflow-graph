/**
 * Core type definitions for the Composio Tool Dependency Graph system.
 */

// ─── Raw Tool Schema (actual Composio API shape) ──────────────────────────────

export interface RawToolParameter {
  type?: string;
  description?: string;
  title?: string;
  default?: unknown;
  enum?: string[];
  items?: RawToolParameter;
  properties?: Record<string, RawToolParameter>;
  required?: string[];
  pattern?: string;
  examples?: string[];
  $ref?: string;
}

export interface RawTool {
  slug: string;
  name: string;
  description?: string;
  toolkit?: { slug: string; name: string };
  inputParameters?: {
    type?: string;
    properties?: Record<string, RawToolParameter>;
    required?: string[];
    title?: string;
  };
  outputParameters?: {
    type?: string;
    properties?: Record<string, RawToolParameter>;
    required?: string[];
    title?: string;
    $defs?: Record<string, { properties?: Record<string, RawToolParameter> }>;
  };
  tags?: string[];
}

// ─── Normalized Tool ──────────────────────────────────────────────────────────

export interface NormalizedTool {
  name: string;           // slug, e.g. GOOGLESUPER_ADD_LABEL_TO_EMAIL
  displayName: string;    // human name, e.g. "Modify email labels"
  toolkit: string;        // e.g. "googlesuper"
  description: string;
  requiredParams: string[];
  allParams: string[];
  paramDescriptions: Record<string, string>; // field → description text
  outputRef: string;      // e.g. "GmailMessageResponse"
  outputFields: string[]; // fields extracted from $defs if available
  entitiesRequired: SemanticEntity[];
  entitiesProduced: SemanticEntity[];
}

// ─── Semantic Entities ────────────────────────────────────────────────────────

export type SemanticEntityType =
  | "THREAD"
  | "EMAIL"
  | "CONTACT"
  | "REPOSITORY"
  | "ISSUE"
  | "PULL_REQUEST"
  | "COMMIT"
  | "BRANCH"
  | "FILE"
  | "LABEL"
  | "MILESTONE"
  | "RELEASE"
  | "WORKFLOW"
  | "CALENDAR_EVENT"
  | "DRIVE_FILE"
  | "SPREADSHEET"
  | "DOCUMENT"
  | "FORM"
  | "CHAT_MESSAGE"
  | "CHAT_SPACE"
  | "USER"
  | "ORGANIZATION"
  | "TEAM"
  | "COMMENT"
  | "REACTION"
  | "ATTACHMENT"
  | "UNKNOWN";

export interface SemanticEntity {
  type: SemanticEntityType;
  rawField: string;
  confidence: number; // 0–1
}

// ─── Dependency ───────────────────────────────────────────────────────────────

export type DependencyType = "direct" | "lookup" | "enrichment" | "optional";

export interface Dependency {
  sourceTool: string;
  targetTool: string;
  sharedEntity: SemanticEntityType;
  rawField: string;
  confidence: number;
  dependencyType: DependencyType;
  reasoning: string;
}

// ─── Graph ────────────────────────────────────────────────────────────────────

export interface GraphNode {
  id: string;
  toolkit: string;
  displayName: string;
  description: string;
  entitiesProduced: SemanticEntityType[];
  entitiesRequired: SemanticEntityType[];
}

export interface GraphEdge {
  source: string;
  target: string;
  entity: SemanticEntityType;
  rawField: string;
  dependencyType: DependencyType;
  confidence: number;
  reasoning: string;
}

export interface DependencyGraph {
  nodes: Map<string, GraphNode>;
  edges: GraphEdge[];
}

// ─── Planner ─────────────────────────────────────────────────────────────────

export interface ExecutionStep {
  order: number;
  tool: string;
  toolkit: string;
  reason: string;
  producesFor?: string;
}

export interface ExecutionPlan {
  goal: string;
  steps: ExecutionStep[];
  reasoning: string;
}
