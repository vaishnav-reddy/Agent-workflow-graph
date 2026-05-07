/**
 * graphBuilder.ts
 * Constructs a directed dependency graph from tools and inferred dependencies.
 */

import type {
  Dependency,
  DependencyGraph,
  GraphEdge,
  GraphNode,
  NormalizedTool,
  SemanticEntityType,
} from "./types.ts";

/**
 * Build a DependencyGraph from normalized tools and their inferred dependencies.
 * Only tools that participate in at least one dependency edge are included as nodes
 * (plus isolated tools are included for completeness).
 */
export function buildGraph(
  tools: NormalizedTool[],
  dependencies: Dependency[]
): DependencyGraph {
  const nodes = new Map<string, GraphNode>();
  const edges: GraphEdge[] = [];

  // Build node map from all tools
  for (const tool of tools) {
    nodes.set(tool.name, {
      id: tool.name,
      toolkit: tool.toolkit,
      displayName: tool.displayName,
      description: tool.description,
      entitiesProduced: tool.entitiesProduced.map((e) => e.type),
      entitiesRequired: tool.entitiesRequired.map((e) => e.type),
    });
  }

  // Build edges from dependencies
  for (const dep of dependencies) {
    edges.push({
      source: dep.sourceTool,
      target: dep.targetTool,
      entity: dep.sharedEntity,
      rawField: dep.rawField,
      dependencyType: dep.dependencyType,
      confidence: dep.confidence,
      reasoning: dep.reasoning,
    });
  }

  console.log(
    `Graph built: ${nodes.size} nodes, ${edges.length} edges`
  );

  return { nodes, edges };
}

/**
 * Get all tools that a given tool depends on (its prerequisites).
 */
export function getPrerequisites(
  toolName: string,
  graph: DependencyGraph
): GraphEdge[] {
  return graph.edges.filter((e) => e.target === toolName);
}

/**
 * Get all tools that depend on a given tool (its dependents).
 */
export function getDependents(
  toolName: string,
  graph: DependencyGraph
): GraphEdge[] {
  return graph.edges.filter((e) => e.source === toolName);
}

/**
 * Compute graph statistics for reporting.
 */
export function graphStats(graph: DependencyGraph): {
  totalNodes: number;
  totalEdges: number;
  isolatedNodes: number;
  mostConnectedProducer: string;
  mostConnectedConsumer: string;
  entityCoverage: Record<string, number>;
} {
  const outDegree = new Map<string, number>();
  const inDegree = new Map<string, number>();
  const entityCount: Record<string, number> = {};

  for (const edge of graph.edges) {
    outDegree.set(edge.source, (outDegree.get(edge.source) ?? 0) + 1);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
    entityCount[edge.entity] = (entityCount[edge.entity] ?? 0) + 1;
  }

  const connectedNodes = new Set([
    ...outDegree.keys(),
    ...inDegree.keys(),
  ]);
  const isolatedNodes = graph.nodes.size - connectedNodes.size;

  const mostConnectedProducer = [...outDegree.entries()].sort(
    (a, b) => b[1] - a[1]
  )[0]?.[0] ?? "none";

  const mostConnectedConsumer = [...inDegree.entries()].sort(
    (a, b) => b[1] - a[1]
  )[0]?.[0] ?? "none";

  return {
    totalNodes: graph.nodes.size,
    totalEdges: graph.edges.length,
    isolatedNodes,
    mostConnectedProducer,
    mostConnectedConsumer,
    entityCoverage: entityCount,
  };
}
