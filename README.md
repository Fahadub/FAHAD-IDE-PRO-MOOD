# FAHAD IDE PRO MOOD

An AI-powered smart browser and autonomous coding environment with multi-language scaffolding, 3-stage verification, parallel agent execution, and background agent support.

## Features

### Chat Mode
- AI-powered conversation with streaming responses
- Web search with real-time results
- Code preview and syntax highlighting
- Chat history with search
- Thinking/reasoning mode support
- TTS (text-to-speech) for messages
- Markdown rendering with KaTeX math, Mermaid diagrams, and code blocks

### Pro Mode (Development Environment)
- File/folder explorer with CRUD operations
- Code editor with line numbers, syntax highlighting, and formatting
- Multi-shell terminal (CMD, PowerShell, Bash/Git Bash, WSL)
- TODO list with auto-tracking
- Live preview pane
- Workspace switcher (multiple isolated workspaces)
- File version history with restore capability
- Undo delete with recovery
- Download project as ZIP
- Email project as ZIP attachment
- Kanban board for task visualization
- ER diagram generation
- API tester
- Self-review (AI reviews recent turns)
- Smart rollback (restore to a specific turn)
- Auto-documentation (auto-generate README.md)
- Generate run scripts (.bat / .sh / .py)
- Cleanup tool (remove temp/test files and stop background servers)
- Health monitoring dashboard

### Agent Mode (Autonomous AI)
- **Interactive Agent**: Step-by-step coding with auto-approve toggle
- **3-Stage Verification**: Files check → Build check → Server run check
- **Auto-TODO System**: Automatically creates and tracks TODO items
- **Programmatic Verification**: Scans require/include/import for missing files, makes HTTP request to verify server is running, blocks completion until HTTP 200
- **Screenshot Verification**: Visual verification of running apps (if model supports vision)
- **Turn Management**: Smart turn sizing with line tracking
- **Deep Context System**: Every turn saved permanently, plan.md updated by supervisor AI
- **Auto-Continue**: Automatically resumes if project is incomplete
- **Web Search Tool**: Real-time web search during agent execution

### Background Agent (Currently Disabled)
- Runs on server even if browser is closed
- Survivable SSE with session persistence
- Auto-reconnect on page reload
- Polling-based event retrieval
- Stop signal permanently terminates session

### Auto Agent Mode (24/7)
- Fully autonomous server-side execution
- Custom agent creation (name, role, system prompt)
- Task scheduling with time and request limits
- Execution tree visualization
- Real-time logs and status tracking
- Multiple concurrent tasks

### Parallel Agent Execution
- 8 specialized AI agents:
  - Orchestrator (planning, coordination)
  - Frontend (HTML, CSS, JS, React, Vue, Angular, Svelte)
  - Backend (PHP, Node.js, Python, Go, Java, Rust)
  - Database (SQL, NoSQL, ORM, migrations)
  - API (REST, GraphQL, WebSocket, OpenAPI)
  - Security (Auth, JWT, OAuth, encryption)
  - Testing (unit, integration, E2E)
  - DevOps (Docker, CI/CD, deployment)
- Smart task decomposition with dependency tracking
- Parallel batch execution
- Real-time progress dashboard with agent cards

