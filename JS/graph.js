(() => {
const canvas = document.getElementById('graph');
const ctx = canvas.getContext('2d');
const shell = document.getElementById('canvas-shell');
const tooltip = document.getElementById('tooltip');
const columns = 21, rows = 23, spacingX = 76, spacingY = 66, radius = 14;
const nodes = [];
var data;
let scale = 1, offsetX = 0, offsetY = 0;
let dragging = false, moved = false, pointerStart = null;
let hovered = null;
let selectedNode = null;
let exclusionMode = false;
let dependencyMode = false;
let dependencySource = null;
let selectedDependencies = new Set();
let dependencyContextMenu = null;
let errorTimer = null;

function showError(message) {
  const errorMessage = document.getElementById('error-message');
  if (!errorMessage) return;

  clearTimeout(errorTimer);
  errorMessage.textContent = message;
  errorMessage.hidden = false;
  errorTimer = setTimeout(() => {
    errorMessage.hidden = true;
  }, 3500);
}

function resize() {
  const dpr = devicePixelRatio || 1;
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function buildNodes() {
  nodes.length = 0;
  const width = (columns - 1) * spacingX;
  const height = (rows - 1) * spacingY;
  for (let y = 0; y < rows; y++) {
    const rowShift = y % 2 ? spacingX / 2 : 0;
    for (let x = 0; x < columns; x++) {
      const index = y * columns + x;
      if (!exclusionMode && data.exclusions.has(index)) continue;
      nodes.push({
        index: index,
        x: x * spacingX + rowShift - width / 2,
        y: y * spacingY - height / 2,
        label: data.nodes[index] || `Node ${index + 1}`
      });
    }
  }
}

function updateGraphNodeName(index, name) {
  data.nodes[index] = name;
  const node = nodes.find(item => item.index === index);
  if (node) node.label = name;
}

async function toggleExclusion(index) {
  if (data.exclusions.has(index)) {
    data.exclusions.delete(index);
  } else {
    data.exclusions.add(index);
  }

  buildNodes();
  draw();
  updateNodeProperties(index);

  const saveStatus = document.getElementById('save-status');
  if (saveStatus) saveStatus.textContent = 'Saving...';

  try {
    const response = await fetch('/nodeExclusions.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([...data.exclusions].sort((a, b) => a - b))
    });

    if (!response.ok) {
      throw new Error(`Save failed (${response.status})`);
    }

    if (saveStatus) saveStatus.textContent = 'Saved';
  } catch (error) {
    console.error(error);
    if (saveStatus) saveStatus.textContent = 'Save failed';
  }
}

async function saveDependencies() {
  try {
    const response = await fetch('/nodeDependencies.json', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data.dependencies)
    });

    if (!response.ok) {
      throw new Error(`Save failed (${response.status})`);
    }
  } catch (error) {
    console.error(error);
  }
}

function setDependencyMode(enabled) {
  dependencyMode = enabled;
  dependencySource = null;
  selectedNode = null;
  selectedDependencies.clear();
  hideDependencyContextMenu();
  if (!data) return;

  buildNodes();
  updateNodeProperties(null);
  draw();
}

function clearNodeSelection() {
  dependencySource = null;
  selectedNode = null;
  updateNodeProperties(null);
}

function clearDependencySelection() {
  selectedDependencies.clear();
  draw();
}

function findDependencyAt(position) {
  let closest = null;
  let closestDistance = 8;

  data.dependencies.forEach((pair, index) => {
    const nodeA = nodes.find(node => node.index === pair[0]);
    const nodeB = nodes.find(node => node.index === pair[1]);
    if (!nodeA || !nodeB) return;

    const a = worldToScreen(nodeA.x, nodeA.y);
    const b = worldToScreen(nodeB.x, nodeB.y);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return;

    const projection = Math.max(0, Math.min(1,
      ((position.x - a.x) * dx + (position.y - a.y) * dy) / lengthSquared
    ));
    const x = a.x + projection * dx;
    const y = a.y + projection * dy;
    const distance = Math.hypot(position.x - x, position.y - y);

    if (distance <= closestDistance) {
      closestDistance = distance;
      closest = index;
    }
  });

  return closest;
}

