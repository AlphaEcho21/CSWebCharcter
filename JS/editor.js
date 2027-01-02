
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

  // Dependencies will be implemented later
  document.getElementById('node-dependencies').textContent =
    'Not yet implemented';
}

let selectedNodeIndex = null;
let saveTimer = null;

document.addEventListener('DOMContentLoaded', () => {
  const nameInput = document.getElementById('node-name');
  const saveStatus = document.getElementById('save-status');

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