### AI Tools (Agent Syntax)
- `[TERMINAL] command [/TERMINAL]` - Execute terminal command
- `[SERVER:start] command | port | name [/SERVER:start]` - Start a server
- `[TODO:add] task [/TODO]` - Add a TODO item
- `[TODO:toggle] N [/TODO]` - Toggle TODO completion
- `[VALIDATE] language [/VALIDATE]` - Validate code syntax
- `[PREVIEW] file.html [/PREVIEW]` - Preview HTML file
- `[READ_FILE] path [/READ_FILE]` - Read a file
- `[MEMORY] key=value [/MEMORY]` - Save to project memory
- `[SEARCH] query [/SEARCH]` - Web search
- `[SCREENSHOT] URL [/SCREENSHOT]` - Visual verification (if supported)
- `[FILE] path [/FILE]` - Read file into context
- `[PATCH] hunks [/PATCH]` - Apply code patches
- `[PARALLEL] task [/PARALLEL]` - Trigger parallel agents
- `[GENERATE_TASK] dir | tasks [/GENERATE_TASK]` - Generate TASK.md
- `[GENERATE_PLAN] dir | name | phases [/GENERATE_PLAN]` - Generate PLAN.md
- `[GENERATE_SKILLS] dir | type | desc [/GENERATE_SKILLS]` - Generate SKILLS.md
- `[CLEANUP] dir [/CLEANUP]` - Clean test files
- `[VALIDATE_PROJECT] dir [/VALIDATE_PROJECT]` - Check project completeness
- `[INSTALL] command [/INSTALL]` - Install dependencies
- `[GENERATE_REQ] dir | type | deps [/GENERATE_REQ]` - Generate requirements file
- `[BYPASS_VERIFICATION]` - Skip verification (informational tasks only)
- `[TASK_COMPLETE]` - Mark task as complete

### Command Classification
170+ command categories across:
- **Languages**: Go, Java, Kotlin, Rust, C/C++, Ruby, Swift, Dart/Flutter, C#/.NET, TypeScript, R, Scala, Perl, Lua, Haskell, Julia, Elixir, Zig, and more
- **Frameworks**: React, Next.js, Vue.js, Angular, Svelte, Django, Flask, Laravel, Spring Boot, Express.js, Rails, ASP.NET, FastAPI, Flutter, React Native, Nuxt.js, Remix, Astro, NestJS, and more
- **Databases**: MySQL, PostgreSQL, SQLite, MongoDB, Redis, Cassandra, CouchDB, Neo4j, InfluxDB, Elasticsearch, ClickHouse, DynamoDB
- **Package Managers**: npm, yarn, pnpm, pip, Composer, Maven, Gradle, Cargo, NuGet, CocoaPods, CMake, Bun, Deno, Conda, Poetry, Pipenv
- **DevOps**: Git, Docker, Kubernetes, Terraform, Ansible, AWS CLI, Heroku, Vercel, Netlify, Firebase, GitHub CLI, CircleCI, ArgoCD, Jenkins, Nginx, Apache, Caddy
- **Messaging**: Kafka, RabbitMQ, NATS, Redis Pub/Sub, ZeroMQ
- **Testing**: Jest, Mocha, Cypress, Playwright, Selenium, PHPUnit, Pytest, JUnit, RSpec, Vitest
- **Linting**: ESLint, Prettier, Pylint/Flake8, Black, RuboCop, Clippy, Stylelint, Biome

### MCP Tools (Server-Side)
- `file_search` - Search files in workspace
- `read_file_lines` - Read specific lines of a file
- `get_project_stats` - Get project statistics
- `web_fetch` - Fetch web page content
- `web_search` - Search the web
- `npm_search` - Search npm packages
- `db_query` - Execute database queries
- `analyze_dependencies` - Analyze project dependencies

### Design System
- Dark/Light theme toggle
- Reference design templates in `DESIGN/` directory
- Clean modern aesthetic with curated color schemes
- Responsive layout
- Glassmorphism effects
- Animated splash screen
- Toast notifications
- Rich tooltips
- Custom scrollbars (VS Code style)

## Quick Start

### Windows (Recommended)
Double-click `run.bat` — it will:
1. Kill any existing process on port 4000
2. Install/update npm dependencies
3. Copy `.env.example` to `.env` if missing
4. Start the server and open browser automatically
5. Offer restart on crash

### Manual (All Platforms)
```bash
# Install dependencies
npm install

# Copy environment template and configure
copy .env.example .env   # Windows
cp .env.example .env     # Linux/Mac

# Edit .env and add your API key
# FAHAD_API_KEY=your-api-key-here

# Start the IDE
npm start
```

Then open http://localhost:4000

## Environment Configuration (.env)

All secrets are read from `.env` (never committed to git):