function findDependencyPath(fromIndex, toIndex) {
  const queue = [data.dependencies[fromIndex][1]];
  const visited = new Set(queue);
  const previousEdge = new Map();

  while (queue.length > 0) {
    const node = queue.shift();
    if (node === data.dependencies[toIndex][0]) break;

    data.dependencies.forEach((pair, index) => {
      if (pair[0] !== node || visited.has(pair[1])) return;
      visited.add(pair[1]);
      previousEdge.set(pair[1], index);
      queue.push(pair[1]);
    });
  }

  if (!visited.has(data.dependencies[toIndex][0])) return null;

  const path = [toIndex];
  let node = data.dependencies[toIndex][0];

  while (node !== data.dependencies[fromIndex][1]) {
    const edge = previousEdge.get(node);
    if (edge === undefined) return null;
    path.unshift(edge);
    node = data.dependencies[edge][0];
  }

  return path;
}

function selectDependencyRange(targetIndex) {
  const anchorIndex = [...selectedDependencies].pop();
  if (anchorIndex === undefined) {
    showError('Select a dependency first before choosing a range.');
    return false;
  }

  const path = findDependencyPath(anchorIndex, targetIndex);
  if (!path) {
    showError('Those dependencies are not connected.');
    return false;
  }

  path.forEach(index => selectedDependencies.add(index));
  return true;
}

function selectDependenciesToNode(targetNode) {
  const selected = new Set();
  const incoming = new Map();

  data.dependencies.forEach((pair, index) => {
    if (!incoming.has(pair[1])) incoming.set(pair[1], []);
    incoming.get(pair[1]).push(index);
  });

  const visited = new Set();
  function collect(node) {
    if (visited.has(node)) return;
    visited.add(node);

    for (const edgeIndex of incoming.get(node) || []) {
      selected.add(edgeIndex);
      collect(data.dependencies[edgeIndex][0]);
    }
  }

  collect(targetNode);
  if (selected.size === 0) {
    showError('No dependencies lead to that node.');
    return;
  }

  clearNodeSelection();
  selectedDependencies = selected;
  draw();
}

function hideDependencyContextMenu() {
  if (dependencyContextMenu) {
    dependencyContextMenu.remove();
    dependencyContextMenu = null;
  }
}

function showDependencyContextMenu(event, nodeIndex) {
  hideDependencyContextMenu();

  dependencyContextMenu = document.createElement('div');
  dependencyContextMenu.className = 'dependency-context-menu';
  dependencyContextMenu.textContent = 'Select dependencies from root';
  dependencyContextMenu.style.left = `${event.clientX}px`;
  dependencyContextMenu.style.top = `${event.clientY}px`;
  dependencyContextMenu.addEventListener('click', () => {
    selectDependenciesToNode(nodeIndex);
    hideDependencyContextMenu();
  });

  document.body.appendChild(dependencyContextMenu);
}

function addDependency(source, dependent) {
  if (source === dependent) {
    showError('A node cannot depend on itself.');
    return false;
  }

  const exists = data.dependencies.some(([a, b]) =>
    (a === source && b === dependent) || (a === dependent && b === source)
  );

  if (exists) {
    showError('That dependency already exists.');
    return false;
  }

  data.dependencies.push([source, dependent]);
  draw();
  saveDependencies();
  return true;
}

function setExclusionMode(enabled) {
  exclusionMode = enabled;
  dependencyMode = false;
  dependencySource = null;
  selectedDependencies.clear();
  hideDependencyContextMenu();
  if (!data) return;

  selectedNode = null;
  buildNodes();
  updateNodeProperties(null);
  draw();
}

function worldToScreen(x, y) {
  return { x: offsetX + x * scale, y: offsetY + y * scale };
}

function screenToWorld(x, y) {
  return { x: (x - offsetX) / scale, y: (y - offsetY) / scale };
}

