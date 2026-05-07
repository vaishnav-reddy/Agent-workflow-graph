/**
 * planner.ts
 * Lightweight execution planner that resolves a natural-language goal
 * into an ordered sequence of tool calls using the dependency graph.
 *
 * Uses Grok (xAI) via OpenAI-compatible API for semantic goal matching,
 * then topologically sorts the required tools.
 */

import OpenAI from "openai";
import type {
  DependencyGraph,
  ExecutionPlan,
  ExecutionStep,
  NormalizedTool,
} from "./types.ts";

// Support both xAI Grok and Groq (OpenAI-compatible APIs)
function createLLMClient(): { client: OpenAI; model: string } {
  if (process.env.GROK_API_KEY?.startsWith("xai-")) {
    return {
      client: new OpenAI({
        apiKey: process.env.GROK_API_KEY,
        baseURL: "https://api.x.ai/v1",
      }),
      model: "grok-3-mini",
    };
  }

  if (process.env.GROK_API_KEY) {
    // Groq API (key starts with gsk_)
    return {
      client: new OpenAI({
        apiKey: process.env.GROK_API_KEY,
        baseURL: "https://api.groq.com/openai/v1",
      }),
      model: "llama-3.3-70b-versatile",
    };
  }

  if (process.env.OPENROUTER_API_KEY) {
    return {
      client: new OpenAI({
        apiKey: process.env.OPENROUTER_API_KEY,
        baseURL: "https://openrouter.ai/api/v1",
      }),
      model: "meta-llama/llama-3.3-70b-instruct",
    };
  }

  throw new Error("No LLM API key found. Set GROK_API_KEY or OPENROUTER_API_KEY.");
}

const { client: llm, model: LLM_MODEL } = createLLMClient();

// ─── Topological Sort ─────────────────────────────────────────────────────────

/**
 * Given a set of target tools and the full graph, return them in dependency order.
 * Uses iterative DFS-based topological sort.
 */
function topologicalSort(
  toolNames: string[],
  graph: DependencyGraph
): string[] {
  const visited = new Set<string>();
  const result: string[] = [];

  function visit(name: string) {
    if (visited.has(name)) return;
    visited.add(name);

    // Visit prerequisites first
    const prereqs = graph.edges
      .filter((e) => e.target === name && toolNames.includes(e.source))
      .map((e) => e.source);

    for (const prereq of prereqs) {
      visit(prereq);
    }

    result.push(name);
  }

  for (const name of toolNames) {
    visit(name);
  }

  return result;
}

// ─── Goal → Tools Matching ────────────────────────────────────────────────────

/**
 * Use LLM to identify which tools are needed to accomplish a goal.
 * Pre-filters tools by keyword relevance to stay within token limits.
 */
async function matchGoalToTools(
  goal: string,
  tools: NormalizedTool[]
): Promise<{ toolNames: string[]; reasoning: string }> {
  // Pre-filter: only send tools that are semantically relevant to the goal
  // Extract keywords from goal and match against tool names/descriptions
  const goalWords = goal.toLowerCase().split(/\W+/).filter((w) => w.length > 3);

  const relevant = tools.filter((t) => {
    const text = `${t.name} ${t.description}`.toLowerCase();
    return goalWords.some((word) => text.includes(word));
  });

  // Cap at 50 tools to stay within token limits
  const candidates = relevant.slice(0, 50);

  if (candidates.length === 0) {
    return { toolNames: [], reasoning: "No relevant tools found for this goal." };
  }

  const toolSummaries = candidates
    .map((t) => `- ${t.name}: ${t.description.slice(0, 100)}`)
    .join("\n");

  const prompt = `You are an AI agent planner. Given a user goal and available tools, identify the minimal set of tools needed.

Goal: "${goal}"

Tools:
${toolSummaries}

Return JSON only: {"tools": ["TOOL_NAME_1", "TOOL_NAME_2"], "reasoning": "brief explanation"}`;

  const response = await llm.chat.completions.create({
    model: LLM_MODEL,
    messages: [{ role: "user", content: prompt }],
    temperature: 0.1,
    max_tokens: 500,
  });

  const content = response.choices[0]?.message?.content ?? "{}";

  try {
    const jsonMatch = content.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch?.[0] ?? "{}");
    return {
      toolNames: parsed.tools ?? [],
      reasoning: parsed.reasoning ?? "No reasoning provided",
    };
  } catch {
    console.warn("Failed to parse LLM response, falling back to empty plan");
    return { toolNames: [], reasoning: "Parse error" };
  }
}

// ─── Plan Builder ─────────────────────────────────────────────────────────────

/**
 * Build an execution plan for a natural-language goal.
 */
export async function buildExecutionPlan(
  goal: string,
  tools: NormalizedTool[],
  graph: DependencyGraph
): Promise<ExecutionPlan> {
  console.log(`\nPlanning execution for: "${goal}"`);

  const { toolNames, reasoning } = await matchGoalToTools(goal, tools);

  if (toolNames.length === 0) {
    return {
      goal,
      steps: [],
      reasoning: "No matching tools found for this goal.",
    };
  }

  // Validate tool names exist
  const validNames = toolNames.filter((name) =>
    tools.some((t) => t.name === name)
  );

  // Topologically sort
  const ordered = topologicalSort(validNames, graph);

  // Build steps with dependency context
  const steps: ExecutionStep[] = ordered.map((toolName, idx) => {
    const tool = tools.find((t) => t.name === toolName)!;
    const nextTool = ordered[idx + 1];

    // Find what this tool produces for the next step
    const producesFor = nextTool
      ? graph.edges.find(
          (e) => e.source === toolName && e.target === nextTool
        )?.entity
      : undefined;

    return {
      order: idx + 1,
      tool: toolName,
      toolkit: tool?.toolkit ?? "unknown",
      reason: `Provides ${
        tool?.entitiesProduced.map((e) => e.type).join(", ") || "data"
      } needed for the goal`,
      producesFor: producesFor
        ? `${nextTool} (via ${producesFor})`
        : undefined,
    };
  });

  return { goal, steps, reasoning };
}

/**
 * Format an execution plan for console output.
 */
export function formatPlan(plan: ExecutionPlan): string {
  const lines: string[] = [
    `\n${"═".repeat(60)}`,
    `EXECUTION PLAN: "${plan.goal}"`,
    `${"═".repeat(60)}`,
    `Reasoning: ${plan.reasoning}`,
    "",
    "Steps:",
  ];

  for (const step of plan.steps) {
    lines.push(
      `  ${step.order}. [${step.toolkit.toUpperCase()}] ${step.tool}`
    );
    lines.push(`     → ${step.reason}`);
    if (step.producesFor) {
      lines.push(`     → Feeds into: ${step.producesFor}`);
    }
  }

  lines.push(`${"═".repeat(60)}\n`);
  return lines.join("\n");
}
