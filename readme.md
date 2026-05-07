# Composio Tool Dependency Graph

> Automatically infer and visualize dependency relationships between AI agent tools from Composio's **Google Super** and **GitHub** toolkits.

---

## What Is This?

When an AI agent executes a tool, it often needs data that can only come from another tool first. This system maps those **producer → consumer** relationships automatically — no hardcoding, no manual mapping.

**Example:**
```
GOOGLESUPER_LIST_THREADS ──(thread_id)──► GOOGLESUPER_REPLY_TO_THREAD
GOOGLESUPER_GET_CONTACTS ──(email)──────► GOOGLESUPER_CREATE_EMAIL_DRAFT
GITHUB_GET_AN_ISSUE ──────(issue_number)► GITHUB_ADD_ASSIGNEES_TO_AN_ISSUE
```

The system fetches live tool schemas from Composio, extracts semantic entities from parameter names, infers dependencies, builds a directed graph, and renders an interactive visualization.

---

## Stats

| Metric | Value |
|---|---|
| Google Super tools | 440 |
| GitHub tools | 867 |
| Total tools analyzed | **1,307** |
| Dependencies inferred | **72,619** |
| Entity types covered | **21** |
| Connected tools | **976** |

---

## Architecture

```
src/
├── index.ts              # Orchestration pipeline
├── types.ts              # Core TypeScript type definitions
├── fetchTools.ts         # Composio SDK integration + schema normalization
├── entityExtractor.ts    # Semantic entity classification engine
├── dependencyMatcher.ts  # Producer → consumer inference
├── graphBuilder.ts       # Directed graph construction
├── visualizer.ts         # Mermaid + interactive HTML generation
└── planner.ts            # LLM-powered execution planner (bonus)
```

---

## How It Works

### 1. Fetch Tool Schemas
Pulls raw tool metadata from Composio for both toolkits — input parameters, required fields, output response types, and descriptions.

### 2. Semantic Entity Extraction
Each tool's input parameters and output response type are classified into semantic entity types using regex pattern matching:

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
| `space_name`, `space_id` | `CHAT_SPACE` |
| `workflow_id` | `WORKFLOW` |
| `org_name`, `organization_id` | `ORGANIZATION` |

Since Composio doesn't return `$defs` inline, produced entities are inferred from:
- The output `$ref` type name (e.g. `GmailThreadListResponse` → `THREAD`)
- The tool slug + description (e.g. `LIST_THREADS` → produces `THREAD`)

### 3. Dependency Inference
For every tool **B** that requires entity **E**, find all tools **A** that produce **E** → create edge **A → B**.

Filters applied to keep the graph meaningful:
- Source must be a provider-style tool (`list`, `get`, `search`, `fetch`, `find`)
- High-cardinality entities (REPOSITORY, USER, ORG) require the source to specifically be about that entity
- Cross-toolkit edges only allowed for portable entities (`EMAIL`, `CONTACT`, `USER`, `ORGANIZATION`)
- Minimum combined confidence threshold of 0.55

### 4. Dependency Types

| Type | Meaning |
|---|---|
| `lookup` | Source is a list/search/get operation |
| `direct` | Entity flows directly between tools |
| `enrichment` | Source adds context (e.g. contacts → email for send) |
| `optional` | Parameter is not strictly required |

### 5. Confidence Scoring
Each dependency gets a score (0–1) based on pattern specificity and whether the parameter is required vs optional. Scores are stored in `output/dependencies.json`.

---

## Output Files

| File | Description |
|---|---|
| `output/dependency-graph.html` | Interactive graph — open in browser |
| `output/dependency-graph.mmd` | Raw Mermaid diagram |
| `output/dependency-graph.md` | Mermaid wrapped in markdown |
| `output/dependencies.json` | All inferred dependencies with metadata |
| `output/tools.json` | Normalized tool metadata |

---

## Setup