function draw() {
  ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  ctx.save();
  ctx.setTransform(devicePixelRatio || 1, 0, 0, devicePixelRatio || 1, 0, 0);

  ctx.lineWidth = 2;
  for (const [index, [a, b]] of data.dependencies.entries()) {

    const nodeA = nodes.find(n => n.index === a);
    const nodeB = nodes.find(n => n.index === b);

    if (!nodeA || !nodeB) continue;

    const p = worldToScreen(nodeA.x, nodeA.y);
    const q = worldToScreen(nodeB.x, nodeB.y);

    const isSelected = selectedDependencies.has(index);
    ctx.strokeStyle = isSelected ? '#f97316' : '#8293b1';
    ctx.lineWidth = isSelected ? 4 : 2;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }

  for (let i = 0; i < nodes.length; i++) {

    const n = nodes[i];
    const p = worldToScreen(n.x, n.y);

    const isHovered = hovered === i;
    const isSelected = selectedNode === n.index;

    const r = radius * scale;

    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);

    const isExcluded = exclusionMode && data.exclusions.has(n.index);

    if (isExcluded) {
      ctx.fillStyle = '#ef4444';
    }
    else if (isSelected) {
      ctx.fillStyle = '#2563eb';
    }
    else if (isHovered) {
      ctx.fillStyle = '#93c5fd';
    }
    else {
      ctx.fillStyle = '#ffffff';
    }

    ctx.fill();

    ctx.strokeStyle = isSelected
      ? '#1e40af'
      : '#334155';

    ctx.lineWidth = (isSelected ? 3 : 2) * scale;

    ctx.stroke();
  }
    ctx.restore();
}

function pointerPosition(event) {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function findNode(position) {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const p = worldToScreen(nodes[i].x, nodes[i].y);
    if (Math.hypot(position.x - p.x, position.y - p.y) <= radius * scale) return i;
  }
  return null;
}

function updatePointerCursor(nodeIndex) {
  canvas.style.cursor = nodeIndex !== null ? 'pointer' : '';
}

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;

  canvas.setPointerCapture(event.pointerId);
  updatePointerCursor(null);

  const p = pointerPosition(event);
  pointerStart = { x: p.x, y: p.y, offsetX, offsetY };

  dragging = true;
  moved = false;
});

canvas.addEventListener('pointermove', event => {
  const p = pointerPosition(event);

  if (dragging) {
    const distance = Math.hypot(
      p.x - pointerStart.x,
      p.y - pointerStart.y
    );

    // Only begin panning after the pointer moves more than 3 pixels.
    if (distance > 3) {
      moved = true;
      canvas.classList.add('dragging');

      offsetX = pointerStart.offsetX + p.x - pointerStart.x;
      offsetY = pointerStart.offsetY + p.y - pointerStart.y;

      tooltip.style.display = 'none';
      draw();
    }

    return;
  }

  hovered = findNode(p);
  updatePointerCursor(hovered);
  draw();

  if (hovered !== null) {
    tooltip.textContent = nodes[hovered].label;
    tooltip.style.display = 'block';
    tooltip.style.left = `${Math.min(p.x + 14, shell.clientWidth - tooltip.offsetWidth - 8)}px`;
    tooltip.style.top = `${Math.min(p.y + 14, shell.clientHeight - tooltip.offsetHeight - 8)}px`;
  } else {
    tooltip.style.display = 'none';
  }
});

