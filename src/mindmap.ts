import { escapeHtml } from './content.ts';

export interface MindMapNode {
  title: string;
  summary?: string;
  children?: MindMapNode[];
}

export function normalizeMindMap(input: unknown, depth = 0): MindMapNode {
  if (depth > 14) throw new Error('Sơ đồ cây vượt quá độ sâu tối đa (14 cấp).');
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Dữ liệu sơ đồ phải là một đối tượng JSON có trường "title".');
  }
  const obj = input as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) throw new Error('Mỗi nhánh trong sơ đồ cần có "title" không để trống.');
  const summary = typeof obj.summary === 'string' ? obj.summary.trim().slice(0, 1200) : undefined;
  let children: MindMapNode[] | undefined;
  if (obj.children !== undefined) {
    if (!Array.isArray(obj.children)) throw new Error(`Trường "children" của "${title}" phải là mảng.`);
    const parsed = obj.children.map(child => normalizeMindMap(child, depth + 1));
    if (parsed.length) children = parsed;
  }
  return {
    title: title.slice(0, 180),
    ...(summary ? { summary } : {}),
    ...(children ? { children } : {}),
  };
}

export function parseMindMapJson(raw: string): MindMapNode {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  if (!cleaned) throw new Error('Hãy dán nội dung JSON sơ đồ tổng hợp.');
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error('JSON không hợp lệ. Kiểm tra lại dấu ngoặc và dấu phẩy.');
  }
  return normalizeMindMap(parsed);
}

export function countMindMapNodes(node: MindMapNode): number {
  return 1 + (node.children?.reduce((sum, c) => sum + countMindMapNodes(c), 0) ?? 0);
}

export function markdownToMindMap(rootTitle: string, markdown: string): MindMapNode {
  const root: MindMapNode = { title: rootTitle.trim() || 'Tổng hợp tài liệu', children: [] };
  const stack: Array<{ level: number; node: MindMapNode }> = [{ level: 0, node: root }];

  for (const rawLine of markdown.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const title = heading[2].replace(/[*_`]/g, '').trim();
      if (!title) continue;
      if (level === 1 && !root.children!.length && root.title === rootTitle.trim()) {
        root.title = title;
        continue;
      }
      while (stack.length > 1 && stack[stack.length - 1].level >= level) stack.pop();
      const parent = stack[stack.length - 1].node;
      const next: MindMapNode = { title };
      (parent.children ??= []).push(next);
      stack.push({ level, node: next });
      continue;
    }
    const bullet = /^(?:[-*•]|\d+[.)])\s+(.+)$/.exec(line);
    if (bullet) {
      const text = bullet[1].replace(/[*_`]/g, '').trim();
      if (!text) continue;
      const parent = stack[stack.length - 1].node;
      const colonIdx = text.indexOf(':');
      const leaf: MindMapNode = colonIdx > 0 && colonIdx < 60
        ? { title: text.slice(0, colonIdx).trim(), summary: text.slice(colonIdx + 1).trim() }
        : { title: text.slice(0, 120), ...(text.length > 120 ? { summary: text } : {}) };
      (parent.children ??= []).push(leaf);
    }
  }

  if (!root.children?.length) {
    const lines = markdown.split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 12);
    root.children = lines.map(l => ({ title: l.slice(0, 100), ...(l.length > 100 ? { summary: l } : {}) }));
  }
  return normalizeMindMap(root);
}

export function buildMindMapAiPrompt(subjectName: string, docTitle: string, fileName: string): string {
  return `Hãy đọc tài liệu "${docTitle}" (${fileName}) thuộc môn "${subjectName}" mà tôi đính kèm và tổng hợp thành một sơ đồ tư duy dạng cây phân cấp (Mind Map) giống NotebookLM.

Yêu cầu:
1. Trả về DUY NHẤT một đối tượng JSON hợp lệ (không thêm giải thích ngoài JSON).
2. Cấu trúc đúng 3 trường: "title" (ngắn gọn, súc tích), "summary" (tóm tắt chi tiết 1-3 câu cho nhánh đó), "children" (mảng các nhánh con, tối đa 4-10 cấp).
3. Chia thành 3-6 nhánh chính rõ ràng theo chương/chủ đề trong tài liệu, mỗi nhánh chính có các ý con và lá cụ thể.

Định dạng mẫu:
{
  "title": "${docTitle}",
  "summary": "Tổng quan ngắn gọn nội dung chính của tài liệu.",
  "children": [
    {
      "title": "Nhánh chính 1",
      "summary": "Giải thích ngắn về nhánh chính 1.",
      "children": [
        {
          "title": "Ý con 1.1",
          "summary": "Chi tiết cần nhớ hoặc công thức/ví dụ."
        }
      ]
    }
  ]
}`;
}