**Prerequisites:** [Bun](https://bun.sh) runtime

```bash
# 1. Clone and install
git clone <repo-url>
cd dep-graph
bun install

# 2. Configure environment
cp .env.example .env
# Fill in your keys in .env
```

**Get your keys:**
- `COMPOSIO_API_KEY` → [platform.composio.dev](https://platform.composio.dev)
- `GROK_API_KEY` → [console.groq.com](https://console.groq.com) (free) or [console.x.ai](https://console.x.ai)

---

## Running

```bash
bun run src/index.ts
```

**Expected output:**
```
Fetching tools from Composio...
  ✓ 440 tools fetched from googlesuper
  ✓ 867 tools fetched from github
Total tools loaded: 1307

Extracting semantic entities...
  1104 tools have recognized entities

Inferring dependencies...
Inferred 72619 dependencies across 1307 tools

Building dependency graph...
Graph built: 1307 nodes, 72619 edges

Outputs saved:
  output/dependency-graph.html
  output/dependency-graph.mmd
  output/dependency-graph.md
  output/dependencies.json
  output/tools.json
```

Then open `output/dependency-graph.html` in your browser.

---

## Execution Planner (Bonus)

The planner uses an LLM to map natural-language goals to ordered tool sequences, then topologically sorts them using the dependency graph.

**Example input:**
```
"Send an email to a contact found by name"
```

**Example output:**
```
Steps:
  1. [GOOGLESUPER] GOOGLESUPER_GET_CONTACTS
     → Provides CONTACT needed to resolve the name to an email
     → Feeds into: GOOGLESUPER_CREATE_EMAIL_DRAFT (via CONTACT)

  2. [GOOGLESUPER] GOOGLESUPER_CREATE_EMAIL_DRAFT
     → Provides EMAIL needed to compose the message
```

The planner auto-detects your LLM provider from the key format:
- `gsk_...` → Groq (llama-3.3-70b)
- `xai-...` → xAI Grok
- `OPENROUTER_API_KEY` → OpenRouter

---

## Dependency Graph Sample

```mermaid
graph TD
  subgraph GOOGLESUPER
    LIST_THREADS["List Threads"]
    FETCH_EMAILS["Fetch Emails"]
    REPLY_TO_THREAD["Reply to Thread"]
    GET_CONTACTS["Get Contacts"]
    CREATE_EMAIL_DRAFT["Create Email Draft"]
  end

  subgraph GITHUB
    GET_AN_ISSUE["Get Issue"]
    LIST_REPOS["List Repos"]
    ADD_ASSIGNEES["Add Assignees"]
    CREATE_ISSUE["Create Issue"]
  end

  LIST_THREADS -->|"via thread_id"| REPLY_TO_THREAD
  FETCH_EMAILS -->|"via thread_id"| REPLY_TO_THREAD
  GET_CONTACTS -->|"via email"| CREATE_EMAIL_DRAFT
  GET_AN_ISSUE -->|"via issue_number"| ADD_ASSIGNEES
  LIST_REPOS -->|"via repo_name"| CREATE_ISSUE
```

---

## Assumptions

- Tool output schemas in Composio accurately reflect what data the tool returns
- Semantic entity matching via field name patterns covers the majority of real dependencies
- Cross-toolkit dependencies are included only for portable entity types
- Confidence threshold of 0.55 filters out weak/speculative dependencies

---

## Future Improvements

- **LLM-augmented entity extraction** — use an LLM to classify ambiguous field names
- **Runtime validation** — execute tools and verify actual output shapes match inferred entities
- **Conditional dependencies** — model dependencies that only apply under certain conditions
- **Cycle detection** — identify and flag circular dependency chains
- **Cost-aware planning** — factor in API rate limits and latency when ordering steps
- **Richer $defs resolution** — fetch full JSON Schema definitions to improve output field coverage

---

## Tech Stack

- **Runtime:** [Bun](https://bun.sh)
- **Language:** TypeScript (strict mode)
- **Composio SDK:** `@composio/core`
- **LLM Client:** `openai` (OpenAI-compatible, works with Groq / xAI / OpenRouter)
- **Visualization:** [vis-network](https://visjs.github.io/vis-network/) (CDN, no build step)
- **Linter:** [Biome](https://biomejs.dev)
