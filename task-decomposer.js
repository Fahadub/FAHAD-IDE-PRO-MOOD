




const { findBestAgent } = require('./agent-roles');


async function decomposeTask(userTask, aiCall = null) {
  
  if (aiCall) {
    try {
      return await aiDecompose(userTask, aiCall);
    } catch (e) {
      console.warn('[TaskDecomposer] AI decomposition failed, using heuristic:', e.message);
    }
  }

  
  return heuristicDecompose(userTask);
}


async function aiDecompose(userTask, aiCall) {
  const prompt = `You are a master software project planner. Break this task into subtasks that can be executed in PARALLEL by 8 specialized agents.

TASK: ${userTask}

AGENT SPECIALIZATIONS:
0. Orchestrator — planning, coordination, review
1. Frontend — HTML, CSS, JS, React, Vue, Angular, UI/UX
2. Backend — PHP, Node.js, Python, Go, Java, server logic
3. Database — SQL, migrations, schema, ORM
4. API — REST, GraphQL, endpoints, middleware, validation
5. Security — Auth, JWT, OAuth, encryption, permissions
6. Testing — Unit tests, integration tests, E2E tests
7. DevOps — Docker, CI/CD, deployment, Nginx, infrastructure

RULES:
1. Return a JSON array of subtasks
2. Each subtask must have: id (number), description (string), type (one of: frontend, backend, database, api, security, testing, devops, docs), files (array of filenames), dependencies (array of subtask ids that must complete first), estimated_minutes (number)
3. MAXIMIZE parallelism — tasks with NO dependencies should be in the FIRST batch
4. Database schema MUST come before API endpoints that use it
5. Backend logic MUST come before frontend that calls it
6. Security should run early (auth setup)
7. Testing comes AFTER the code it tests
8. DevOps comes LAST
9. Be specific about files to create/modify
10. Keep subtasks focused — one responsibility per subtask

Return ONLY valid JSON array, no markdown, no explanation.`;

  const response = await aiCall(prompt);
  
  
  let jsonStr = response.trim();
  
  
  const jsonMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (jsonMatch) jsonStr = jsonMatch[1].trim();
  
  
  const arrayMatch = jsonStr.match(/\[[\s\S]*\]/);
  if (arrayMatch) jsonStr = arrayMatch[0];

  const tasks = JSON.parse(jsonStr);

  
  return tasks.map((t, i) => ({
    id: t.id || i + 1,
    description: t.description || '',
    type: t.type || 'backend',
    files: t.files || [],
    dependencies: t.dependencies || [],
    estimated_minutes: t.estimated_minutes || 5,
    assignedAgent: null 
  }));
}


function heuristicDecompose(userTask) {
  const task = userTask.toLowerCase();
  const tasks = [];
  let nextId = 1;

  
  const addTask = (description, type, files, dependencies = []) => {
    tasks.push({
      id: nextId++,
      description,
      type,
      files,
      dependencies,
      estimated_minutes: 5,
      assignedAgent: null
    });
    return tasks[tasks.length - 1].id;
  };

  
  const isWebApp = /site|website|web|متصف|موقع|تطبيق/i.test(userTask);
  const isEcommerce = /store|shop|متجر|ecommerce|تجاري/i.test(userTask);
  const isBlog = /blog|مدونة|article/i.test(userTask);
  const isDashboard = /dashboard|admin|لوحة|إدارة/i.test(userTask);
  const isAPI = /api|rest|graphql|واجهة برمجة/i.test(userTask);
  const isMobile = /mobile|app|تطبيق موبايل/i.test(userTask);

  
  const dbId = addTask(
    'Design database schema and create migrations',
    'database',
    ['schema.sql', 'migrations/', 'db_config.php'],
    []
  );

  const archId = addTask(
    'Create project structure and configuration files',
    'backend',
    ['config.php', 'composer.json', 'package.json', '.env.example'],
    []
  );

  
  const authId = addTask(
    'Implement authentication system (login, register, sessions)',
    'security',
    ['auth.php', 'middleware/auth.php', 'login.php', 'register.php'],
    [dbId]
  );

  
  const backendId = addTask(
    'Create backend business logic and models',
    'backend',
    ['models/', 'controllers/', 'services/'],
    [dbId, authId]
  );

  const apiId = addTask(
    'Create API endpoints and routes',
    'api',
    ['routes/', 'api/', 'middleware/'],
    [dbId, authId, backendId]
  );

  
  const frontendId = addTask(
    'Create frontend pages, styles, and interactive components',
    'frontend',
    ['index.html', 'style.css', 'script.js', 'components/'],
    [apiId, archId]
  );

  
  const devopsId = addTask(
    'Create Docker configuration, deployment scripts, and CI/CD',
    'devops',
    ['Dockerfile', 'docker-compose.yml', '.github/workflows/', 'nginx.conf'],
    [backendId, frontendId]
  );

  
  const testId = addTask(
    'Write unit tests, integration tests, and documentation',
    'testing',
    ['tests/', 'README.md', 'docs/'],
    [backendId, apiId, frontendId]
  );

  return tasks;
}


function generateAgentPrompt(agentRole, task, sharedContext = new Map()) {
  let contextStr = '';
  if (sharedContext.size > 0) {
    contextStr = '\n\nSHARED CONTEXT FROM OTHER AGENTS:\n';
    for (const [key, value] of sharedContext) {
      contextStr += `- ${key}: ${typeof value === 'string' ? value.substring(0, 200) : JSON.stringify(value).substring(0, 200)}\n`;
    }
  }

  return `${agentRole.systemPrompt}

CURRENT TASK: ${task.description}
FILES TO CREATE/MODIFY: ${(task.files || []).join(', ')}
${contextStr}

RULES:
1. Output code in fenced code blocks with filename markers: // File: filename.ext
2. Each file should be complete and self-contained
3. Follow best practices for the language/framework
4. Include proper error handling
5. Add comments for complex logic
6. Use modern syntax and patterns
7. When done, output [AGENT_COMPLETE]
`;
}


function extractAgentFiles(output) {
  const files = [];
  
  
  const markerPattern = /(?:\/\/|#|\/\*|<!--)\s*File:\s*([^\s*][^\n*]*?)(?:\s*\*\/|-->)?\s*\n```(\w+)?\n([\s\S]*?)```/g;
  let match;
  while ((match = markerPattern.exec(output)) !== null) {
    files.push({
      filename: match[1].trim(),
      language: match[2] || 'text',
      content: match[3].trim()
    });
  }

  
  if (files.length === 0) {
    const fencePattern = /```(\w+)?\n([\s\S]*?)```/g;
    while ((match = fencePattern.exec(output)) !== null) {
      const code = match[2].trim();
      const firstLine = code.split('\n')[0];
      const nameMatch = firstLine.match(/(?:\/\/|#|\/\*|<!--)\s*(?:File:)?\s*([^\s][^\n]*?\.\w+)/);
      if (nameMatch) {
        files.push({
          filename: nameMatch[1].trim(),
          language: match[1] || 'text',
          content: code.split('\n').slice(1).join('\n').trim()
        });
      }
    }
  }

  return files;
}

module.exports = {
  decomposeTask,
  aiDecompose,
  heuristicDecompose,
  generateAgentPrompt,
  extractAgentFiles,
};