interface LayoutNode {
  id: string;
  parentId: string | null;
  node: MindMapNode;
  depth: number;
  branchIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  hasChildren: boolean;
  collapsed: boolean;
  hiddenCount: number;
  children: LayoutNode[];
}

interface EdgeCoords {
  key: string;
  branchIndex: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  opacity: number;
}

const NODE_H = 44;
const ROW_GAP = 16;
const COL_GAP = 58;
const PAD_X = 36;
const PAD_Y = 32;
const ANIM_MS = 500;
const SVG_NS = 'http://www.w3.org/2000/svg';

function estimateNodeWidth(title: string, depth: number): number {
  const charPx = depth === 0 ? 9 : 8.4;
  return Math.max(140, Math.min(310, Math.round(title.length * charPx + 54)));
}

function buildLayoutTree(
  node: MindMapNode,
  id: string,
  parentId: string | null,
  depth: number,
  branchIndex: number,
  collapsedSet: Set<string>,
): LayoutNode {
  const hasChildren = !!(node.children && node.children.length > 0);
  const collapsed = hasChildren && collapsedSet.has(id);
  const visibleChildren = (!hasChildren || collapsed)
    ? []
    : node.children!.map((child, idx) =>
        buildLayoutTree(child, `${id}.${idx}`, id, depth + 1, depth === 0 ? idx : branchIndex, collapsedSet),
      );
  return {
    id,
    parentId,
    node,
    depth,
    branchIndex,
    x: 0,
    y: 0,
    width: estimateNodeWidth(node.title, depth),
    height: NODE_H,
    hasChildren,
    collapsed,
    hiddenCount: hasChildren ? node.children!.length : 0,
    children: visibleChildren,
  };
}

