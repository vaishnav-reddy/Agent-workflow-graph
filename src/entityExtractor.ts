/**
 * entityExtractor.ts
 *
 * Maps raw parameter/output field names AND output response type names
 * to semantic entity types using pattern matching.
 *
 * Two-pass strategy:
 *   1. Input params → entitiesRequired (what the tool needs)
 *   2. Output $ref name + output fields → entitiesProduced (what the tool returns)
 *
 * Since Composio doesn't return $defs inline, we infer produced entities from:
 *   - The outputRef type name (e.g. "GmailThreadListResponse" → THREAD)
 *   - The tool slug/description (e.g. "LIST_THREADS" → THREAD)
 *   - Any output fields if available
 */

import type { NormalizedTool, SemanticEntity, SemanticEntityType } from "./types.ts";

// ─── Field-level patterns ─────────────────────────────────────────────────────
// [regex, entity type, confidence]

const FIELD_PATTERNS: Array<[RegExp, SemanticEntityType, number]> = [
  // Gmail / Threads
  [/thread[_\-]?id/i,                "THREAD",         0.95],
  [/message[_\-]?id/i,               "THREAD",         0.88],
  [/\bthread\b/i,                    "THREAD",         0.75],

  // Email addresses
  [/email[_\-]?address/i,            "EMAIL",          0.95],
  [/recipient[_\-]?email/i,          "EMAIL",          0.95],
  [/\bemail\b/i,                     "EMAIL",          0.80],
  [/\bto\b/i,                        "EMAIL",          0.55],
  [/\bcc\b/i,                        "EMAIL",          0.60],
  [/\bbcc\b/i,                       "EMAIL",          0.60],
  [/sender[_\-]?email/i,             "EMAIL",          0.85],

  // Contacts
  [/contact[_\-]?id/i,               "CONTACT",        0.95],
  [/contact[_\-]?name/i,             "CONTACT",        0.90],
  [/\bcontact\b/i,                   "CONTACT",        0.75],
  [/resource[_\-]?name/i,            "CONTACT",        0.60],

  // Google Drive / Files
  [/file[_\-]?id/i,                  "DRIVE_FILE",     0.90],
  [/\bfile\b/i,                      "DRIVE_FILE",     0.65],

  // Google Docs
  [/document[_\-]?id/i,              "DOCUMENT",       0.95],
  [/doc[_\-]?id/i,                   "DOCUMENT",       0.88],

  // Google Sheets
  [/spreadsheet[_\-]?id/i,           "SPREADSHEET",    0.95],
  [/sheet[_\-]?id/i,                 "SPREADSHEET",    0.85],

  // Google Forms
  [/form[_\-]?id/i,                  "FORM",           0.90],

  // Google Calendar
  [/event[_\-]?id/i,                 "CALENDAR_EVENT", 0.95],
  [/calendar[_\-]?id/i,              "CALENDAR_EVENT", 0.85],
  [/\bevent\b/i,                     "CALENDAR_EVENT", 0.65],

  // Google Chat
  [/space[_\-]?(name|id)/i,          "CHAT_SPACE",     0.92],
  [/\bspace\b/i,                     "CHAT_SPACE",     0.70],
  [/chat[_\-]?message/i,             "CHAT_MESSAGE",   0.85],

  // GitHub — Repository
  [/repo(sitory)?[_\-]?(name|id)/i,  "REPOSITORY",     0.95],
  [/\brepo\b/i,                      "REPOSITORY",     0.80],
  [/owner[_\-]?name/i,               "REPOSITORY",     0.65],

  // GitHub — Issues
  [/issue[_\-]?(number|id)/i,        "ISSUE",          0.95],
  [/\bissue\b/i,                     "ISSUE",          0.75],

  // GitHub — Pull Requests
  [/pull[_\-]?request[_\-]?(number|id)?/i, "PULL_REQUEST", 0.95],
  [/\bpr[_\-]?(number|id)\b/i,       "PULL_REQUEST",   0.90],
  [/pull[_\-]?number/i,              "PULL_REQUEST",   0.90],

  // GitHub — Commits
  [/commit[_\-]?(sha|hash|id)/i,     "COMMIT",         0.95],
  [/\bsha\b/i,                       "COMMIT",         0.80],
  [/\bcommit\b/i,                    "COMMIT",         0.70],

  // GitHub — Branches
  [/branch[_\-]?name/i,              "BRANCH",         0.95],
  [/\bbranch\b/i,                    "BRANCH",         0.75],
  [/base[_\-]?branch/i,              "BRANCH",         0.88],
  [/head[_\-]?branch/i,              "BRANCH",         0.88],
  [/\bref\b/i,                       "BRANCH",         0.60],

  // GitHub — Labels
  [/label[_\-]?(name|id)/i,          "LABEL",          0.95],
  [/\blabel\b/i,                     "LABEL",          0.75],

  // GitHub — Milestones
  [/milestone[_\-]?(number|id)/i,    "MILESTONE",      0.95],
  [/\bmilestone\b/i,                 "MILESTONE",      0.75],

  // GitHub — Releases
  [/release[_\-]?id/i,               "RELEASE",        0.95],
  [/tag[_\-]?name/i,                 "RELEASE",        0.85],
  [/\brelease\b/i,                   "RELEASE",        0.70],

  // GitHub — Workflows
  [/workflow[_\-]?(id|name)/i,       "WORKFLOW",       0.95],
  [/\bworkflow\b/i,                  "WORKFLOW",       0.70],

  // GitHub — Comments
  [/comment[_\-]?id/i,               "COMMENT",        0.95],
  [/\bcomment\b/i,                   "COMMENT",        0.70],

  // Users / Orgs / Teams
  [/user(name)?[_\-]?id/i,           "USER",           0.90],
  [/\busername\b/i,                  "USER",           0.85],
  [/\buser\b/i,                      "USER",           0.65],
  [/org(anization)?[_\-]?(name|id)/i,"ORGANIZATION",   0.95],
  [/\borg\b/i,                       "ORGANIZATION",   0.75],
  [/team[_\-]?(slug|id|name)/i,      "TEAM",           0.90],
  [/\bteam\b/i,                      "TEAM",           0.70],

  // Attachments
  [/attachment[_\-]?id/i,            "ATTACHMENT",     0.90],
  [/\battachment\b/i,                "ATTACHMENT",     0.70],
];

