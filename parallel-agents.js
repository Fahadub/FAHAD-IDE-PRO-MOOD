




const { AGENT_ROLES, findBestAgent, getAgentById } = require('./agent-roles');
const { DependencyGraph } = require('./dependency-graph');

const MAX_AGENTS = 8;


class AgentInstance {
  constructor(role) {
    this.id = role.id;
    this.role = role;
    this.status = 'idle'; 
    this.currentTask = null;
    this.completedTasks = 0;
    this.failedTasks = 0;
    this.totalTime = 0;
    this.memory = []; 
    this.startTime = null;
    this.logs = [];
  }

  
  assignTask(task) {
    this.status = 'busy';
    this.currentTask = task;
    this.startTime = Date.now();
    this.logs.push({
      time: new Date().toISOString(),
      event: 'task_assigned',
      taskId: task.id,
      description: task.description?.substring(0, 80)
    });
  }

  
  completeTask(result) {
    const elapsed = Date.now() - (this.startTime || Date.now());
    this.totalTime += elapsed;
    this.completedTasks++;
    this.logs.push({
      time: new Date().toISOString(),
      event: 'task_completed',
      taskId: this.currentTask?.id,
      elapsed,
      success: result?.success !== false
    });
    this.currentTask = null;
    this.status = 'idle';
    this.startTime = null;
    return { agentId: this.id, elapsed, ...result };
  }

  
  failTask(error) {
    const elapsed = Date.now() - (this.startTime || Date.now());
    this.totalTime += elapsed;
    this.failedTasks++;
    this.logs.push({
      time: new Date().toISOString(),
      event: 'task_failed',
      taskId: this.currentTask?.id,
      error: error?.message || String(error),
      elapsed
    });
    this.currentTask = null;
    this.status = 'idle';
    this.startTime = null;
    return { agentId: this.id, elapsed, success: false, error: error?.message || String(error) };
  }

  
  getSummary() {
    return {
      id: this.id,
      name: this.role.name,
      emoji: this.role.emoji,
      nameAr: this.role.nameAr,
      status: this.status,
      currentTask: this.currentTask ? {
        id: this.currentTask.id,
        description: this.currentTask.description?.substring(0, 60)
      } : null,
      completedTasks: this.completedTasks,
      failedTasks: this.failedTasks,
      totalTime: this.totalTime,
      elapsed: this.startTime ? Date.now() - this.startTime : 0
    };
  }
}


