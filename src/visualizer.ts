/**
 * visualizer.ts
 * Generates Mermaid diagram syntax and a self-contained HTML visualization
 * of the tool dependency graph.
 */

import { writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import type { DependencyGraph, GraphEdge } from "./types.ts";
import { graphStats } from "./graphBuilder.ts";

// ─── Mermaid Generator ────────────────────────────────────────────────────────

/**
 * Sanitize a tool name for use as a Mermaid node ID.
 */
function mermaidId(name: string): string {
  return name.replace(/[^a-zA-Z0-9_]/g, "_");
}

/**
 * Shorten a tool name for display (remove toolkit prefix if redundant).
 */
function shortName(name: string): string {
  // e.g. GMAIL_LIST_THREADS → LIST_THREADS (keep last 2 segments)
  const parts = name.split("_");
  if (parts.length > 3) return parts.slice(1).join("_");
  return name;
}

/**
 * Generate Mermaid flowchart syntax from the dependency graph.
 * Groups nodes by toolkit using subgraphs.
 */
export function generateMermaid(graph: DependencyGraph): string {
  const lines: string[] = ["graph TD"];

  // Group nodes by toolkit
  const byToolkit = new Map<string, string[]>();
  for (const [name, node] of graph.nodes) {
    if (!byToolkit.has(node.toolkit)) byToolkit.set(node.toolkit, []);
    byToolkit.get(node.toolkit)!.push(name);
  }

  // Only include nodes that have edges
  const connectedNodes = new Set<string>();
  for (const edge of graph.edges) {
    connectedNodes.add(edge.source);
    connectedNodes.add(edge.target);
  }

  // Subgraphs per toolkit
  for (const [toolkit, toolNames] of byToolkit) {
    const connected = toolNames.filter((n) => connectedNodes.has(n));
    if (connected.length === 0) continue;

    lines.push(`  subgraph ${toolkit.toUpperCase()}`);
    for (const name of connected) {
      lines.push(`    ${mermaidId(name)}["${shortName(name)}"]`);
    }
    lines.push("  end");
  }

  lines.push("");

  // Edges — group by entity type for readability
  const edgesByEntity = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    if (!edgesByEntity.has(edge.entity)) edgesByEntity.set(edge.entity, []);
    edgesByEntity.get(edge.entity)!.push(edge);
  }

  for (const [entity, edges] of edgesByEntity) {
    lines.push(`  %% ${entity}`);
    for (const edge of edges) {
      const label = `via ${edge.rawField}`;
      lines.push(
        `  ${mermaidId(edge.source)} -->|"${label}"| ${mermaidId(edge.target)}`
      );
    }
  }

  return lines.join("\n");
}

// ─── HTML Generator ───────────────────────────────────────────────────────────

/**
 * Generate a self-contained HTML page with an interactive graph visualization
 * using vis-network (loaded from CDN).
 */