// ─── Output ref name patterns ─────────────────────────────────────────────────
// Maps response type names to what entity they produce
// e.g. "GmailThreadListResponse" → THREAD

const REF_PATTERNS: Array<[RegExp, SemanticEntityType, number]> = [
  [/thread/i,          "THREAD",         0.90],
  [/message/i,         "THREAD",         0.85],
  [/gmail/i,           "THREAD",         0.70],
  [/contact/i,         "CONTACT",        0.90],
  [/people/i,          "CONTACT",        0.80],
  [/email/i,           "EMAIL",          0.80],
  [/calendar/i,        "CALENDAR_EVENT", 0.85],
  [/event/i,           "CALENDAR_EVENT", 0.80],
  [/drive/i,           "DRIVE_FILE",     0.85],
  [/file/i,            "DRIVE_FILE",     0.80],
  [/document/i,        "DOCUMENT",       0.85],
  [/spreadsheet/i,     "SPREADSHEET",    0.90],
  [/sheet/i,           "SPREADSHEET",    0.80],
  [/form/i,            "FORM",           0.80],
  [/space/i,           "CHAT_SPACE",     0.85],
  [/chat/i,            "CHAT_MESSAGE",   0.80],
  [/repo(sitory)?/i,   "REPOSITORY",     0.90],
  [/issue/i,           "ISSUE",          0.90],
  [/pull/i,            "PULL_REQUEST",   0.90],
  [/commit/i,          "COMMIT",         0.90],
  [/branch/i,          "BRANCH",         0.90],
  [/label/i,           "LABEL",          0.85],
  [/milestone/i,       "MILESTONE",      0.90],
  [/release/i,         "RELEASE",        0.90],
  [/workflow/i,        "WORKFLOW",       0.90],
  [/comment/i,         "COMMENT",        0.85],
  [/user/i,            "USER",           0.80],
  [/org(anization)?/i, "ORGANIZATION",   0.85],
  [/team/i,            "TEAM",           0.85],
];

// ─── Slug-based output inference ─────────────────────────────────────────────
// For tools whose slug contains action verbs + entity nouns,
// infer what they produce (e.g. LIST_THREADS → THREAD)

