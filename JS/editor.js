
function updateNodeProperties(index) {

  const emptySelection =
    document.getElementById('empty-selection');

  const properties =
    document.getElementById('node-properties');

  const status =
    document.getElementById('node-status');

  // Nothing selected
  if (index === null) {

    emptySelection.hidden = false;
    properties.hidden = true;

    status.textContent = 'No selection';

    return;
  }

  // Show properties
  emptySelection.hidden = true;
  properties.hidden = false;

  // Node information
  document.getElementById('node-index').textContent =
    index;

  document.getElementById('node-name').value =
    window.graphData.nodes[index] || '';

  // Visibility
  const excluded = window.graphData.exclusions.has(index);

  document.getElementById('node-visibility').textContent =
    excluded ? 'Excluded' : 'Visible';

  status.textContent = `Node ${index}`;

  const dependencies = window.graphData.dependencies
    .filter(([, dependent]) => dependent === index)
    .map(([dependency]) => dependency);

  const dependents = window.graphData.dependencies
    .filter(([dependency]) => dependency === index)
    .map(([, dependent]) => dependent);

  document.getElementById('node-dependencies').textContent =
    dependencies.length > 0
      ? dependencies.map(dependency => `Node ${dependency}`).join(', ')
      : 'None';

  document.getElementById('node-dependents').textContent =
    dependents.length > 0
      ? dependents.map(dependent => `Node ${dependent}`).join(', ')
      : 'None';
}

let selectedNodeIndex = null;
let saveTimer = null;

document.addEventListener('DOMContentLoaded', () => {
  const nameInput = document.getElementById('node-name');
  const saveStatus = document.getElementById('save-status');
  const selectMode = document.getElementById('select-mode');
  const dependencyMode = document.getElementById('dependency-mode');
  const exclusionMode = document.getElementById('exclusion-mode');
  const hint = document.getElementById('hint');

  exclusionMode.disabled = false;
  dependencyMode.disabled = false;

  selectMode.addEventListener('click', () => {
    selectMode.classList.add('active');
    dependencyMode.classList.remove('active');
    exclusionMode.classList.remove('active');
    if (window.setExclusionMode) window.setExclusionMode(false);
    if (window.setDependencyMode) window.setDependencyMode(false);
    hint.textContent = 'Drag to pan • Scroll to zoom • Click a node to select';
  });

  dependencyMode.addEventListener('click', () => {
    dependencyMode.classList.add('active');
    selectMode.classList.remove('active');
    exclusionMode.classList.remove('active');
    if (window.setExclusionMode) window.setExclusionMode(false);
    if (window.setDependencyMode) window.setDependencyMode(true);
    hint.textContent = 'Click a dependency to select • Ctrl for multiple • Shift for a connected range • Del to delete';
  });

  exclusionMode.addEventListener('click', () => {
    exclusionMode.classList.add('active');
    selectMode.classList.remove('active');
    dependencyMode.classList.remove('active');
    if (window.setExclusionMode) window.setExclusionMode(true);
    if (window.setDependencyMode) window.setDependencyMode(false);
    hint.textContent = 'Click a node to toggle its visibility';
  });

  nameInput.addEventListener('input', () => {
    if (selectedNodeIndex === null) return;

    window.updateGraphNodeName(selectedNodeIndex, nameInput.value);
    window.redrawGraph();

    clearTimeout(saveTimer);
    saveStatus.textContent = 'Saving...';

    saveTimer = setTimeout(async () => {
      try {
        const response = await fetch('/nodeNames.json', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(window.graphData.nodes)
        });

        if (!response.ok) {
          throw new Error(`Save failed (${response.status})`);
        }

        saveStatus.textContent = 'Saved';
      } catch (error) {
        console.error(error);
        saveStatus.textContent = 'Save failed';
      }
    }, 300);
  });
});

const originalUpdateNodeProperties = updateNodeProperties;

updateNodeProperties = function(index) {
  selectedNodeIndex = index;
  originalUpdateNodeProperties(index);
};