function assignPositions(root: LayoutNode): {
  width: number;
  height: number;
  nodes: LayoutNode[];
  edges: EdgeCoords[];
} {
  let cursorY = PAD_Y;
  let maxX = 0;
  let maxY = 0;
  const nodes: LayoutNode[] = [];
  const edges: EdgeCoords[] = [];

  function place(n: LayoutNode, x: number): number {
    n.x = x;
    if (!n.children.length) {
      n.y = cursorY;
      cursorY += n.height + ROW_GAP;
    } else {
      const childX = x + n.width + COL_GAP;
      const ys = n.children.map(c => place(c, childX));
      n.y = Math.round((ys[0] + ys[ys.length - 1]) / 2);
      for (const c of n.children) {
        edges.push({
          key: `${n.id}->${c.id}`,
          branchIndex: c.branchIndex,
          x1: n.x + n.width,
          y1: n.y + n.height / 2,
          x2: c.x,
          y2: c.y + c.height / 2,
          opacity: 0.85,
        });
      }
    }
    maxX = Math.max(maxX, n.x + n.width);
    maxY = Math.max(maxY, n.y + n.height);
    nodes.push(n);
    return n.y;
  }

  place(root, PAD_X);
  return { width: maxX + PAD_X + 36, height: maxY + PAD_Y, nodes, edges };
}

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const mx = (x1 + x2) / 2;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${mx.toFixed(1)} ${y1.toFixed(1)}, ${mx.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

export interface MindMapController {
  destroy(): void;
}

export function mountMindMapViewer(params: {
  container: HTMLElement;
  root: MindMapNode;
  onEditRequest: () => void;
  onExportRequest: () => void;
}): MindMapController {
  const { container, root, onEditRequest, onExportRequest } = params;
  const collapsed = new Set<string>();
  let selectedId = '0';
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let dragging = false;
  let dragStartX = 0;
  let dragStartY = 0;
  let panStartX = 0;
  let panStartY = 0;
  let edgeAnimFrame = 0;

  // Persistent DOM maps for smooth FLIP animations
  const nodeElements = new Map<string, HTMLElement>();
  const lastNodeRects = new Map<string, { x: number; y: number; width: number; height: number }>();
  const edgePaths = new Map<string, SVGPathElement>();
  const lastEdgeCoords = new Map<string, EdgeCoords>();

  // Collapse depth >= 2 initially if tree is large so it starts clean & expandable like NotebookLM
  function initCollapse(node: MindMapNode, id: string, depth: number) {
    if (node.children?.length) {
      if (depth >= 2) collapsed.add(id);
      node.children.forEach((c, i) => initCollapse(c, `${id}.${i}`, depth + 1));
    }
  }
  if (countMindMapNodes(root) > 12) initCollapse(root, '0', 0);

  container.innerHTML = `
    <div class="mm-viewport" id="mm-viewport">
      <div class="mm-stage" id="mm-stage">
        <svg class="mm-svg" aria-hidden="true"></svg>
      </div>
      <div class="mm-float-controls" aria-label="Điều khiển sơ đồ">
        <div class="mm-float-pill">
          <button type="button" class="mm-float-btn" data-mm="toggle-all" id="mm-toggle-all-btn" title="Mở rộng / Thu gọn tất cả" aria-label="Mở rộng hoặc thu gọn tất cả">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 4 5 5 5-5"/><path d="m7 20 5-5 5 5"/></svg>
          </button>
          <button type="button" class="mm-float-btn" data-mm="fit-view" title="Vừa màn hình (Căn giữa)" aria-label="Vừa màn hình">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>
          </button>
        </div>
        <div class="mm-float-pill">
          <button type="button" class="mm-float-btn" data-mm="zoom-in" title="Phóng to (+)" aria-label="Phóng to">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>
          </button>
          <span class="mm-float-zoom" id="mm-zoom-label">100%</span>
          <button type="button" class="mm-float-btn" data-mm="zoom-out" title="Thu nhỏ (−)" aria-label="Thu nhỏ">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12h14"/></svg>
          </button>
        </div>
        <div class="mm-float-pill">
          <button type="button" class="mm-float-btn" data-mm="download-image" title="Tải ảnh sơ đồ (SVG)" aria-label="Tải ảnh sơ đồ">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
          </button>
        </div>
      </div>
      <div class="mm-note-card" id="mm-inspector" aria-live="polite" aria-hidden="true"></div>
    </div>
  `;

  // Mount header actions next to the modal close button (NotebookLM style)
  const modalDialog = container.closest('dialog.modal');
  const modalHeading = modalDialog?.querySelector<HTMLElement>('.modal-heading');
  const closeBtn = modalHeading?.querySelector<HTMLElement>('[data-action="close-dialog"]');
  let headerActionsEl: HTMLElement | null = null;
  if (modalHeading && closeBtn) {
    modalHeading.querySelector('.mm-header-actions')?.remove();
    headerActionsEl = document.createElement('div');
    headerActionsEl.className = 'mm-header-actions';
    headerActionsEl.innerHTML = `
      <button type="button" class="mm-icon-action" data-mm="export" title="Chia sẻ / Xuất file JSON sơ đồ" aria-label="Xuất JSON">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
      </button>
      <button type="button" class="mm-icon-action" data-mm="edit" title="Chỉnh sửa / Nạp JSON sơ đồ" aria-label="Chỉnh sửa sơ đồ">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/></svg>
      </button>
      <button type="button" class="mm-icon-action" data-mm="fullscreen" id="mm-fullscreen-btn" title="Toàn màn hình" aria-label="Bật hoặc tắt toàn màn hình">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>
      </button>
    `;
    modalHeading.insertBefore(headerActionsEl, closeBtn);
  }

  function handleToolbarAction(action: string) {
    if (action === 'fullscreen') {
      const isFull = !!modalDialog?.classList.toggle('is-fullscreen');
      const btn = (headerActionsEl ?? container).querySelector<HTMLButtonElement>('#mm-fullscreen-btn');
      if (btn) {
        btn.title = isFull ? 'Thu nhỏ cửa sổ' : 'Toàn màn hình';
        btn.setAttribute('aria-label', btn.title);
        btn.innerHTML = isFull
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/></svg>';
      }
      setTimeout(fitView, 60);
    } else if (action === 'edit') {
      onEditRequest();
    } else if (action === 'export') {
      onExportRequest();
    }
  }

  const onHeaderActionClick = (event: MouseEvent) => {
    const action = (event.target as HTMLElement).closest<HTMLElement>('[data-mm]')?.dataset.mm;
    if (action) handleToolbarAction(action);
  };
  headerActionsEl?.addEventListener('click', onHeaderActionClick);

  const viewport = container.querySelector<HTMLElement>('#mm-viewport')!;
  const stage = container.querySelector<HTMLElement>('#mm-stage')!;
  const svg = stage.querySelector<SVGSVGElement>('.mm-svg')!;
  const inspector = container.querySelector<HTMLElement>('#mm-inspector')!;
  const zoomLabel = container.querySelector<HTMLElement>('#mm-zoom-label')!;

  function applyTransform() {
    stage.style.transform = `translate(${Math.round(panX)}px, ${Math.round(panY)}px) scale(${zoom})`;
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  }

  function findNodeById(targetId: string, node: MindMapNode = root, id = '0'): MindMapNode | null {
    if (id === targetId) return node;
    if (!node.children) return null;
    for (let i = 0; i < node.children.length; i++) {
      const found = findNodeById(targetId, node.children[i], `${id}.${i}`);
      if (found) return found;
    }
    return null;
  }

  function findNearestVisibleAncestorRect(id: string, nextMap: Map<string, LayoutNode>): { x: number; y: number; width: number; height: number } {
    let cur = id;
    while (cur.includes('.')) {
      cur = cur.slice(0, cur.lastIndexOf('.'));
      const found = nextMap.get(cur);
      if (found) return { x: found.x, y: found.y, width: found.width, height: found.height };
      const prev = lastNodeRects.get(cur);
      if (prev) return prev;
    }
    const rootNode = nextMap.get('0');
    return rootNode
      ? { x: rootNode.x, y: rootNode.y, width: rootNode.width, height: rootNode.height }
      : { x: PAD_X, y: PAD_Y, width: 180, height: NODE_H };
  }

  let noteOpen = false;
  let didDrag = false;

  function setNoteOpen(open: boolean) {
    noteOpen = open;
    inspector.classList.toggle('is-open', noteOpen);
    inspector.setAttribute('aria-hidden', String(!noteOpen));
  }

  function renderInspector() {
    const node = findNodeById(selectedId) ?? root;
    const childCount = node.children?.length ?? 0;
    inspector.innerHTML = `
      <div class="mm-note-head">
        <div class="mm-note-title-wrap">
          <strong>${escapeHtml(node.title)}</strong>
          ${childCount ? `<span class="tag bank-pill">${childCount} nhánh con</span>` : '<span class="tag bank-pill">Nút lá</span>'}
        </div>
        <button type="button" class="mm-note-close" data-mm="close-note" title="Đóng ghi chú" aria-label="Đóng ghi chú">×</button>
      </div>
      <p class="mm-note-body">${node.summary ? escapeHtml(node.summary) : '<span class="hint">Chưa có mô tả chi tiết cho nhánh này. Bấm nút › / ‹ trên nhánh để mở rộng hoặc thu gọn.</span>'}</p>
    `;
  }

  function focusNode(nodeId: string) {
    const rect = lastNodeRects.get(nodeId);
    if (!rect) return;
    const vw = viewport.clientWidth || 860;
    const vh = viewport.clientHeight || 480;
    const padLeft = 48;
    const padRight = 96;
    const padTop = 44;
    const padBottom = Math.min(180, Math.round(vh * 0.34));
    const availW = Math.max(200, vw - padLeft - padRight);
    const availH = Math.max(160, vh - padTop - padBottom);
    const centerX = rect.x + rect.width / 2;
    const centerY = rect.y + rect.height / 2;
    panX = Math.round(padLeft + availW / 2 - centerX * zoom);
    panY = Math.round(padTop + availH / 2 - centerY * zoom);
    applyTransform();
  }

  function animateEdges(nextEdges: EdgeCoords[], nextNodeMap: Map<string, LayoutNode>, animate: boolean) {
    if (edgeAnimFrame) cancelAnimationFrame(edgeAnimFrame);
    const nextEdgeMap = new Map(nextEdges.map(e => [e.key, e]));
    const tweens: Array<{
      key: string;
      el: SVGPathElement;
      from: EdgeCoords;
      to: EdgeCoords;
      removing: boolean;
    }> = [];

    // Existing & entering edges
    for (const edge of nextEdges) {
      let el = edgePaths.get(edge.key);
      let from = lastEdgeCoords.get(edge.key);
      if (!el) {
        el = document.createElementNS(SVG_NS, 'path');
        el.setAttribute('class', `mm-edge mm-branch-${edge.branchIndex % 6}`);
        el.setAttribute('fill', 'none');
        el.setAttribute('stroke', 'currentColor');
        svg.appendChild(el);
        edgePaths.set(edge.key, el);
      }
      if (!from) {
        const parentId = edge.key.split('->')[0];
        const anchor = lastNodeRects.get(parentId) ?? nextNodeMap.get(parentId) ?? findNearestVisibleAncestorRect(parentId, nextNodeMap);
        const ax = anchor.x + anchor.width;
        const ay = anchor.y + anchor.height / 2;
        from = { ...edge, x1: ax, y1: ay, x2: ax, y2: ay, opacity: 0 };
      }
      tweens.push({ key: edge.key, el, from, to: edge, removing: false });
    }

    // Exiting edges (retract back into parent!)
    for (const [key, el] of edgePaths.entries()) {
      if (nextEdgeMap.has(key)) continue;
      const from = lastEdgeCoords.get(key);
      if (!from) {
        el.remove();
        edgePaths.delete(key);
        continue;
      }
      const parentId = key.split('->')[0];
      const anchor = nextNodeMap.get(parentId) ?? findNearestVisibleAncestorRect(parentId, nextNodeMap);
      const ax = anchor.x + anchor.width;
      const ay = anchor.y + anchor.height / 2;
      tweens.push({
        key,
        el,
        from,
        to: { ...from, x1: ax, y1: ay, x2: ax, y2: ay, opacity: 0 },
        removing: true,
      });
    }

    if (!animate) {
      for (const item of tweens) {
        if (item.removing) {
          item.el.remove();
          edgePaths.delete(item.key);
          lastEdgeCoords.delete(item.key);
        } else {
          item.el.setAttribute('d', bezierPath(item.to.x1, item.to.y1, item.to.x2, item.to.y2));
          item.el.style.opacity = String(item.to.opacity);
          lastEdgeCoords.set(item.key, item.to);
        }
      }
      return;
    }

    const startTime = performance.now();
    const step = (now: number) => {
      const rawT = Math.min(1, (now - startTime) / ANIM_MS);
      const t = easeOutCubic(rawT);
      for (const item of tweens) {
        const x1 = item.from.x1 + (item.to.x1 - item.from.x1) * t;
        const y1 = item.from.y1 + (item.to.y1 - item.from.y1) * t;
        const x2 = item.from.x2 + (item.to.x2 - item.from.x2) * t;
        const y2 = item.from.y2 + (item.to.y2 - item.from.y2) * t;
        const opacity = item.from.opacity + (item.to.opacity - item.from.opacity) * t;
        item.el.setAttribute('d', bezierPath(x1, y1, x2, y2));
        item.el.style.opacity = opacity.toFixed(3);
        lastEdgeCoords.set(item.key, { ...item.to, x1, y1, x2, y2, opacity });
      }
      if (rawT < 1) {
        edgeAnimFrame = requestAnimationFrame(step);
      } else {
        edgeAnimFrame = 0;
        for (const item of tweens) {
          if (item.removing) {
            item.el.remove();
            edgePaths.delete(item.key);
            lastEdgeCoords.delete(item.key);
          }
        }
      }
    };
    edgeAnimFrame = requestAnimationFrame(step);
  }

  const EXPAND_ALL_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 9 5-5 5 5"/><path d="m7 15 5 5 5-5"/></svg>`;
  const COLLAPSE_ALL_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m7 4 5 5 5-5"/><path d="m7 20 5-5 5 5"/></svg>`;

  function hasAnyCollapsibleBranch(node: MindMapNode, id = '0', depth = 0): boolean {
    const kids = node.children ?? [];
    if (depth >= 1 && kids.length > 0) return true;
    return kids.some((c, i) => hasAnyCollapsibleBranch(c, `${id}.${i}`, depth + 1));
  }

  function collapseAllBelowRoot(node: MindMapNode, id = '0', depth = 0) {
    const kids = node.children ?? [];
    if (depth >= 1 && kids.length > 0) collapsed.add(id);
    kids.forEach((c, i) => collapseAllBelowRoot(c, `${id}.${i}`, depth + 1));
  }

  function syncToggleAllButton() {
    const btn = container.querySelector<HTMLButtonElement>('#mm-toggle-all-btn');
    if (!btn) return;
    const allExpanded = collapsed.size === 0 || !hasAnyCollapsibleBranch(root);
    btn.innerHTML = allExpanded ? COLLAPSE_ALL_SVG : EXPAND_ALL_SVG;
    btn.title = allExpanded
      ? 'Thu gọn về nhánh chính (Root + nút con cấp 1)'
      : 'Mở rộng toàn bộ cây & tất cả các lá';
    btn.setAttribute('aria-label', btn.title);
  }

  function renderTree(animate = true) {
    const tree = buildLayoutTree(root, '0', null, 0, 0, collapsed);
    const { width, height, nodes, edges } = assignPositions(tree);
    const nextNodeMap = new Map(nodes.map(n => [n.id, n]));

    stage.style.width = `${width}px`;
    stage.style.height = `${height}px`;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

    // 1. Exiting nodes: glide smoothly back into their visible ancestor before removing
    for (const [id, el] of [...nodeElements.entries()]) {
      if (nextNodeMap.has(id)) continue;
      nodeElements.delete(id);
      const anchor = findNearestVisibleAncestorRect(id, nextNodeMap);
      el.classList.add('is-exiting');
      el.style.transitionDelay = '0ms';
      el.style.transform = `translate3d(${anchor.x}px, ${anchor.y}px, 0) scale(0.86)`;
      el.style.opacity = '0';
      setTimeout(() => { el.remove(); }, ANIM_MS + 40);
      lastNodeRects.delete(id);
    }

    // 2. Entering & updating nodes
    const newlyAdded: Array<{ el: HTMLElement; node: LayoutNode; delay: number }> = [];
    for (const n of nodes) {
      let el = nodeElements.get(n.id);
      const isRoot = n.depth === 0;
      const colorClass = isRoot ? 'mm-node-root' : `mm-branch-${n.branchIndex % 6}`;
      const selectedClass = n.id === selectedId ? 'is-selected' : '';

      if (!el) {
        el = document.createElement('div');
        el.dataset.mmSelect = n.id;
        el.style.width = `${n.width}px`;
        el.style.height = `${n.height}px`;
        el.title = n.node.summary || n.node.title;
        stage.appendChild(el);
        nodeElements.set(n.id, el);

        if (animate && n.parentId) {
          const anchor = lastNodeRects.get(n.parentId) ?? findNearestVisibleAncestorRect(n.id, nextNodeMap);
          el.className = `mm-node ${colorClass} ${selectedClass} is-entering`;
          el.style.transition = 'none';
          el.style.transform = `translate3d(${anchor.x}px, ${anchor.y}px, 0) scale(0.86)`;
          el.style.opacity = '0';
          newlyAdded.push({ el, node: n, delay: Math.min(110, (n.depth - 1) * 20) });
        } else {
          el.className = `mm-node ${colorClass} ${selectedClass}`;
          el.style.transform = `translate3d(${n.x}px, ${n.y}px, 0) scale(1)`;
          el.style.opacity = '1';
        }
      } else {
        el.className = `mm-node ${colorClass} ${selectedClass}`;
        el.style.transitionDelay = '0ms';
        el.style.transform = `translate3d(${n.x}px, ${n.y}px, 0) scale(1)`;
        el.style.opacity = '1';
      }

      const toggleHtml = n.hasChildren
        ? `<button type="button" class="mm-toggle ${n.collapsed ? 'is-collapsed' : ''}" data-mm-toggle="${n.id}" aria-label="${n.collapsed ? 'Mở rộng nhánh' : 'Thu gọn nhánh'}" title="${n.collapsed ? `Mở ${n.hiddenCount} nhánh con` : 'Thu gọn nhánh'}">${n.collapsed ? '›' : '‹'}</button>`
        : '';
      el.innerHTML = `<span class="mm-node-title">${escapeHtml(n.node.title)}</span>${toggleHtml}`;
    }

    // Trigger smooth enter transition on next frame
    syncToggleAllButton();
    if (newlyAdded.length) {
      void stage.offsetWidth;
      requestAnimationFrame(() => {
        for (const item of newlyAdded) {
          item.el.style.transition = '';
          item.el.style.transitionDelay = `${item.delay}ms`;
          item.el.classList.remove('is-entering');
          item.el.style.transform = `translate3d(${item.node.x}px, ${item.node.y}px, 0) scale(1)`;
          item.el.style.opacity = '1';
        }
      });
    }

    // 3. Animate SVG Bezier edges smoothly in sync
    animateEdges(edges, nextNodeMap, animate);

    // Record final coordinates for next transition
    for (const n of nodes) {
      lastNodeRects.set(n.id, { x: n.x, y: n.y, width: n.width, height: n.height });
    }

    applyTransform();
    renderInspector();
    return nodes;
  }

  function focusSubtree(parentId: string, nodes: LayoutNode[]) {
    const parent = nodes.find(n => n.id === parentId);
    if (!parent) return;
    const group = [parent, ...nodes.filter(n => n.parentId === parentId)];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const n of group) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width + 24);
      maxY = Math.max(maxY, n.y + n.height);
    }
    const vw = viewport.clientWidth || 860;
    const vh = viewport.clientHeight || 420;
    const padLeft = 48;
    const padRight = 96;
    const padY = 44;
    const availW = Math.max(220, vw - padLeft - padRight);
    const availH = Math.max(180, vh - padY * 2);
    const boxW = Math.max(1, maxX - minX);
    const boxH = Math.max(1, maxY - minY);
    const fitZoom = Math.min(availW / boxW, availH / boxH);
    if (group.length > 1) {
      if (fitZoom < zoom) {
        zoom = Math.max(0.5, +fitZoom.toFixed(2));
      } else if (zoom < 0.85) {
        zoom = Math.min(1, +Math.min(fitZoom, 0.95).toFixed(2));
      }
    }
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const targetScreenX = padLeft + availW / 2;
    const targetScreenY = padY + availH / 2;
    panX = Math.round(targetScreenX - centerX * zoom);
    panY = Math.round(targetScreenY - centerY * zoom);
    applyTransform();
  }

  function fitView() {
    const vw = viewport.clientWidth || 860;
    const vh = viewport.clientHeight || 420;
    const sw = parseFloat(stage.style.width) || 600;
    const sh = parseFloat(stage.style.height) || 300;
    const scaleX = (vw - 84) / sw;
    const scaleY = (vh - 36) / sh;
    zoom = Math.max(0.45, Math.min(1, +Math.min(scaleX, scaleY).toFixed(2)));
    panX = Math.max(16, Math.round((vw - 64 - sw * zoom) / 2));
    panY = Math.max(14, Math.round((vh - sh * zoom) / 2));
    applyTransform();
  }

  function downloadMindMapSvg() {
    const tree = buildLayoutTree(root, '0', null, 0, 0, collapsed);
    const { width, height, nodes, edges } = assignPositions(tree);
    const palette = ['#006b63', '#2563eb', '#ea580c', '#9333ea', '#e11d48', '#b45309'];
    const bg = document.documentElement.dataset.theme === 'dark' ? '#0b1727' : '#f7f6f2';
    const cardBg = document.documentElement.dataset.theme === 'dark' ? '#122339' : '#fffefa';
    const textCol = document.documentElement.dataset.theme === 'dark' ? '#f3f8f7' : '#10223a';
    const svgEdges = edges.map(e => {
      const col = palette[e.branchIndex % palette.length];
      return `<path d="${bezierPath(e.x1, e.y1, e.x2, e.y2)}" fill="none" stroke="${col}" stroke-width="2.2" stroke-opacity="0.85" stroke-linecap="round"/>`;
    }).join('');
    const svgNodes = nodes.map(n => {
      const isRoot = n.depth === 0;
      const col = isRoot ? '#006b63' : palette[n.branchIndex % palette.length];
      const fill = isRoot ? '#006b63' : cardBg;
      const fg = isRoot ? '#ffffff' : textCol;
      return `<g><rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="10" fill="${fill}" stroke="${col}" stroke-width="1.6"/><text x="${n.x + 14}" y="${n.y + 27}" fill="${fg}" font-family="Inter, Arial, sans-serif" font-size="${isRoot ? 14 : 13}" font-weight="${isRoot ? 700 : 600}">${escapeHtml(n.node.title)}</text></g>`;
    }).join('');
    const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${bg}"/>${svgEdges}${svgNodes}</svg>`;
    const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${root.title.replace(/[^\p{L}\p{N}_-]/gu, '-') || 'mindmap'}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }

  container.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const toggle = target.closest<HTMLElement>('[data-mm-toggle]');
    if (toggle) {
      event.stopPropagation();
      const id = toggle.dataset.mmToggle!;
      if (collapsed.has(id)) collapsed.delete(id);
      else collapsed.add(id);
      selectedId = id;
      const nodes = renderTree(true);
      focusSubtree(id, nodes);
      return;
    }

    const nodeEl = target.closest<HTMLElement>('[data-mm-select]');
    if (nodeEl) {
      selectedId = nodeEl.dataset.mmSelect!;
      stage.querySelectorAll('.mm-node.is-selected').forEach(el => el.classList.remove('is-selected'));
      nodeEl.classList.add('is-selected');
      renderInspector();
      setNoteOpen(true);
      focusNode(selectedId);
      return;
    }

    const action = target.closest<HTMLElement>('[data-mm]')?.dataset.mm;
    if (action === 'close-note') {
      setNoteOpen(false);
      return;
    }
    if (!action) {
      if (noteOpen && !didDrag && !target.closest('.mm-note-card, .mm-float-controls')) {
        setNoteOpen(false);
      }
      return;
    }
    if (action === 'toggle-all') {
      if (collapsed.size > 0) {
        collapsed.clear();
        renderTree(true);
        setTimeout(fitView, 60);
      } else {
        collapseAllBelowRoot(root);
        renderTree(true);
        setTimeout(fitView, 60);
      }
    } else if (action === 'fit-view') {
      fitView();
    } else if (action === 'fullscreen' || action === 'edit' || action === 'export') {
      handleToolbarAction(action);
    } else if (action === 'zoom-in') {
      zoom = Math.min(1.6, +(zoom + 0.15).toFixed(2));
      applyTransform();
    } else if (action === 'zoom-out') {
      zoom = Math.max(0.4, +(zoom - 0.15).toFixed(2));
      applyTransform();
    } else if (action === 'download-image') {
      downloadMindMapSvg();
    }
  });

  // Smooth drag-to-pan on viewport background
  const onPointerDown = (event: MouseEvent) => {
    if ((event.target as HTMLElement).closest('.mm-node, .mm-note-card, button')) return;
    dragging = true;
    didDrag = false;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    panStartX = panX;
    panStartY = panY;
    viewport.classList.add('is-panning');
  };
  const onPointerMove = (event: MouseEvent) => {
    if (!dragging) return;
    const dx = event.clientX - dragStartX;
    const dy = event.clientY - dragStartY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) didDrag = true;
    panX = panStartX + dx;
    panY = panStartY + dy;
    applyTransform();
  };
  const onPointerUp = () => {
    dragging = false;
    viewport.classList.remove('is-panning');
  };
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const delta = event.deltaY < 0 ? 0.1 : -0.1;
    zoom = Math.max(0.4, Math.min(1.6, +(zoom + delta).toFixed(2)));
    applyTransform();
  };

  viewport.addEventListener('mousedown', onPointerDown);
  window.addEventListener('mousemove', onPointerMove);
  window.addEventListener('mouseup', onPointerUp);
  viewport.addEventListener('wheel', onWheel, { passive: false });

  renderTree(false);
  requestAnimationFrame(fitView);

  return {
    destroy() {
      if (edgeAnimFrame) cancelAnimationFrame(edgeAnimFrame);
      headerActionsEl?.removeEventListener('click', onHeaderActionClick);
      headerActionsEl?.remove();
      viewport.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('mouseup', onPointerUp);
      viewport.removeEventListener('wheel', onWheel);
    },
  };
}
