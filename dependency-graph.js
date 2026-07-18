





class DependencyGraph {
  
  constructor(tasks) {
    this.tasks = tasks || [];
    this.nodes = new Map(); 
    this._buildGraph();
    this._calculateLayers();
  }

  
  _buildGraph() {
    for (const task of this.tasks) {
      this.nodes.set(task.id, {
        task,
        dependencies: task.dependencies || [],
        dependents: [],
        depth: 0,
        layer: 0,
        status: 'pending', 
      });
    }

    
    for (const [id, node] of this.nodes) {
      for (const depId of node.dependencies) {
        const depNode = this.nodes.get(depId);
        if (depNode) {
          depNode.dependents.push(id);
        }
      }
    }
  }

  
  _calculateLayers() {
    const visited = new Set();
    const layers = new Map(); 

    const getLayer = (id) => {
      if (layers.has(id)) return layers.get(id);
      if (visited.has(id)) return 0; 
      visited.add(id);

      const node = this.nodes.get(id);
      if (!node || node.dependencies.length === 0) {
        layers.set(id, 0);
        return 0;
      }

      let maxDepLayer = 0;
      for (const depId of node.dependencies) {
        maxDepLayer = Math.max(maxDepLayer, getLayer(depId) + 1);
      }

      layers.set(id, maxDepLayer);
      node.layer = maxDepLayer;
      node.depth = maxDepLayer;
      return maxDepLayer;
    };

    for (const [id] of this.nodes) {
      getLayer(id);
    }
  }

  
  getReadyTasks(completedIds = new Set()) {
    const ready = [];
    for (const [id, node] of this.nodes) {
      if (completedIds.has(id)) continue;
      if (node.status === 'running') continue;
      if (node.status === 'failed') continue;

      const allDepsComplete = node.dependencies.every(d => completedIds.has(d));
      if (allDepsComplete) {
        ready.push(node.task);
      }
    }
    return ready;
  }

  
  getExecutionBatches() {
    const batches = [];
    const completed = new Set();
    const remaining = new Set(this.nodes.keys());

    while (remaining.size > 0) {
      const ready = this.getReadyTasks(completed);
      if (ready.length === 0) {
        
        const stuck = [...remaining].filter(id => !completed.has(id));
        if (stuck.length === 0) break;
        batches.push(stuck.map(id => this.nodes.get(id).task));
        stuck.forEach(id => completed.add(id));
        break;
      }

      batches.push(ready);
      ready.forEach(t => {
        completed.add(t.id);
        remaining.delete(t.id);
      });
    }

    return batches;
  }

  
  canRunInParallel(taskAId, taskBId) {
    const depsA = this.getTransitiveDependencies(taskAId);
    const depsB = this.getTransitiveDependencies(taskBId);
    return !depsA.has(taskBId) && !depsB.has(taskAId);
  }

  
  getTransitiveDependencies(taskId) {
    const result = new Set();
    const stack = [taskId];

    while (stack.length > 0) {
      const current = stack.pop();
      const node = this.nodes.get(current);
      if (!node) continue;

      for (const depId of node.dependencies) {
        if (!result.has(depId)) {
          result.add(depId);
          stack.push(depId);
        }
      }
    }

    return result;
  }

  
  getTransitiveDependents(taskId) {
    const result = new Set();
    const stack = [taskId];

    while (stack.length > 0) {
      const current = stack.pop();
      const node = this.nodes.get(current);
      if (!node) continue;

      for (const depId of node.dependents) {
        if (!result.has(depId)) {
          result.add(depId);
          stack.push(depId);
        }
      }
    }

    return result;
  }

  
  getCriticalPath() {
    let longestPath = [];
    let longestLength = 0;

    const dfs = (taskId, currentPath) => {
      const node = this.nodes.get(taskId);
      if (!node) return;

      currentPath.push(taskId);

      if (node.dependents.length === 0) {
        
        if (currentPath.length > longestLength) {
          longestLength = currentPath.length;
          longestPath = [...currentPath];
        }
      } else {
        for (const depId of node.dependents) {
          dfs(depId, currentPath);
        }
      }

      currentPath.pop();
    };

    
    for (const [id, node] of this.nodes) {
      if (node.dependencies.length === 0) {
        dfs(id, []);
      }
    }

    return { path: longestPath, length: longestLength };
  }

  
  getMaxParallelism() {
    const batches = this.getExecutionBatches();
    return Math.max(...batches.map(b => b.length), 0);
  }

  
  getStats() {
    const batches = this.getExecutionBatches();
    const criticalPath = this.getCriticalPath();

    return {
      totalTasks: this.tasks.length,
      totalBatches: batches.length,
      maxParallelism: this.getMaxParallelism(),
      criticalPathLength: criticalPath.length,
      criticalPath: criticalPath.path,
      batches: batches.map((batch, i) => ({
        layer: i,
        taskCount: batch.length,
        taskIds: batch.map(t => t.id),
      })),
    };
  }

  
  markCompleted(taskId) {
    const node = this.nodes.get(taskId);
    if (node) node.status = 'completed';
  }

  
  markFailed(taskId) {
    const node = this.nodes.get(taskId);
    if (node) {
      node.status = 'failed';
      
      const dependents = this.getTransitiveDependents(taskId);
      for (const depId of dependents) {
        const depNode = this.nodes.get(depId);
        if (depNode) depNode.status = 'blocked';
      }
    }
  }

  
  markRunning(taskId) {
    const node = this.nodes.get(taskId);
    if (node) node.status = 'running';
  }

  
  toDOT() {
    let dot = 'digraph TaskDependencies {\n';
    dot += '  rankdir=TB;\n';
    dot += '  node [shape=box, style=filled, fillcolor=lightblue];\n\n';

    for (const [id, node] of this.nodes) {
      const label = node.task.description
        ? node.task.description.substring(0, 40)
        : `Task ${id}`;
      dot += `  ${id} [label="${id}: ${label}"];\n`;
    }

    dot += '\n';

    for (const [id, node] of this.nodes) {
      for (const depId of node.dependencies) {
        dot += `  ${depId} -> ${id};\n`;
      }
    }

    dot += '}\n';
    return dot;
  }

  
  validate() {
    const visited = new Set();
    const recursionStack = new Set();
    const cycles = [];

    const dfs = (id, path) => {
      visited.add(id);
      recursionStack.add(id);
      path.push(id);

      const node = this.nodes.get(id);
      if (node) {
        for (const depId of node.dependents) {
          if (!visited.has(depId)) {
            if (dfs(depId, path)) return true;
          } else if (recursionStack.has(depId)) {
            
            const cycleStart = path.indexOf(depId);
            cycles.push(path.slice(cycleStart));
            return true;
          }
        }
      }

      recursionStack.delete(id);
      path.pop();
      return false;
    };

    for (const [id] of this.nodes) {
      if (!visited.has(id)) {
        dfs(id, []);
      }
    }

    return { valid: cycles.length === 0, cycles };
  }
}

module.exports = { DependencyGraph };
