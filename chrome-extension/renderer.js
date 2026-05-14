// ============================================================
// Simple Markdown → HTML
// ============================================================
function md(text) {
  if (!text) return "";
  let html = text
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    // Code blocks
    .replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code>$2</code></pre>')
    // Inline code
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    // Headings
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    // Bold & italic
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // Links
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    // Paragraphs (double newline)
    .replace(/\n{2,}/g, '</p><p>');
  return `<p>${html}</p>`;
}

// ============================================================
// Prefab JSON → DOM renderer
// ============================================================
function renderPrefab(node) {
  if (node == null) return document.createTextNode("");
  if (typeof node === "string") return document.createTextNode(node);
  if (typeof node === "number") return document.createTextNode(String(node));

  const type = node.type || node.component;
  const props = node.props || node;
  const children = node.children || [];

  const el = (tag, cls) => {
    const d = document.createElement(tag);
    const cssClass = node.cssClass || props.cssClass || "";
    d.className = [cls, cssClass].filter(Boolean).join(" ");
    return d;
  };

  const renderChildren = (parent, kids) => {
    for (const c of (kids || [])) parent.appendChild(renderPrefab(c));
  };

  const gap = (v) => v != null ? `${v * 4}px` : undefined;

  switch (type) {
    case "Column": {
      const d = el("div", "pf-column");
      if (props.gap) d.style.gap = gap(props.gap);
      renderChildren(d, children);
      return d;
    }
    case "Row": {
      const d = el("div", "pf-row");
      if (props.gap) d.style.gap = gap(props.gap);
      renderChildren(d, children);
      return d;
    }
    case "Card": {
      const d = el("div", "pf-card");
      renderChildren(d, children);
      return d;
    }
    case "CardHeader": {
      const d = el("div", "pf-card-header");
      renderChildren(d, children);
      return d;
    }
    case "CardContent": {
      const d = el("div", "pf-card-content");
      renderChildren(d, children);
      return d;
    }
    case "CardFooter": {
      const d = el("div", "pf-card-footer");
      renderChildren(d, children);
      return d;
    }
    case "CardTitle": {
      const d = el("div", "pf-card-title");
      const text = props.content || props.text || extractText(children);
      d.textContent = text;
      return d;
    }
    case "CardDescription": {
      const d = el("div", "pf-card-desc");
      d.textContent = props.content || props.text || extractText(children);
      return d;
    }
    case "Badge": {
      const variant = props.variant || "default";
      const d = el("span", `pf-badge pf-badge-${variant}`);
      d.textContent = props.label || props.text || extractText(children);
      return d;
    }
    case "Metric": {
      const d = el("div", "pf-metric");
      const v = el("div", "pf-metric-value");
      v.textContent = props.value || "";
      const l = el("div", "pf-metric-label");
      l.textContent = props.label || "";
      d.appendChild(v);
      d.appendChild(l);
      return d;
    }
    case "Tabs": {
      return renderTabs(props, children);
    }
    case "Tab": {
      const d = el("div", "pf-tab-panel");
      d.dataset.tabValue = props.value || "";
      renderChildren(d, children);
      return d;
    }
    case "Markdown": {
      const d = el("div", "pf-markdown");
      const text = props.content || props.text || extractText(children);
      d.innerHTML = md(text);
      return d;
    }
    case "Code": {
      const d = el("pre", "pf-code");
      d.textContent = props.content || props.code || props.text || extractText(children);
      return d;
    }
    case "Icon": {
      const d = el("span", "pf-icon");
      const name = props.name || "";
      const icons = { youtube: "▶", check: "✓", x: "✕", alert: "⚠", info: "ℹ" };
      d.textContent = icons[name] || `[${name}]`;
      return d;
    }
    case "H1": { const d = el("h1", "pf-h1"); d.textContent = extractText(children); return d; }
    case "H2": { const d = el("h2", "pf-h2"); d.textContent = extractText(children); return d; }
    case "H3": { const d = el("h3", "pf-h3"); d.textContent = extractText(children); return d; }
    case "H4": { const d = el("h4", "pf-h4"); d.textContent = extractText(children); return d; }
    case "Heading": {
      const level = props.level || 3;
      const d = el(`h${level}`, `pf-h${level}`);
      d.textContent = props.text || extractText(children);
      return d;
    }
    case "Text":
    case "P": {
      const d = el("p", "pf-text");
      d.textContent = props.text || extractText(children);
      return d;
    }
    case "Muted": {
      const d = el("p", "pf-muted");
      d.textContent = props.text || extractText(children);
      return d;
    }
    case "Separator": {
      return el("hr", "pf-separator");
    }
    case "Div": {
      const d = el("div", "");
      renderChildren(d, children);
      return d;
    }
    default: {
      const d = el("div", "");
      renderChildren(d, children);
      return d;
    }
  }
}

function extractText(children) {
  if (!children) return "";
  return children.map(c => (typeof c === "string" ? c : (c?.props?.text || ""))).join("");
}

function renderTabs(props, children) {
  const container = document.createElement("div");
  const list = document.createElement("div");
  list.className = "pf-tabs-list";

  const panels = [];
  const tabs = children.filter(c => (c.type || c.component) === "Tab");
  const defaultVal = props.defaultValue || props.default_value || (tabs[0]?.props?.value);

  for (const tab of tabs) {
    const tp = tab.props || {};
    const btn = document.createElement("button");
    btn.className = "pf-tab-trigger";
    btn.textContent = tp.title || tp.label || tp.value || "";
    btn.dataset.value = tp.value || "";
    if (tp.value === defaultVal) btn.classList.add("active");

    const panel = document.createElement("div");
    panel.className = "pf-tab-panel";
    if (tp.value === defaultVal) panel.classList.add("active");
    for (const c of (tab.children || [])) panel.appendChild(renderPrefab(c));
    panels.push({ btn, panel, value: tp.value });

    btn.addEventListener("click", () => {
      for (const p of panels) {
        p.btn.classList.toggle("active", p.value === tp.value);
        p.panel.classList.toggle("active", p.value === tp.value);
      }
    });

    list.appendChild(btn);
  }

  container.appendChild(list);
  for (const p of panels) container.appendChild(p.panel);
  return container;
}