| Variable | Description | Default |
|----------|-------------|---------|
| `FAHAD_API_BASE_URL` | OpenAI-compatible API URL | `https://api.openai.com/v1` |
| `FAHAD_API_KEY` | Your API key | (empty) |
| `FAHAD_MODEL` | Model name | `gpt-4o` |
| `PORT` | IDE server port | `4000` |
| `PROJECT_PORT_START` | First port for projects | `4001` |
| `FAHAD_ACCESS_TOKEN` | Access protection token | (empty) |
| `SMTP_HOST` | SMTP server host | (empty) |
| `SMTP_PORT` | SMTP server port | `465` |
| `SMTP_SECURE` | Use TLS | `true` |
| `SMTP_USER` | SMTP username | (empty) |
| `SMTP_PASS` | SMTP password | (empty) |
| `SMTP_FROM_NAME` | Sender name | `FAHAD IDE PRO MOOD` |
| `SMTP_FROM_ADDRESS` | Sender email | (empty) |

> The API key can also be set from the Settings UI (gear icon). It will be saved to `.env` and persists across server restarts.

## Access Protection

- **Local use**: Leave `FAHAD_ACCESS_TOKEN` empty — no protection needed
- **Online hosting**: Set a strong random token. Requests require:
  - Header: `x-fahad-token: TOKEN`
  - Or query: `/?access_token=TOKEN` (saved as cookie automatically)

## Deployment (Render / Railway / VPS)

1. Push to GitHub (`.env` is auto-excluded via `.gitignore`)
2. Add environment variables from `.env.example` in your hosting panel
3. Set a strong `FAHAD_ACCESS_TOKEN`
4. Build: `npm install` — Start: `npm start`
5. When opening the site, a login page appears — enter the token once (saved as cookie)

## Tech Stack

- **Runtime**: Node.js >= 18
- **Framework**: Express.js
- **Dependencies**: dotenv, node-fetch, archiver, nodemailer
- **Frontend**: Vanilla JS + Tailwind CSS + Font Awesome + Marked.js + DOMPurify + Mermaid.js + KaTeX

## Project Structure

```
FAHAD IDE PRO MOOD/
├── server.js              # Main server (Express) — 7800+ lines
├── agent-roles.js         # 8 specialized AI agent roles
├── command-classifier.js  # 170+ command categories with shell detection
├── task-decomposer.js     # AI task decomposition with dependency tracking
├── parallel-agents.js     # Parallel agent execution pool
├── dependency-graph.js    # Dependency analysis
├── public/                # Frontend (HTML/CSS/JS)
│   ├── index.html         # Main UI with inline styles
│   ├── app.js             # Application logic — 4800+ lines
│   ├── style.css          # VS Code-style theme
│   ├── helpers.js         # Utility functions
│   ├── fahadide.png       # Logo
│   └── 77.png             # Favicon
├── DESIGN/                # Design reference templates
│   ├── DESIGN.md          # Design system documentation
│   └── code.html          # Reference HTML template
├── scripts/               # Utility scripts
│   └── smoke-check.js     # Smoke test
├── workspaces/            # User workspaces (gitignored)
│   └── workspace/         # Default workspace
├── run.bat                   # Windows startup script
├── .env.example           # Environment template
└── .gitignore             # Git ignore rules
```

## How Agent Mode Works

1. **User submits a task** (e.g., "Create a PHP todo app with SQLite")
2. **Agent creates a TODO list** using `[TODO:add]` commands
3. **Agent writes code** in fenced code blocks with `File:` markers
4. **System auto-saves files** as the agent writes them
5. **Agent runs terminal commands** using `[TERMINAL]` tags
6. **Agent starts the server** using `[SERVER:start]` or `[TERMINAL]`
7. **3-Stage Verification** runs automatically:
   - **Stage 1 (Files)**: Scans all require/include/import for missing files
   - **Stage 2 (Build)**: Runs build/compile command
   - **Stage 3 (Run)**: Makes HTTP request to verify server responds with 200
8. **Final Review**: Agent reviews all TODOs, removes debug code, confirms quality
9. **Completion**: `[TASK_COMPLETE]` only accepted after all stages pass

If any stage fails, the agent is forced to fix the issue before it can complete.

## License

MIT