const SLUG_PRODUCER_PATTERNS: Array<[RegExp, SemanticEntityType, number]> = [
  [/list.*thread|thread.*list/i,      "THREAD",         0.92],
  [/get.*thread|fetch.*thread/i,      "THREAD",         0.92],
  [/list.*message|fetch.*email/i,     "THREAD",         0.85],
  [/search.*contact|list.*contact/i,  "CONTACT",        0.92],
  [/get.*contact|find.*contact/i,     "CONTACT",        0.90],
  [/list.*event|get.*event/i,         "CALENDAR_EVENT", 0.90],
  [/list.*file|get.*file/i,           "DRIVE_FILE",     0.88],
  [/list.*repo|get.*repo/i,           "REPOSITORY",     0.92],
  [/list.*issue|get.*issue/i,         "ISSUE",          0.92],
  [/list.*pull|get.*pull/i,           "PULL_REQUEST",   0.92],
  [/list.*commit|get.*commit/i,       "COMMIT",         0.90],
  [/list.*branch|get.*branch/i,       "BRANCH",         0.90],
  [/list.*label|get.*label/i,         "LABEL",          0.88],
  [/list.*milestone/i,                "MILESTONE",      0.88],
  [/list.*release|get.*release/i,     "RELEASE",        0.88],
  [/list.*workflow/i,                 "WORKFLOW",       0.88],
  [/list.*comment|get.*comment/i,     "COMMENT",        0.88],
  [/list.*member|get.*user/i,         "USER",           0.85],
  [/list.*team|get.*team/i,           "TEAM",           0.88],
  [/list.*space|get.*space/i,         "CHAT_SPACE",     0.88],
];

// ─── Core classification ──────────────────────────────────────────────────────

export function classifyField(fieldName: string): SemanticEntity {
  let best: SemanticEntity = { type: "UNKNOWN", rawField: fieldName, confidence: 0 };

  for (const [pattern, type, confidence] of FIELD_PATTERNS) {
    if (pattern.test(fieldName) && confidence > best.confidence) {
      best = { type, rawField: fieldName, confidence };
    }
  }

  return best;
}

function classifyRef(refName: string): SemanticEntity[] {
  const results: SemanticEntity[] = [];
  const seen = new Set<SemanticEntityType>();

  for (const [pattern, type, confidence] of REF_PATTERNS) {
    if (pattern.test(refName) && !seen.has(type)) {
      seen.add(type);
      results.push({ type, rawField: refName, confidence });
    }
  }

  return results;
}

function classifySlugAsProducer(slug: string, description: string): SemanticEntity[] {
  const text = `${slug} ${description}`;
  const results: SemanticEntity[] = [];
  const seen = new Set<SemanticEntityType>();

  for (const [pattern, type, confidence] of SLUG_PRODUCER_PATTERNS) {
    if (pattern.test(text) && !seen.has(type)) {
      seen.add(type);
      results.push({ type, rawField: slug, confidence });
    }
  }

  return results;
}

// ─── Entity extraction ────────────────────────────────────────────────────────

function dedupeEntities(entities: SemanticEntity[]): SemanticEntity[] {
  const best = new Map<SemanticEntityType, SemanticEntity>();
  for (const e of entities) {
    if (e.type === "UNKNOWN") continue;
    const existing = best.get(e.type);
    if (!existing || e.confidence > existing.confidence) {
      best.set(e.type, e);
    }
  }
  return [...best.values()];
}

function extractRequiredEntities(tool: {
  requiredParams: string[];
  allParams: string[];
  paramDescriptions: Record<string, string>;
}): SemanticEntity[] {
  // Prioritize required params, but also scan optional ones at lower confidence
  const entities: SemanticEntity[] = [];

  for (const param of tool.requiredParams) {
    const e = classifyField(param);
    if (e.type !== "UNKNOWN") entities.push(e);
  }

  // Optional params at 80% confidence
  for (const param of tool.allParams) {
    if (tool.requiredParams.includes(param)) continue;
    const e = classifyField(param);
    if (e.type !== "UNKNOWN") {
      entities.push({ ...e, confidence: e.confidence * 0.8 });
    }
  }

  return dedupeEntities(entities).filter((e) => e.confidence >= 0.5);
}

function extractProducedEntities(tool: {
  name: string;
  description: string;
  outputRef: string;
  outputFields: string[];
}): SemanticEntity[] {
  const entities: SemanticEntity[] = [];

  // From output fields (if $defs were available)
  for (const field of tool.outputFields) {
    const e = classifyField(field);
    if (e.type !== "UNKNOWN") entities.push(e);
  }

  // From the $ref type name
  if (tool.outputRef) {
    entities.push(...classifyRef(tool.outputRef));
  }

  // From slug + description (most reliable for list/get tools)
  entities.push(...classifySlugAsProducer(tool.name, tool.description));

  return dedupeEntities(entities).filter((e) => e.confidence >= 0.6);
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function annotateTools(tools: NormalizedTool[]): NormalizedTool[] {
  return tools.map((tool) => ({
    ...tool,
    entitiesRequired: extractRequiredEntities(tool),
    entitiesProduced: extractProducedEntities(tool),
  }));
}

// Re-export for use in other modules
export type { NormalizedTool };
