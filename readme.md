# Composio Tool Dependency Graph

A system that automatically infers and visualizes dependency relationships between AI agent tools from Composio's **Google Super** and **GitHub** toolkits.

## What It Does

When an AI agent needs to execute a tool, it often needs data that can only come from another tool first. This system maps those relationships automatically.

**Example:**
```
GMAIL_LIST_THREADS ──(thread_id)──► GMAIL_REPLY_TO_THREAD
GOOGLE_CONTACTS_SEARCH ──(email)──► GMAIL_SEND_EMAIL
GITHUB_LIST_REPOS ──(repo_name)──► GITHUB_CREATE_ISSUE
```

## Architecture

```
src/
├── index.ts              # Orchestration pipeline
├── types.ts              # Core type definitions
├── fetchTools.ts         # Composio SDK integration + normalization
├── entityExtractor.ts    # Semantic entity classification
├── dependencyMatcher.ts  # Dependency inference engine
├── graphBuilder.ts       # Directed graph construction
├── visualizer.ts         # Mermaid + HTML output generation
└── planner.ts            # LLM-powered execution planner (bonus)
```

## Pipeline

```
Composio API
    │
    ▼
fetchTools.ts        → Fetches raw tool schemas (params, outputs, descriptions)
    │
    ▼
entityExtractor.ts   → Maps field names to semantic entities (THREAD, EMAIL, REPO...)
    │
    ▼
dependencyMatcher.ts → Finds producer→consumer relationships between tools
    │
    ▼
graphBuilder.ts      → Constructs directed graph (nodes + edges with metadata)
    │
    ▼
visualizer.ts        → Outputs Mermaid diagram + interactive HTML
    │
    ▼
planner.ts           → (Bonus) Resolves natural-language goals into tool sequences
```

## Dependency Inference Logic

### 1. Entity Extraction
Each tool's input parameters and output fields are classified into semantic entity types using regex pattern matching:

| Field Pattern | Entity Type |
|---|---|
| `thread_id`, `message_id` | `THREAD` |
| `email`, `recipient_email` | `EMAIL` |
| `repo_name`, `repository_id` | `REPOSITORY` |
| `issue_number`, `issue_id` | `ISSUE` |
| `pull_request_number` | `PULL_REQUEST` |
| `branch_name`, `ref` | `BRANCH` |
| `commit_sha`, `sha` | `COMMIT` |
| `contact_id`, `contact_name` | `CONTACT` |
| `document_id` | `DOCUMENT` |
| `spreadsheet_id` | `SPREADSHEET` |
| `event_id`, `calendar_id` | `CALENDAR_EVENT` |

### 2. Producer-Consumer Matching
For each tool B that **requires** entity E, find all tools A that **produce** entity E → create edge A → B.

### 3. Confidence Scoring
Each dependency gets a confidence score (0–1) based on:
- Pattern specificity (e.g. `thread_id` scores higher than `id`)
- Whether the parameter is required vs optional
- Combined producer/consumer confidence

### 4. Dependency Types
| Type | Meaning |
|---|---|
| `direct` | Entity flows directly between tools |
| `lookup` | Source is a list/search/get operation |
| `enrichment` | Source adds context (e.g. contacts → email) |
| `optional` | Parameter is not required |

## Setup

```bash
# 1. Install dependencies
bun install

# 2. Set up environment
# Add to .env:
COMPOSIO_API_KEY=your_composio_key
GROK_API_KEY=your_grok_key   # optional, for execution planner
```

## Running

```bash
bun run src/index.ts
```

## Outputs

| File | Description |
|---|---|
| `output/dependency-graph.html` | Interactive graph (open in browser) |
| `output/dependency-graph.mmd` | Raw Mermaid diagram |
| `output/dependency-graph.md` | Mermaid in markdown |
| `output/dependencies.json` | All inferred dependencies with metadata |
| `output/tools.json` | Normalized tool metadata |

## Execution Planner (Bonus)

The planner uses Grok (xAI) to map natural-language goals to tool sequences, then topologically sorts them based on the dependency graph.

**Example:**
```
Goal: "Reply to the latest email from John"

Steps:
  1. [GOOGLESUPER] GOOGLE_CONTACTS_SEARCH
     → Provides CONTACT needed to find John's email
  2. [GOOGLESUPER] GMAIL_LIST_THREADS
     → Provides THREAD needed to find the email thread
  3. [GOOGLESUPER] GMAIL_REPLY_TO_THREAD
     → Executes the reply using thread_id
```

## Assumptions

- Tool output schemas in Composio accurately reflect what data the tool returns
- Semantic entity matching via field name patterns covers the majority of real dependencies
- Cross-toolkit dependencies (e.g. GitHub issue → Gmail notification) are included when entity types match
- Confidence threshold of 0.3 filters out very weak/speculative dependencies

## Future Improvements

- **LLM-augmented entity extraction**: Use an LLM to classify ambiguous field names
- **Runtime validation**: Execute tools and verify actual output shapes
- **Conditional dependencies**: Model dependencies that only apply under certain conditions
- **Cycle detection**: Identify and flag circular dependencies
- **Cost-aware planning**: Factor in API rate limits and latency when ordering steps
- **Multi-step entity resolution**: Handle chains longer than 2 hops automatically
