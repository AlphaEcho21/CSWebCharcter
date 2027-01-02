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
      if (data.exclusions.has(index)) continue;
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
  ctx.strokeStyle = '#8293b1';
  for (const [a, b] of data.dependencies) {

    const nodeA = nodes.find(n => n.index === a);
    const nodeB = nodes.find(n => n.index === b);

    if (!nodeA || !nodeB) continue;

    const p = worldToScreen(nodeA.x, nodeA.y);
    const q = worldToScreen(nodeB.x, nodeB.y);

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

    if (isSelected) {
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

  if (wasClick) {
    const hit = findNode(p);
    selectedNode = hit !== null ? nodes[hit].index : null;

    updateNodeProperties(selectedNode);
  }

  updatePointerCursor(findNode(p));
  draw();
});

canvas.addEventListener('pointercancel', () => {
  dragging = false;
  canvas.classList.remove('dragging');
  updatePointerCursor(null);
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

  resize();
  buildNodes();
  resetView();
  draw();

})
.catch(error => {
  console.error('Error loading graph data:', error);
});
})();