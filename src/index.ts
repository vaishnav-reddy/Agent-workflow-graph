/**
 * index.ts
 * Main entry point for the Composio Tool Dependency Graph system.
 *
 * Pipeline:
 *   1. Fetch tools from Composio (Google Super + GitHub)
 *   2. Extract semantic entities from parameters/outputs
 *   3. Infer dependencies between tools
 *   4. Build directed graph
 *   5. Visualize (Mermaid + HTML)
 *   6. Run example execution plans (bonus)
 */

import { loadTools } from "./fetchTools.ts";
import { annotateTools } from "./entityExtractor.ts";
import { inferDependencies } from "./dependencyMatcher.ts";
import { buildGraph, graphStats } from "./graphBuilder.ts";
import { saveOutputs } from "./visualizer.ts";
import { buildExecutionPlan, formatPlan } from "./planner.ts";
import { writeFile } from "fs/promises";

async function main() {
  console.log("╔══════════════════════════════════════════════════════╗");
  console.log("║   Composio Tool Dependency Graph Builder             ║");
  console.log("╚══════════════════════════════════════════════════════╝\n");

  // ── Step 1: Fetch tools ──────────────────────────────────────────────────
  const rawTools = await loadTools();

  // ── Step 2: Annotate with semantic entities ──────────────────────────────
  console.log("Extracting semantic entities...");
  const tools = annotateTools(rawTools);

  const withEntities = tools.filter(
    (t) => t.entitiesRequired.length > 0 || t.entitiesProduced.length > 0
  );
  console.log(`  ${withEntities.length} tools have recognized entities\n`);

  // ── Step 3: Infer dependencies ───────────────────────────────────────────
  console.log("Inferring dependencies...");
  const dependencies = inferDependencies(tools);

  // Save raw dependency data
  await writeFile(
    "output/dependencies.json",
    JSON.stringify(dependencies, null, 2),
    "utf-8"
  ).catch(() => {
    // output dir may not exist yet — visualizer creates it
  });

  // ── Step 4: Build graph ──────────────────────────────────────────────────
  console.log("\nBuilding dependency graph...");
  const graph = buildGraph(tools, dependencies);

  // Print stats
  const stats = graphStats(graph);
  console.log("\n── Graph Statistics ──────────────────────────────────");
  console.log(`  Nodes (tools):     ${stats.totalNodes}`);
  console.log(`  Edges (deps):      ${stats.totalEdges}`);
  console.log(`  Connected tools:   ${stats.totalNodes - stats.isolatedNodes}`);
  console.log(`  Top producer:      ${stats.mostConnectedProducer}`);
  console.log(`  Top consumer:      ${stats.mostConnectedConsumer}`);
  console.log("\n  Entity coverage:");
  for (const [entity, count] of Object.entries(stats.entityCoverage).sort(
    (a, b) => b[1] - a[1]
  )) {
    console.log(`    ${entity.padEnd(20)} ${count} edges`);
  }

  // ── Step 5: Visualize ────────────────────────────────────────────────────
  console.log("\nGenerating visualizations...");
  await saveOutputs(graph);

  // Also save full dependency JSON now that output dir exists
  await writeFile(
    "output/dependencies.json",
    JSON.stringify(dependencies, null, 2),
    "utf-8"
  );
  console.log("  output/dependencies.json     (Raw dependency data)");

  // Save normalized tools
  await writeFile(
    "output/tools.json",
    JSON.stringify(tools, null, 2),
    "utf-8"
  );
  console.log("  output/tools.json            (Normalized tool metadata)");

  // ── Step 6: Execution planner (bonus) ────────────────────────────────────
  const hasLLM = process.env.GROK_API_KEY || process.env.OPENROUTER_API_KEY;
  if (hasLLM) {
    console.log("\n── Execution Planner Demo ────────────────────────────");

    const goals = [
      "Reply to the latest email from John",
      "Create a GitHub issue and assign it to a team member",
      "Send an email to a contact found by name",
    ];

    for (const goal of goals) {
      try {
        const plan = await buildExecutionPlan(goal, tools, graph);
        console.log(formatPlan(plan));
      } catch (err) {
        console.warn(`  Planner failed for "${goal}":`, err);
      }
    }
  } else {
    console.log("\nSkipping planner demo (no LLM API key set)");
  }

  console.log("\n✓ Done. Open output/dependency-graph.html in your browser.\n");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
