/**
 * fetchTools.ts
 * Fetches raw tool metadata from Composio for Google Super and GitHub toolkits.
 * Normalizes the raw Composio schema into a consistent NormalizedTool structure.
 */

import { Composio } from "@composio/core";
import type { NormalizedTool, RawTool } from "./types.ts";

const TOOLKITS = ["googlesuper", "github"] as const;

// ─── Fetch ────────────────────────────────────────────────────────────────────

async function fetchRawTools(): Promise<RawTool[]> {
  const composio = new Composio({ apiKey: process.env.COMPOSIO_API_KEY });
  const allTools: RawTool[] = [];

  for (const toolkit of TOOLKITS) {
    console.log(`  Fetching tools for toolkit: ${toolkit}...`);
    try {
      const tools = await composio.tools.getRawComposioTools({
        toolkits: [toolkit],
        limit: 1000,
      });
      const toolArray: RawTool[] = Array.isArray(tools)
        ? tools
        : Object.values(tools);
      allTools.push(...toolArray);
      console.log(`  ✓ ${toolArray.length} tools fetched from ${toolkit}`);
    } catch (err) {
      console.warn(`  ✗ Failed to fetch ${toolkit}:`, err);
    }
  }

  return allTools;
}

// ─── Normalization ────────────────────────────────────────────────────────────

/**
 * Extract the $ref type name from an output schema reference.
 * e.g. "#/$defs/GmailThreadListResponse" → "GmailThreadListResponse"
 */
function extractRefName(ref?: string): string {
  if (!ref) return "";
  return ref.split("/").pop() ?? "";
}

/**
 * Extract output field names from $defs if present, otherwise from
 * the $ref type name itself (used for entity inference).
 */
function extractOutputFields(tool: RawTool): { fields: string[]; refName: string } {
  const outputParams = tool.outputParameters;
  if (!outputParams) return { fields: [], refName: "" };

  // Get the $ref name from the data property
  const dataRef = outputParams.properties?.["data"]?.["$ref"] as string | undefined;
  const refName = extractRefName(dataRef);

  // If $defs are present (sometimes they are), extract field names
  const defs = (outputParams as Record<string, unknown>)["$defs"] as
    | Record<string, { properties?: Record<string, unknown> }>
    | undefined;

  if (defs && refName && defs[refName]?.properties) {
    return {
      fields: Object.keys(defs[refName].properties!),
      refName,
    };
  }

  // Fall back to using the ref name as a signal (parsed by entityExtractor)
  return { fields: [], refName };
}

/**
 * Extract param descriptions for semantic analysis.
 */
function extractParamDescriptions(tool: RawTool): Record<string, string> {
  const props = tool.inputParameters?.properties ?? {};
  const result: Record<string, string> = {};
  for (const [key, val] of Object.entries(props)) {
    if (val.description) result[key] = val.description;
  }
  return result;
}

/**
 * Normalize a raw Composio tool into a clean NormalizedTool.
 */
function normalizeTool(raw: RawTool): NormalizedTool {
  const props = raw.inputParameters?.properties ?? {};
  const required = raw.inputParameters?.required ?? [];
  const allParams = Object.keys(props);
  const { fields: outputFields, refName: outputRef } = extractOutputFields(raw);

  return {
    name: raw.slug,
    displayName: raw.name,
    toolkit: raw.toolkit?.slug ?? "unknown",
    description: raw.description ?? "",
    requiredParams: required.filter((r) => allParams.includes(r)),
    allParams,
    paramDescriptions: extractParamDescriptions(raw),
    outputRef,
    outputFields,
    entitiesRequired: [], // filled by entityExtractor
    entitiesProduced: [], // filled by entityExtractor
  };
}

// ─── Public API ───────────────────────────────────────────────────────────────

export async function loadTools(): Promise<NormalizedTool[]> {
  console.log("Fetching tools from Composio...");
  const raw = await fetchRawTools();
  const normalized = raw.map(normalizeTool);
  console.log(`Total tools loaded: ${normalized.length}\n`);
  return normalized;
}
