/* Folder tree: a lazy, expandable tree of folders for choosing a place.
   Used by the New Folder dialog and by the Copy/Move destination picker. One click selects a
   folder (it never navigates anywhere); the arrow expands or collapses it. Children are loaded
   from the same Tree listing the Files page already uses. */
(() => {
  'use strict';
  const key = path => String(path || '').replace(/^\/+|\/+$/g, '');
  const joinPath = (parent, name) => parent ? `${parent}/${name}` : name;

  async function listing(path) {
    const response = await fetch(`/Files?handler=Tree&path=${encodeURIComponent(key(path))}`,
      {credentials: 'same-origin', cache: 'no-store', headers: {'Accept': 'application/json'}});
    if (!response.ok || response.redirected) throw new Error('Cannot read this location.');
    const data = await response.json();
    if (!Array.isArray(data?.folders) || typeof data.path !== 'string') throw new Error('Invalid directory listing.');
    return data;
  }

  /* host: the element that holds the tree (role="tree").
     roots: [{label, path}] the top-level places. onSelect(data): a folder was chosen (data is its
     listing). token(): the antiforgery token used when a folder is created here. */
  function create(host, {roots, onSelect, token}) {
    let selectedPath = null;
    let requestId = 0;
    const svg = (name, className) => {
      const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      icon.classList.add('ui-icon');
      if (className) icon.classList.add(className);
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', name);
      icon.append(use);
      return icon;
    };
    const nodeFor = path => Array.from(host.querySelectorAll('.yrm-create-tree-node'))
      .find(node => node.dataset.folderPath === key(path)) || null;

    function createNode(label, path) {
      const node = document.createElement('div');
      node.className = 'yrm-create-tree-node';
      node.dataset.folderPath = key(path);
      node.setAttribute('role', 'treeitem');
      const row = document.createElement('div');
      row.className = 'yrm-create-tree-row';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'yrm-create-tree-toggle';
      toggle.setAttribute('aria-label', `Expand ${label}`);
      toggle.setAttribute('aria-expanded', 'false');
      toggle.append(svg('#i-chevron'));
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.className = 'yrm-create-tree-select';
      choose.dataset.folderTreeSelect = '';
      choose.setAttribute('aria-current', 'false');
      const text = document.createElement('span');
      text.textContent = label;
      choose.append(svg('#i-folder'), text);
      row.append(toggle, choose);
      const children = document.createElement('div');
      children.className = 'yrm-create-tree-children';
      children.setAttribute('role', 'group');
      children.hidden = true;
      node.append(row, children);
      choose.addEventListener('click', () => void select(node.dataset.folderPath));
      choose.addEventListener('dblclick', () => void expand(node, toggle.getAttribute('aria-expanded') !== 'true'));
      toggle.addEventListener('click', () => void expand(node, toggle.getAttribute('aria-expanded') !== 'true'));
      return node;
    }

    async function expand(node, expanded) {
      const toggle = node.querySelector(':scope > .yrm-create-tree-row > .yrm-create-tree-toggle');
      const children = node.querySelector(':scope > .yrm-create-tree-children');
      if (!toggle || !children) return;
      toggle.setAttribute('aria-expanded', String(expanded));
      if (!expanded) { children.hidden = true; return; }
      if (children.dataset.loaded === '1') { children.hidden = !children.children.length; return; }
      if (children.dataset.loading === '1') {
        // Revealing a path and expanding it by hand can overlap: share the same request.
        if (node.folderLoadPromise) await node.folderLoadPromise;
        children.hidden = !children.children.length || toggle.getAttribute('aria-expanded') !== 'true';
        return;
      }
      children.dataset.loading = '1';
      node.folderLoadPromise = listing(node.dataset.folderPath);
      try {
        const data = await node.folderLoadPromise;
        if (!children.isConnected) return;
        children.replaceChildren();
        for (const name of data.folders) children.append(createNode(name, joinPath(data.path, name)));
        children.dataset.loaded = '1';
        // Empty folders still rotate their chevron; no fake empty row is added.
        children.hidden = !children.children.length || toggle.getAttribute('aria-expanded') !== 'true';
      } catch (error) {
        if (children.isConnected) {
          children.replaceChildren();
          const warning = document.createElement('span');
          warning.className = 'yrm-create-tree-empty';
          warning.textContent = error.message || 'Cannot read folder.';
          children.append(warning);
          children.hidden = false;
          toggle.setAttribute('aria-expanded', 'false');
        }
      } finally { delete children.dataset.loading; delete node.folderLoadPromise; }
    }

    // Open the ancestors of `path` (loading them as needed) and mark the folder as the current one.
    async function reveal(path, request) {
      const normalized = key(path);
      const tops = Array.from(host.children).filter(node => {
        const own = node.dataset.folderPath;
        return own === '' || normalized === own || normalized.startsWith(own + '/');
      }).sort((a, b) => b.dataset.folderPath.length - a.dataset.folderPath.length);
      let node = tops[0];
      if (!node) return;
      const base = node.dataset.folderPath;
      for (const name of normalized.slice(base.length).replace(/^\//, '').split('/').filter(Boolean)) {
        await expand(node, true);
        if (request !== requestId || !host.isConnected) return;
        const next = nodeFor(joinPath(node.dataset.folderPath, name));
        if (!next) break;
        node = next;
      }
      await expand(node, true);
      if (request !== requestId || !host.isConnected) return;
      for (const item of host.querySelectorAll('[data-folder-tree-select]'))
        item.setAttribute('aria-current', String(item.closest('.yrm-create-tree-node')?.dataset.folderPath === normalized));
    }

    async function select(path) {
      const request = ++requestId;
      try {
        const data = await listing(path);
        if (request !== requestId || !host.isConnected) return null;
        selectedPath = key(data.path);
        await reveal(data.path, request);
        if (request !== requestId) return null;
        onSelect?.(data, null);
        return data;
      } catch (error) {
        if (request === requestId && host.isConnected) onSelect?.(null, error);
        return null;
      }
    }

    // Load the children of a folder again (after something was created in it).
    async function refresh(path) {
      const node = nodeFor(path);
      const children = node?.querySelector(':scope > .yrm-create-tree-children');
      if (!node || !children) return;
      delete children.dataset.loaded;
      const open = node.querySelector(':scope > .yrm-create-tree-row > .yrm-create-tree-toggle')?.getAttribute('aria-expanded') === 'true';
      children.replaceChildren();
      await expand(node, open);
    }

    // A small name field under the selected folder; Enter creates it, Escape or leaving cancels.
    async function newFolder() {
      if (selectedPath === null) return {ok: false, error: 'Choose a folder first.'};
      const parent = selectedPath;
      const node = nodeFor(parent);
      const children = node?.querySelector(':scope > .yrm-create-tree-children');
      if (!node || !children) return {ok: false, error: 'Choose a folder first.'};
      await expand(node, true);
      children.hidden = false;
      host.querySelectorAll('.yrm-create-tree-new').forEach(row => row.remove());
      const row = document.createElement('div');
      row.className = 'yrm-create-tree-new';
      const field = document.createElement('input');
      field.type = 'text';
      field.maxLength = 64;
      field.placeholder = 'New folder';
      field.autocomplete = 'off';
      field.setAttribute('aria-label', 'Folder name');
      row.append(svg('#i-folder'), field);
      children.prepend(row);
      field.focus();
      return new Promise(resolve => {
        let finished = false;
        const done = result => { if (finished) return; finished = true; row.remove(); resolve(result); };
        field.addEventListener('keydown', async event => {
          event.stopPropagation();
          if (event.key === 'Escape') { event.preventDefault(); done({ok: false, cancelled: true}); return; }
          if (event.key !== 'Enter') return;
          event.preventDefault();
          const name = field.value.trim();
          if (!name) return;
          field.disabled = true;
          const body = new FormData();
          body.append('parent', parent);
          body.append('name', name);
          body.append('__RequestVerificationToken', token?.() || '');
          try {
            const response = await fetch('/Files?handler=MakeFolder', {method: 'POST', body, credentials: 'same-origin',
              headers: {'Accept': 'application/json'}});
            const data = await response.json().catch(() => ({}));
            if (!response.ok) { done({ok: false, error: data.error || 'Cannot create the folder.'}); return; }
            done({ok: true, path: joinPath(parent, name), parent});
          } catch (error) { done({ok: false, error: 'Cannot create the folder.'}); }
        });
        field.addEventListener('blur', () => setTimeout(() => { if (!field.disabled) done({ok: false, cancelled: true}); }, 120));
      }).then(async result => {
        if (result.ok) { await refresh(result.parent); await select(result.path); }
        return result;
      });
    }

    host.replaceChildren();
    for (const root of roots) host.append(createNode(root.label, root.path));
    return {host, select, refresh, newFolder, selected: () => selectedPath};
  }

  window.yrmFolderTree = {create, key};
})();