canvas.addEventListener('pointerup', event => {
  const p = pointerPosition(event);
  const wasClick = !moved;

  dragging = false;
  canvas.classList.remove('dragging');

  if (canvas.hasPointerCapture(event.pointerId)) {
    canvas.releasePointerCapture(event.pointerId);
  }

  if (wasClick && event.button === 0) {
    const hit = findNode(p);

    if (dependencyMode) {
      const dependencyHit = findDependencyAt(p);

      if (hit === null && dependencyHit !== null) {
        clearNodeSelection();

        if (event.shiftKey) {
          selectDependencyRange(dependencyHit);
        } else if (event.ctrlKey) {
          if (selectedDependencies.has(dependencyHit)) {
            selectedDependencies.delete(dependencyHit);
          } else {
            selectedDependencies.add(dependencyHit);
          }
        } else {
          selectedDependencies.clear();
          selectedDependencies.add(dependencyHit);
        }
        draw();
        return;
      }

      if (hit === null) {
        clearNodeSelection();
        clearDependencySelection();
        return;
      }

      if (hit !== null) {
        const clickedNode = nodes[hit].index;
        clearDependencySelection();

        if (dependencySource === null) {
          dependencySource = clickedNode;
          selectedNode = clickedNode;
          updateNodeProperties(clickedNode);
        } else {
          addDependency(dependencySource, clickedNode);
          updateNodeProperties(dependencySource);

          if (!event.ctrlKey) {
            dependencySource = null;
            selectedNode = null;
            updateNodeProperties(null);
          }
        }
      }
    } else {
      clearDependencySelection();
      selectedNode = hit !== null ? nodes[hit].index : null;

      if (exclusionMode && selectedNode !== null) {
        toggleExclusion(selectedNode);
      } else {
        updateNodeProperties(selectedNode);
      }
    }
  }

  updatePointerCursor(findNode(p));
  draw();
});

canvas.addEventListener('pointercancel', () => {
  dragging = false;
  canvas.classList.remove('dragging');
  updatePointerCursor(null);
});

canvas.addEventListener('contextmenu', event => {
  event.preventDefault();
  if (!dependencyMode) return;

  const hit = findNode(pointerPosition(event));
  if (hit !== null) showDependencyContextMenu(event, nodes[hit].index);
});

document.addEventListener('pointerdown', event => {
  if (dependencyContextMenu && !dependencyContextMenu.contains(event.target)) {
    hideDependencyContextMenu();
  }
});

document.addEventListener('keydown', event => {
  if (!dependencyMode || event.key !== 'Delete' || selectedDependencies.size === 0) return;

  event.preventDefault();
  data.dependencies = data.dependencies.filter((pair, index) =>
    !selectedDependencies.has(index)
  );
  selectedDependencies.clear();
  saveDependencies();
  draw();
});

canvas.addEventListener('pointerleave', () => {
  if (!dragging) {
    hovered = null;
    updatePointerCursor(null);
    tooltip.style.display = 'none';
    draw();
  }
});

canvas.addEventListener('wheel', event => {
  event.preventDefault();
  const p = pointerPosition(event);
  const before = screenToWorld(p.x, p.y);
  const factor = Math.exp(-event.deltaY * 0.0015);
  scale = Math.min(3, Math.max(0.35, scale * factor));
  offsetX = p.x - before.x * scale;
  offsetY = p.y - before.y * scale;
  draw();
}, { passive: false });

function resetView() {
  scale = Math.min(canvas.clientWidth / 1700, canvas.clientHeight / 750, 1);
  offsetX = canvas.clientWidth / 2;
  offsetY = canvas.clientHeight / 2;
}

window.addEventListener('resize', () => {
  resize();
  if (data) {
    resetView();
    draw();
  }
});
Promise.all([
  fetch('./nodeNames.json').then(response => {
    if (!response.ok) throw new Error('Failed to load nodeNames.json');
    return response.json();
  }),

  fetch('./nodeDependencies.json').then(response => {
    if (!response.ok) throw new Error('Failed to load nodeDependencies.json');
    return response.json();
  }),
  fetch('./nodeExclusions.json').then(response => {
    if (!response.ok) throw new Error('Failed to load nodeExclusions.json');
    return response.json();
  })
])
.then(([nodes, dependencies, exclusions]) => {

  data = {
    nodes: nodes,
    dependencies: dependencies,
    exclusions: new Set(exclusions)
  };

  window.graphData = data;
  window.redrawGraph = draw;
  window.updateGraphNodeName = updateGraphNodeName;
  window.setExclusionMode = setExclusionMode;
  window.setDependencyMode = setDependencyMode;

  resize();
  buildNodes();
  resetView();
  draw();

})
.catch(error => {
  console.error('Error loading graph data:', error);
});
})();