class AgentPool {
  constructor(options = {}) {
    this.maxAgents = options.maxAgents || MAX_AGENTS;
    this.onProgress = options.onProgress || null; 
    this.agents = [];
    this.results = new Map(); 
    this.taskQueue = [];
    this.startTime = null;
    this.endTime = null;
    this._initialize();
  }

  
  _initialize() {
    for (let i = 0; i < this.maxAgents; i++) {
      const role = AGENT_ROLES[i] || AGENT_ROLES[2]; 
      this.agents.push(new AgentInstance(role));
    }
  }

  
  get busyCount() {
    return this.agents.filter(a => a.status === 'busy').length;
  }

  
  get idleCount() {
    return this.agents.filter(a => a.status === 'idle').length;
  }

  
  findBestAgent(task) {
    
    const bestRole = findBestAgent(task.description, task.files);

    
    let agent = this.agents.find(a => a.id === bestRole.id && a.status === 'idle');
    if (agent) return agent;

    
    agent = this.agents.find(a => a.role.group === bestRole.group && a.status === 'idle');
    if (agent) return agent;

    
    agent = this.agents.find(a => a.status === 'idle');
    return agent || null;
  }

  
  async executeTask(agent, task, executor) {
    agent.assignTask(task);

    this._emitProgress({
      type: 'agent_started',
      agentId: agent.id,
      agentName: agent.role.name,
      agentEmoji: agent.role.emoji,
      taskId: task.id,
      taskDescription: task.description?.substring(0, 100)
    });

    try {
      const result = await executor(agent, task);
      const completionResult = agent.completeTask(result);
      this.results.set(task.id, completionResult);

      this._emitProgress({
        type: 'agent_completed',
        agentId: agent.id,
        agentName: agent.role.name,
        agentEmoji: agent.role.emoji,
        taskId: task.id,
        success: true,
        elapsed: completionResult.elapsed
      });

      return completionResult;
    } catch (error) {
      const failResult = agent.failTask(error);
      this.results.set(task.id, failResult);

      this._emitProgress({
        type: 'agent_failed',
        agentId: agent.id,
        agentName: agent.role.name,
        agentEmoji: agent.role.emoji,
        taskId: task.id,
        error: error.message
      });

      return failResult;
    }
  }

  
  async executeAll(tasks, executor) {
    this.startTime = Date.now();
    this.results.clear();

    const graph = new DependencyGraph(tasks);
    const validation = graph.validate();

    if (!validation.valid) {
      console.warn('[AgentPool] Cycle detected in dependency graph:', validation.cycles);
    }

    const stats = graph.getStats();
    this._emitProgress({
      type: 'execution_started',
      totalTasks: stats.totalTasks,
      totalBatches: stats.totalBatches,
      maxParallelism: stats.maxParallelism,
      criticalPathLength: stats.criticalPathLength
    });

    const completed = new Set();
    const failed = new Set();
    let batchIndex = 0;

    while (completed.size + failed.size < tasks.length) {
      
      const ready = graph.getReadyTasks(completed);

      
      const executable = ready.filter(task => {
        const node = graph.nodes.get(task.id);
        return node && node.dependencies.every(d => completed.has(d));
      });

      if (executable.length === 0) {

        if (this.busyCount > 0) {
          await this._waitForAnyCompletion();
          continue;
        }


        for (const task of tasks) {
          if (completed.has(task.id) || failed.has(task.id)) continue;
          failed.add(task.id);
          graph.markFailed(task.id);
          const blockedResult = {
            agentId: null,
            elapsed: 0,
            success: false,
            error: 'Blocked: one or more dependencies failed or were never satisfied'
          };
          this.results.set(task.id, blockedResult);
          this._emitProgress({
            type: 'agent_failed',
            agentId: null,
            taskId: task.id,
            error: blockedResult.error
          });
        }
        break;
      }

      batchIndex++;
      this._emitProgress({
        type: 'batch_started',
        batch: batchIndex,
        tasks: executable.map(t => ({ id: t.id, description: t.description?.substring(0, 60) }))
      });

      
      const batchPromises = [];
      const assigned = [];

      for (const task of executable) {
        if (batchPromises.length >= this.maxAgents) break;

        const agent = this.findBestAgent(task);
        if (!agent) break; 

        graph.markRunning(task.id);
        assigned.push(task);

        const promise = this.executeTask(agent, task, executor)
          .then(result => {
            if (result.success !== false) {
              completed.add(task.id);
              graph.markCompleted(task.id);
            } else {
              failed.add(task.id);
              graph.markFailed(task.id);
            }
          })
          .catch(error => {
            failed.add(task.id);
            graph.markFailed(task.id);
          });

        batchPromises.push(promise);
      }

      
      if (batchPromises.length > 0) {
        await Promise.race(batchPromises);
      }
    }

    this.endTime = Date.now();
    const totalTime = this.endTime - this.startTime;

    const executionResult = {
      success: failed.size === 0,
      totalTasks: tasks.length,
      completedTasks: completed.size,
      failedTasks: failed.size,
      totalTime,
      batches: batchIndex,
      results: Object.fromEntries(this.results),
      agents: this.agents.map(a => a.getSummary()),
      graph: stats
    };

    this._emitProgress({
      type: 'execution_completed',
      ...executionResult
    });

    return executionResult;
  }

  
  _waitForAnyCompletion() {
    return new Promise(resolve => {
      const check = () => {
        const busy = this.agents.filter(a => a.status === 'busy');
        if (busy.length === 0) {
          resolve();
          return;
        }
        
        for (const agent of busy) {
          if (agent.startTime && Date.now() - agent.startTime > 300000) {
            agent.failTask(new Error('Task timeout (5 minutes)'));
            resolve();
            return;
          }
        }
        setTimeout(check, 100);
      };
      check();
    });
  }

  
  _emitProgress(event) {
    if (this.onProgress) {
      this.onProgress(event);
    }
  }

  
  getStatus() {
    return {
      agents: this.agents.map(a => a.getSummary()),
      busyCount: this.busyCount,
      idleCount: this.idleCount,
      totalResults: this.results.size,
      elapsed: this.startTime ? Date.now() - this.startTime : 0
    };
  }

  
  stopAll() {
    for (const agent of this.agents) {
      if (agent.status === 'busy') {
        agent.failTask(new Error('Execution cancelled by user'));
      }
    }
    this._emitProgress({ type: 'execution_cancelled' });
  }
}

module.exports = { AgentPool, AgentInstance };
