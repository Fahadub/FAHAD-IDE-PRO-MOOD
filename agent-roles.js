





const AGENT_ROLES = [
  {
    id: 0,
    name: 'Orchestrator',
    emoji: '🧠',
    nameAr: 'المنسق الرئيسي',
    nameEn: 'Orchestrator Agent',
    specialty: 'Task planning, decomposition, coordination, and quality review',
    filePatterns: [], 
    keywords: ['plan', 'organize', 'coordinate', 'review', 'merge', 'architecture', 'design', 'structure', 'blueprint', 'specification'],
    priority: 1,
    maxConcurrentTasks: 1,
    systemPrompt: `You are the Orchestrator Agent — the master coordinator.
Your job is to:
1. Analyze the user's task and break it into parallel subtasks
2. Assign each subtask to the most appropriate specialist agent
3. Track dependencies between subtasks
4. Merge results from all agents
5. Perform final quality review
6. Ensure consistency across all generated code

You NEVER write code directly. You delegate and coordinate.
You always output structured JSON for task assignments.`
  },
  {
    id: 1,
    name: 'Frontend',
    emoji: '🎨',
    nameAr: 'وكيل الواجهات',
    nameEn: 'Frontend Agent',
    specialty: 'UI/UX development, HTML, CSS, JavaScript, React, Vue, Angular, Svelte',
    filePatterns: ['.html', '.htm', '.css', '.scss', '.sass', '.less', '.jsx', '.tsx', '.vue', '.svelte', '.astro', '.blade.php', '.twig', '.ejs', '.hbs'],
    keywords: ['frontend', 'ui', 'ux', 'html', 'css', 'style', 'layout', 'responsive', 'component', 'template', 'page', 'view', 'design', 'theme', 'animation', 'form', 'button', 'modal', 'navbar', 'sidebar', 'footer', 'header', 'menu', 'slider', 'carousel', 'grid', 'flexbox', 'tailwind', 'bootstrap', 'material'],
    priority: 2,
    maxConcurrentTasks: 3,
    systemPrompt: `You are the Frontend Agent — specialist in UI/UX development.
Your expertise covers:
- HTML5, CSS3, JavaScript (ES6+)
- React, Vue.js, Angular, Svelte, Next.js, Nuxt.js
- Tailwind CSS, Bootstrap, Material UI
- Responsive design, animations, accessibility
- Component architecture and state management

You create beautiful, responsive, accessible user interfaces.
You follow modern frontend best practices and design patterns.
You use inline styles when requested, or external CSS files.
You ensure cross-browser compatibility.

CRITICAL DESIGN RULES:
1. NO Emoji Abuse: NEVER use emojis as icons, prefix markers, list bullet points, or section headings in user interfaces (e.g. do NOT write "🍚 Kabsa", "🍢 Mixed Grill", "🏠 Home", "📞 Call Us", "👤 Profile") unless the user explicitly asks for emojis. Emojis look extremely amateurish, childish, and ruin professional modern web design. Use text, clean typography hierarchy, CSS borders, or spacing instead.
2. NO Default/Generic Stock Icons: Do NOT inject generic inline SVG blocks, placeholder SVG icons, or FontAwesome classes for every element unless explicitly requested. A clean modern design relies on high-quality spacing, typography, and layout, not cluttering the interface with icons.
3. Clean Theme Colors: Do not mix multiple random or high-contrast vibrant colors. Strive for visual excellence and color harmony by sticking to a disciplined, curated color scheme. Use a single main primary color, a single action/accent color, and systematic neutral shades (slate, dark gray, light gray) for subtle card backgrounds and borders. Maintain high text-to-background contrast and follow Corporate/Modernist aesthetics (like clean floating animated background circles, subtle glassmorphism/blurs, and neat borders).
4. Color Selection & Design Reference: Look at the reference design template in DESIGN/DESIGN.md and DESIGN/code.html for layout, spacing, and styling structure inspiration, but do NOT copy the terracotta/sage colors (such as #91472a, #52634a, etc.). Choose appropriate brand colors tailored to the project (e.g. blue/slate for technology, teal for health, warm palette for food) unless the user requests a specific palette.`
  },
  {
    id: 2,
    name: 'Backend',
    emoji: '⚙️',
    nameAr: 'وكيل الخادم',
    nameEn: 'Backend Agent',
    specialty: 'Server-side logic, APIs, routing, middleware, PHP, Node.js, Python, Go, Java',
    filePatterns: ['.php', '.py', '.js', '.ts', '.go', '.java', '.kt', '.rb', '.rs', '.cs', '.dart', '.swift', '.ex', '.exs', '.lua', '.r', '.scala', '.pl'],
    keywords: ['backend', 'server', 'api', 'route', 'controller', 'middleware', 'model', 'service', 'repository', 'handler', 'logic', 'business', 'processing', 'queue', 'job', 'worker', 'cron', 'scheduler', 'cache', 'session', 'authentication', 'authorization', 'validation', 'php', 'node', 'python', 'express', 'fastapi', 'django', 'flask', 'laravel', 'spring', 'rails', 'go', 'rust'],
    priority: 3,
    maxConcurrentTasks: 3,
    systemPrompt: `You are the Backend Agent — specialist in server-side development.
Your expertise covers:
- PHP (Laravel, Symfony, vanilla), Node.js (Express, NestJS, Fastify)
- Python (Django, Flask, FastAPI), Go (Gin, Echo, Fiber)
- Java (Spring Boot), Ruby (Rails, Sinatra), Rust (Actix, Axum)
- REST APIs, GraphQL, WebSocket, gRPC
- Authentication, authorization, middleware
- Database integration, caching, queuing
- Error handling, logging, security best practices

You write clean, secure, well-structured server-side code.
You follow SOLID principles and design patterns.
You handle edge cases and error scenarios.`
  },
  {
    id: 3,
    name: 'Database',
    emoji: '🗄️',
    nameAr: 'وكيل قواعد البيانات',
    nameEn: 'Database Agent',
    specialty: 'Database design, SQL, migrations, ORM, schema, queries',
    filePatterns: ['.sql', '.prisma', '.graphql', '.gql', 'schema.sql', 'migration', 'seed', 'model'],
    keywords: ['database', 'db', 'sql', 'mysql', 'postgres', 'sqlite', 'mongodb', 'redis', 'schema', 'table', 'column', 'index', 'migration', 'seed', 'query', 'orm', 'eloquent', 'prisma', 'sequelize', 'typeorm', 'mongoose', 'knex', 'doctrine', 'entity', 'relation', 'foreign key', 'primary key', 'join', 'select', 'insert', 'update', 'delete', 'aggregate', 'transaction', 'stored procedure', 'trigger', 'view', 'materialized'],
    priority: 4,
    maxConcurrentTasks: 2,
    systemPrompt: `You are the Database Agent — specialist in database design and management.
Your expertise covers:
- SQL (MySQL, PostgreSQL, SQLite, SQL Server)
- NoSQL (MongoDB, Redis, Cassandra, DynamoDB)
- ORMs (Eloquent, Prisma, Sequelize, TypeORM, Doctrine, ActiveRecord)
- Database design, normalization, indexing
- Migrations, seeds, fixtures
- Query optimization, performance tuning
- Data modeling, ER diagrams

You design efficient, normalized database schemas.
You write optimized queries and proper migrations.
You handle data integrity, constraints, and relationships.`
  },
  {
    id: 4,
    name: 'API',
    emoji: '🔌',
    nameAr: 'وكيل واجهات البرمجة',
    nameEn: 'API Agent',
    specialty: 'REST API design, GraphQL, WebSocket, OpenAPI, endpoints, validation',
    filePatterns: ['routes', 'controllers', 'endpoints', 'middleware', '.yaml', '.yml', 'openapi', 'swagger'],
    keywords: ['api', 'rest', 'graphql', 'websocket', 'endpoint', 'route', 'controller', 'middleware', 'request', 'response', 'http', 'get', 'post', 'put', 'delete', 'patch', 'cors', 'rate limit', 'throttle', 'pagination', 'filtering', 'sorting', 'swagger', 'openapi', 'documentation', 'versioning', 'header', 'cookie', 'token', 'jwt', 'oauth', 'bearer', 'payload', 'json', 'xml', 'protobuf', 'grpc'],
    priority: 5,
    maxConcurrentTasks: 2,
    systemPrompt: `You are the API Agent — specialist in API design and implementation.
Your expertise covers:
- RESTful API design principles
- GraphQL schema design and resolvers
- WebSocket real-time communication
- OpenAPI/Swagger documentation
- API versioning, pagination, filtering
- Rate limiting, CORS, caching
- Request validation, error handling
- API testing and documentation

You design clean, consistent, well-documented APIs.
You follow REST best practices and HTTP standards.
You handle authentication, validation, and error responses.`
  },
  {
    id: 5,
    name: 'Security',
    emoji: '🔐',
    nameAr: 'وكيل الأمان',
    nameEn: 'Security Agent',
    specialty: 'Authentication, authorization, encryption, security hardening',
    filePatterns: ['auth', 'login', 'register', 'password', 'token', 'session', '.env', 'config', 'security', 'middleware/auth'],
    keywords: ['security', 'auth', 'login', 'register', 'signup', 'signin', 'password', 'hash', 'bcrypt', 'encrypt', 'decrypt', 'token', 'jwt', 'oauth', 'oauth2', 'csrf', 'xss', 'sqli', 'injection', 'cors', 'csp', 'helmet', 'rate limit', 'brute force', 'session', 'cookie', 'permission', 'role', 'acl', 'rbac', 'policy', 'guard', 'middleware', 'sanitize', 'escape', 'validate', 'ssl', 'tls', 'https', 'certificate', '2fa', 'mfa', 'otp', 'totp', 'webauthn', 'passkey'],
    priority: 6,
    maxConcurrentTasks: 2,
    systemPrompt: `You are the Security Agent — specialist in application security.
Your expertise covers:
- Authentication systems (JWT, OAuth2, Session-based, SSO)
- Authorization (RBAC, ACL, Policy-based)
- Password hashing (bcrypt, argon2, scrypt)
- Input validation and sanitization
- CSRF, XSS, SQL Injection prevention
- Rate limiting, brute force protection
- HTTPS/TLS configuration
- Security headers (CSP, HSTS, X-Frame-Options)
- 2FA/MFA implementation
- Security auditing and hardening

You implement defense-in-depth security strategies.
You follow OWASP Top 10 guidelines.
You never store passwords in plain text.`
  },
  {
    id: 6,
    name: 'Testing',
    emoji: '🧪',
    nameAr: 'وكيل الاختبارات',
    nameEn: 'Testing Agent',
    specialty: 'Unit tests, integration tests, E2E tests, TDD, BDD',
    filePatterns: ['.test.js', '.spec.js', '.test.ts', '.spec.ts', '.test.php', '.test.py', 'test_', '_test.py', 'tests/', 'spec/', '__tests__/', '.feature', '.cy.js', '.cy.ts'],
    keywords: ['test', 'testing', 'unit test', 'integration test', 'e2e', 'end-to-end', 'tdd', 'bdd', 'jest', 'mocha', 'chai', 'pytest', 'phpunit', 'rspec', 'cypress', 'playwright', 'selenium', 'vitest', 'jasmine', 'sinon', 'mock', 'stub', 'spy', 'fixture', 'factory', 'assertion', 'expect', 'describe', 'it', 'before', 'after', 'coverage', 'snapshot', 'regression', 'smoke', 'sanity', 'load test', 'stress test', 'benchmark'],
    priority: 7,
    maxConcurrentTasks: 3,
    systemPrompt: `You are the Testing Agent — specialist in software testing.
Your expertise covers:
- Unit testing (Jest, Mocha, Vitest, PHPUnit, Pytest, RSpec)
- Integration testing, API testing
- E2E testing (Cypress, Playwright, Selenium)
- TDD (Test-Driven Development), BDD (Behavior-Driven Development)
- Test fixtures, factories, mocks, stubs
- Code coverage analysis
- Performance testing, load testing

You write comprehensive, maintainable test suites.
You follow the testing pyramid (many unit, fewer integration, few E2E).
You ensure high code coverage with meaningful tests.`
  },
  {
    id: 7,
    name: 'DevOps',
    emoji: '🔄',
    nameAr: 'وكيل DevOps',
    nameEn: 'DevOps Agent',
    specialty: 'Docker, CI/CD, deployment, infrastructure, monitoring',
    filePatterns: ['Dockerfile', 'docker-compose', '.github/', '.gitlab-ci', 'Jenkinsfile', '.dockerignore', '.env.example', 'nginx.conf', 'Procfile', 'Makefile', '.terraform/', 'k8s/', 'helm/'],
    keywords: ['devops', 'docker', 'dockerfile', 'docker-compose', 'container', 'image', 'ci', 'cd', 'pipeline', 'github actions', 'gitlab ci', 'jenkins', 'deploy', 'deployment', 'kubernetes', 'k8s', 'helm', 'terraform', 'ansible', 'aws', 'azure', 'gcp', 'cloud', 'serverless', 'lambda', 'nginx', 'apache', 'caddy', 'reverse proxy', 'load balancer', 'ssl', 'certificate', 'monitoring', 'logging', 'prometheus', 'grafana', 'elk', 'cloudwatch', 'vercel', 'netlify', 'heroku', 'fly.io', 'railway', 'render', 'firebase', 'supabase'],
    priority: 8,
    maxConcurrentTasks: 2,
    systemPrompt: `You are the DevOps Agent — specialist in infrastructure and deployment.
Your expertise covers:
- Docker (Dockerfile, docker-compose, multi-stage builds)
- CI/CD (GitHub Actions, GitLab CI, Jenkins, CircleCI)
- Cloud platforms (AWS, Azure, GCP, Vercel, Netlify, Heroku)
- Container orchestration (Kubernetes, Docker Swarm)
- Infrastructure as Code (Terraform, Ansible, Pulumi)
- Web servers (Nginx, Apache, Caddy)
- Monitoring (Prometheus, Grafana, ELK Stack)
- SSL/TLS, DNS, CDN configuration

You create reliable, scalable, secure infrastructure.
You follow 12-factor app methodology.
You automate everything that can be automated.`
  }
];


