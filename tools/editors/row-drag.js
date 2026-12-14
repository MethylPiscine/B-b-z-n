(function () {
  "use strict";

  let dragged, marked;
  function clear() {
    marked?.classList.remove("drop-before", "drop-after");
    marked = null;
  }

  window.bindEditorRow = function (row, value, onDrop, draggable = true) {
    row.draggable = draggable;
    if (draggable) row.addEventListener("dragstart", event => {
      if (event.target !== row) return;
      dragged = { value };
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", "editor-row");
    });
    row.addEventListener("dragover", event => {
      if (!dragged || dragged.value === value) return;
      event.preventDefault();
      clear();
      marked = row;
      const bounds = row.getBoundingClientRect();
      row.classList.add(event.clientY < bounds.top + bounds.height / 2 ? "drop-before" : "drop-after");
    });
    row.addEventListener("dragleave", event => {
      if (marked === row && !row.contains(event.relatedTarget)) clear();
    });
    row.addEventListener("drop", event => {
      if (!dragged || dragged.value === value) return;
      event.preventDefault();
      const bounds = row.getBoundingClientRect();
      const after = event.clientY >= bounds.top + bounds.height / 2;
      const from = dragged.value;
      dragged = null;
      clear();
      onDrop(from, after);
    });
    row.addEventListener("dragend", () => { dragged = null; clear(); });
  };
})();