export function generateHTML(graph: DependencyGraph): string {
  const stats = graphStats(graph);

  // Cap edges for visualization to keep HTML file size manageable.
  // Full data is always available in output/dependencies.json.
  // Priority: highest confidence first, spread across entity types.
  const MAX_VIS_EDGES = 2000;
  const visEdgeSet: GraphEdge[] = [];
  const perEntityBudget = Math.floor(MAX_VIS_EDGES / 10);
  const entityBudgetCount: Record<string, number> = {};

  for (const edge of [...graph.edges].sort((a, b) => b.confidence - a.confidence)) {
    const count = entityBudgetCount[edge.entity] ?? 0;
    if (count < perEntityBudget) {
      visEdgeSet.push(edge);
      entityBudgetCount[edge.entity] = count + 1;
    }
    if (visEdgeSet.length >= MAX_VIS_EDGES) break;
  }

  // Only include nodes that appear in the capped edge set
  const connectedNodes = new Set<string>();
  for (const edge of visEdgeSet) {
    connectedNodes.add(edge.source);
    connectedNodes.add(edge.target);
  }

  // Toolkit → color mapping
  const toolkitColors: Record<string, { bg: string; border: string }> = {
    googlesuper: { bg: "#4285F4", border: "#1a73e8" },
    github:      { bg: "#24292e", border: "#0366d6" },
    unknown:     { bg: "#6c757d", border: "#495057" },
  };

  // Entity → edge color
  const entityColors: Record<string, string> = {
    THREAD:         "#EA4335",
    EMAIL:          "#FBBC04",
    CONTACT:        "#34A853",
    REPOSITORY:     "#0366d6",
    ISSUE:          "#e36209",
    PULL_REQUEST:   "#6f42c1",
    COMMIT:         "#005cc5",
    BRANCH:         "#0075ca",
    FILE:           "#28a745",
    DRIVE_FILE:     "#34A853",
    DOCUMENT:       "#4285F4",
    SPREADSHEET:    "#0F9D58",
    CALENDAR_EVENT: "#F4B400",
    CHAT_MESSAGE:   "#00BCD4",
    CHAT_SPACE:     "#009688",
    USER:           "#9C27B0",
    ORGANIZATION:   "#673AB7",
    TEAM:           "#3F51B5",
    LABEL:          "#795548",
    MILESTONE:      "#FF5722",
    RELEASE:        "#607D8B",
    WORKFLOW:       "#FF9800",
    COMMENT:        "#9E9E9E",
    ATTACHMENT:     "#795548",
    FORM:           "#E91E63",
    UNKNOWN:        "#aaaaaa",
  };

  // Build vis-network nodes
  const visNodes = [...graph.nodes.entries()]
    .filter(([name]) => connectedNodes.has(name))
    .map(([name, node]) => {
      const colors = toolkitColors[node.toolkit] ?? toolkitColors["unknown"]!;
      const label = node.displayName || shortName(name);
      return {
        id: name,
        label: label.length > 30 ? label.slice(0, 28) + "…" : label,
        title: `<b>${name}</b><br/><i>${node.displayName}</i><br/>${node.toolkit}<br/>${node.description.slice(0, 120)}`,
        color: { background: colors.bg, border: colors.border },
        font: { color: "#ffffff", size: 11 },
        shape: "box",
        margin: 8,
      };
    });

  // Build vis-network edges
  const visEdges = visEdgeSet.map((edge, idx) => ({
    id: idx,
    from: edge.source,
    to: edge.target,
    label: edge.rawField,
    title: edge.reasoning,
    color: { color: entityColors[edge.entity] ?? "#aaaaaa", opacity: 0.8 },
    font: { size: 9, color: "#333" },
    arrows: "to",
    smooth: { type: "curvedCW", roundness: 0.2 },
    width: Math.max(1, Math.round(edge.confidence * 3)),
    dashes: edge.dependencyType === "optional",
  }));

  // Stats table rows
  const entityRows = Object.entries(stats.entityCoverage)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([entity, count]) =>
        `<tr><td>${entity}</td><td>${count}</td></tr>`
    )
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Composio Tool Dependency Graph</title>
  <script src="https://unpkg.com/vis-network@9.1.9/dist/vis-network.min.js"></script>
  <link rel="stylesheet" href="https://unpkg.com/vis-network@9.1.9/dist/dist/vis-network.min.css" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #0d1117; color: #c9d1d9; }
    header { padding: 20px 32px; background: #161b22; border-bottom: 1px solid #30363d; display: flex; align-items: center; gap: 16px; }
    header h1 { font-size: 20px; font-weight: 600; color: #f0f6fc; }
    header .badge { padding: 4px 10px; border-radius: 20px; font-size: 12px; font-weight: 500; }
    .badge-google { background: #1a73e8; color: white; }
    .badge-github { background: #238636; color: white; }
    .layout { display: flex; height: calc(100vh - 65px); }
    #graph { flex: 1; background: #0d1117; }
    .sidebar { width: 300px; background: #161b22; border-left: 1px solid #30363d; overflow-y: auto; padding: 16px; }
    .sidebar h2 { font-size: 14px; font-weight: 600; color: #f0f6fc; margin-bottom: 12px; text-transform: uppercase; letter-spacing: 0.5px; }
    .stat-card { background: #21262d; border: 1px solid #30363d; border-radius: 8px; padding: 12px; margin-bottom: 10px; }
    .stat-card .value { font-size: 28px; font-weight: 700; color: #58a6ff; }
    .stat-card .label { font-size: 12px; color: #8b949e; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th { text-align: left; padding: 6px 8px; color: #8b949e; border-bottom: 1px solid #30363d; }
    td { padding: 5px 8px; border-bottom: 1px solid #21262d; }
    tr:hover td { background: #21262d; }
    .legend { margin-top: 16px; }
    .legend-item { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; font-size: 12px; }
    .legend-dot { width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0; }
    #tooltip { position: fixed; background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 10px 14px; font-size: 12px; max-width: 280px; pointer-events: none; display: none; z-index: 100; }
    .controls { padding: 12px 16px; background: #161b22; border-bottom: 1px solid #30363d; display: flex; gap: 8px; align-items: center; }
    .btn { padding: 5px 12px; border-radius: 6px; border: 1px solid #30363d; background: #21262d; color: #c9d1d9; cursor: pointer; font-size: 12px; }
    .btn:hover { background: #30363d; }
    select { padding: 5px 10px; border-radius: 6px; border: 1px solid #30363d; background: #21262d; color: #c9d1d9; font-size: 12px; }
  </style>
</head>
<body>
  <header>
    <h1>🔗 Composio Tool Dependency Graph</h1>
    <span class="badge badge-google">Google Super</span>
    <span class="badge badge-github">GitHub</span>
  </header>
  <div class="controls">
    <button class="btn" onclick="network.fit()">Fit View</button>
    <button class="btn" onclick="network.setOptions({physics:{enabled:true}})">Animate</button>
    <button class="btn" onclick="network.setOptions({physics:{enabled:false}})">Freeze</button>
    <select id="filterEntity" onchange="filterByEntity(this.value)">
      <option value="">All Entities</option>
      ${Object.keys(entityColors).map((e) => `<option value="${e}">${e}</option>`).join("\n      ")}
    </select>
  </div>
  <div class="layout">
    <div id="graph"></div>
    <div class="sidebar">
      <h2>Statistics</h2>
      <div class="stat-card"><div class="value">${stats.totalNodes}</div><div class="label">Total Tools</div></div>
      <div class="stat-card"><div class="value">${stats.totalEdges}</div><div class="label">Dependencies</div></div>
      <div class="stat-card"><div class="value">${stats.totalNodes - stats.isolatedNodes}</div><div class="label">Connected Tools</div></div>

      <h2 style="margin-top:20px">Top Producer</h2>
      <div class="stat-card"><div class="value" style="font-size:13px;word-break:break-all">${stats.mostConnectedProducer}</div><div class="label">Most outgoing edges</div></div>

      <h2 style="margin-top:20px">Entity Coverage</h2>
      <table>
        <tr><th>Entity</th><th>Edges</th></tr>
        ${entityRows}
      </table>

      <div class="legend" style="margin-top:20px">
        <h2>Toolkit Legend</h2>
        <div class="legend-item"><div class="legend-dot" style="background:#4285F4"></div>Google Super</div>
        <div class="legend-item"><div class="legend-dot" style="background:#24292e;border:1px solid #0366d6"></div>GitHub</div>
      </div>
    </div>
  </div>

  <script>
    const nodes = new vis.DataSet(${JSON.stringify(visNodes, null, 2)});
    const edges = new vis.DataSet(${JSON.stringify(visEdges, null, 2)});
    const allEdges = ${JSON.stringify(visEdges, null, 2)};

    const container = document.getElementById('graph');
    const options = {
      physics: {
        enabled: true,
        solver: 'forceAtlas2Based',
        forceAtlas2Based: { gravitationalConstant: -50, centralGravity: 0.01, springLength: 120, springConstant: 0.08 },
        stabilization: { iterations: 200 }
      },
      interaction: { hover: true, tooltipDelay: 100, navigationButtons: true, keyboard: true },
      layout: { improvedLayout: true },
    };

    const network = new vis.Network(container, { nodes, edges }, options);

    function filterByEntity(entity) {
      if (!entity) {
        edges.clear();
        edges.add(allEdges);
        return;
      }
      const filtered = allEdges.filter(e => {
        const original = ${JSON.stringify(visEdgeSet)}.find(orig => orig.source === e.from && orig.target === e.to);
        return original && original.entity === entity;
      });
      edges.clear();
      edges.add(filtered);
    }
  </script>
</body>
</html>`;
}

// ─── File Output ──────────────────────────────────────────────────────────────

export async function saveOutputs(graph: DependencyGraph): Promise<void> {
  const outDir = "output";
  if (!existsSync(outDir)) await mkdir(outDir, { recursive: true });

  const mermaid = generateMermaid(graph);
  const html = generateHTML(graph);

  await writeFile(`${outDir}/dependency-graph.md`, `\`\`\`mermaid\n${mermaid}\n\`\`\``, "utf-8");
  await writeFile(`${outDir}/dependency-graph.mmd`, mermaid, "utf-8");
  await writeFile(`${outDir}/dependency-graph.html`, html, "utf-8");

  console.log("\nOutputs saved:");
  console.log("  output/dependency-graph.md   (Mermaid in markdown)");
  console.log("  output/dependency-graph.mmd  (Raw Mermaid)");
  console.log("  output/dependency-graph.html (Interactive HTML)");
}