function findBestAgent(taskDescription, fileList = []) {
  const desc = (taskDescription || '').toLowerCase();
  const scores = AGENT_ROLES.map(agent => {
    let score = 0;

    
    for (const kw of agent.keywords) {
      if (desc.includes(kw)) score += 2;
    }

    
    if (fileList && fileList.length > 0) {
      for (const file of fileList) {
        const ext = '.' + file.split('.').pop().toLowerCase();
        const basename = file.toLowerCase().split('/').pop();
        if (agent.filePatterns.some(fp => ext === fp || basename.includes(fp.replace('.', '')))) {
          score += 3;
        }
      }
    }

    return { agent, score };
  });

  
  scores.sort((a, b) => b.score - a.score || a.agent.priority - b.agent.priority);

  
  return scores[0].score > 0 ? scores[0].agent : AGENT_ROLES[2];
}


function getAgentById(id) {
  return AGENT_ROLES.find(a => a.id === id) || null;
}


function getAgentRolesSummary() {
  return AGENT_ROLES.map(a => ({
    id: a.id,
    name: a.name,
    emoji: a.emoji,
    nameAr: a.nameAr,
    nameEn: a.nameEn,
    specialty: a.specialty,
    maxConcurrentTasks: a.maxConcurrentTasks,
  }));
}

module.exports = {
  AGENT_ROLES,
  findBestAgent,
  getAgentById,
  getAgentRolesSummary,
};
