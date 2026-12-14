import { escapeHtml } from './content.ts';
import { readZip } from './zip.ts';

export interface DocHeadingItem {
  id: string;
  level: number;
  text: string;
}

function inlineMarkdownToHtml(raw: string): string {
  // Preserve safe inline HTML tags that Tiptap uses (u, mark, sub, sup, span with color/font)
  const htmlTokens: string[] = [];
  const withPlaceholders = raw.replace(
    /<(\/?)(u|mark|sub|sup|span|br)(\s+[^>]*)?>/gi,
    match => {
      const idx = htmlTokens.push(match) - 1;
      return `\u0001HTML${idx}\u0002`;
    },
  );

  // Preserve inline code spans first so *, _, etc. inside code aren't parsed
  const codeTokens: string[] = [];
  let text = withPlaceholders.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const idx = codeTokens.push(`<code>${escapeHtml(code)}</code>`) - 1;
    return `\u0001CODE${idx}\u0002`;
  });

  text = escapeHtml(text);

  // Images ![alt](src)
  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt: string, src: string) => {
    return `<img src="${src}" alt="${alt}">`;
  });
  // Links [label](url)
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  // Bold + italic
  text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  // Bold
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Strikethrough
  text = text.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  // Italic
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  text = text.replace(/\u0001CODE(\d+)\u0002/g, (_m, idx: string) => codeTokens[Number(idx)] ?? '');
  text = text.replace(/\u0001HTML(\d+)\u0002/g, (_m, idx: string) => htmlTokens[Number(idx)] ?? '');
  return text;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed.replace(/^\||\|$/g, '').split('|');
  return cells.length >= 2 && cells.every(c => /^\s*:?-{2,}:?\s*$/.test(c));
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map(c => c.trim());
}

/**
 * Convert Markdown to clean HTML for Reading view or Tiptap single-page editing.
 * When `forEditor` is true, Markdown tables are kept in a `language-table` code block
 * so Tiptap StarterKit never strips table cells on round-trip save.
 */
export function markdownToHtml(markdown: string, options: { forEditor?: boolean } = {}): string {
  const forEditor = !!options.forEditor;
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block ```lang
    const fence = /^```([a-z0-9_+-]*)\s*$/i.exec(trimmed);
    if (fence) {
      const lang = fence[1] || '';
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing ```
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
      out.push(`<pre><code${cls}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      out.push('<hr>');
      i++;
      continue;
    }

    // Heading #..####
    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${inlineMarkdownToHtml(heading[2].trim())}</h${level}>`);
      i++;
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const tableLines: string[] = [lines[i], lines[i + 1]];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && lines[i].trim() !== '') {
        tableLines.push(lines[i]);
        i++;
      }
      const headers = parseTableRow(tableLines[0]);
      const bodyRows = tableLines.slice(2).map(parseTableRow);
      const thead = `<thead><tr>${headers.map(h => `<th>${forEditor ? `<p>${inlineMarkdownToHtml(h)}</p>` : inlineMarkdownToHtml(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${bodyRows.map(r => `<tr>${headers.map((_, idx) => `<td>${forEditor ? `<p>${inlineMarkdownToHtml(r[idx] ?? '')}</p>` : inlineMarkdownToHtml(r[idx] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody>`;
      out.push(forEditor ? `<table>${thead}${tbody}</table>` : `<div class="doc-table-wrap"><table class="doc-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      out.push(`<blockquote><p>${inlineMarkdownToHtml(quoteLines.join('\n')).replace(/\n/g, '<br>')}</p></blockquote>`);
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i++;
      }
      out.push(`<ul>${items.map(it => `<li><p>${inlineMarkdownToHtml(it)}</p></li>`).join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i++;
      }
      out.push(`<ol>${items.map(it => `<li><p>${inlineMarkdownToHtml(it)}</p></li>`).join('')}</ol>`);
      continue;
    }

    // Paragraph
    const paraLines: string[] = [trimmed];
    i++;
    while (i < lines.length) {
      const next = lines[i].trim();
      if (
        !next ||
        /^#{1,4}\s+/.test(next) ||
        /^```/.test(next) ||
        /^>/.test(next) ||
        /^[-*+]\s+/.test(next) ||
        /^\d+[.)]\s+/.test(next) ||
        /^(?:---+|\*\*\*+|___+)$/.test(next) ||
        (next.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(next);
      i++;
    }
    out.push(`<p>${inlineMarkdownToHtml(paraLines.join('\n')).replace(/\n/g, '<br>')}</p>`);
  }

  return out.join('\n') || '<p></p>';
}

function unescapeHtmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function serializeInlineNode(node: Node): string {
  if (node.nodeType === 3) return node.textContent ?? '';
  if (node.nodeType !== 1) return '';
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const children = [...el.childNodes].map(serializeInlineNode).join('');
  if (tag === 'br') return '\n';
  if (tag === 'strong' || tag === 'b') return children ? `**${children}**` : '';
  if (tag === 'em' || tag === 'i') return children ? `*${children}*` : '';
  if (tag === 's' || tag === 'del') return children ? `~~${children}~~` : '';
  if (tag === 'code') return children ? `\`${children}\`` : '';
  if (tag === 'u') return children ? `<u>${children}</u>` : '';
  if (tag === 'sub') return children ? `<sub>${children}</sub>` : '';
  if (tag === 'sup') return children ? `<sup>${children}</sup>` : '';
  if (tag === 'mark') {
    const style = el.getAttribute('style');
    return children ? (style ? `<mark style="${style}">${children}</mark>` : `<mark>${children}</mark>`) : '';
  }
  if (tag === 'span') {
    const style = el.getAttribute('style');
    return style && children ? `<span style="${style}">${children}</span>` : children;
  }
  if (tag === 'a') {
    const href = el.getAttribute('href') ?? '';
    return href ? `[${children || href}](${href})` : children;
  }
  if (tag === 'img') {
    const src = el.getAttribute('src') ?? '';
    const alt = el.getAttribute('alt') ?? '';
    return src ? `![${alt}](${src})` : '';
  }
  return children;
}

function serializeBlockNode(node: Node): string {
  if (node.nodeType === 3) return (node.textContent ?? '').trim();
  if (node.nodeType !== 1) return '';
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (/^h[1-6]$/.test(tag)) {
    const level = Math.min(4, Number(tag[1]));
    const text = [...el.childNodes].map(serializeInlineNode).join('').trim();
    return text ? `${'#'.repeat(level)} ${text}` : '';
  }
  if (tag === 'hr') return '---';
  if (tag === 'pre') {
    const codeEl = el.querySelector('code');
    const cls = codeEl?.getAttribute('class') ?? '';
    const rawCode = (codeEl?.textContent ?? el.textContent ?? '').replace(/\n+$/, '');
    const langMatch = /language-([a-z0-9_+-]+)/i.exec(cls);
    const lang = langMatch?.[1] ?? '';
    if (lang.toLowerCase() === 'table') {
      return rawCode;
    }
    return `\`\`\`${lang}\n${rawCode}\n\`\`\``;
  }
  if (tag === 'blockquote') {
    const inner = [...el.childNodes]
      .map(serializeBlockNode)
      .filter(Boolean)
      .join('\n');
    return inner
      .split('\n')
      .map(l => `> ${l}`)
      .join('\n');
  }
  if (tag === 'table') {
    const rows = [...el.querySelectorAll('tr')].map(tr =>
      [...tr.children]
        .filter(c => c.tagName.toLowerCase() === 'th' || c.tagName.toLowerCase() === 'td')
        .map(cell =>
          [...cell.childNodes]
            .map(child =>
              child.nodeType === 1 && (child as HTMLElement).tagName.toLowerCase() === 'p'
                ? [...child.childNodes].map(serializeInlineNode).join('')
                : serializeInlineNode(child),
            )
            .join(' ')
            .replace(/\s*\n\s*/g, ' ')
            .replace(/\|/g, '\\|')
            .trim(),
        ),
    ).filter(r => r.length > 0);
    if (!rows.length) return '';
    const colCount = Math.max(...rows.map(r => r.length));
    const pad = (r: string[]) => Array.from({ length: colCount }, (_, idx) => r[idx] ?? '');
    const head = pad(rows[0]);
    const sep = head.map(() => '---');
    const body = rows.slice(1).map(pad);
    return [`| ${head.join(' | ')} |`, `| ${sep.join(' | ')} |`, ...body.map(r => `| ${r.join(' | ')} |`)].join('\n');
  }
  if (tag === 'ul' || tag === 'ol') {
    const items = [...el.children].filter(c => c.tagName.toLowerCase() === 'li');
    return items
      .map((li, idx) => {
        const prefix = tag === 'ol' ? `${idx + 1}. ` : '- ';
        const text = [...li.childNodes]
          .map(child => (child.nodeType === 1 && (child as HTMLElement).tagName.toLowerCase() === 'p'
            ? [...child.childNodes].map(serializeInlineNode).join('')
            : serializeInlineNode(child)))
          .join('')
          .trim();
        return `${prefix}${text}`;
      })
      .join('\n');
  }
  if (tag === 'p') {
    return [...el.childNodes].map(serializeInlineNode).join('').trim();
  }
  return [...el.childNodes].map(serializeBlockNode).filter(Boolean).join('\n\n');
}

/**
 * Convert Tiptap HTML back into clean Markdown while preserving headings, lists,
 * code blocks, tables, and inline styling marks.
 */
export function htmlToMarkdown(html: string): string {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return '';
    return [...root.childNodes]
      .map(serializeBlockNode)
      .filter(Boolean)
      .join('\n\n')
      .trim() + '\n';
  }
  // Fallback for Node environments without DOMParser
  const withTables = html.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_m, inner: string) => {
    const rows = [...inner.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(tr =>
      [...tr[1].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)].map(cell =>
        cell[1]
          .replace(/<\/?p[^>]*>/gi, '')
          .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
          .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
          .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
          .replace(/<[^>]+>/g, '')
          .trim(),
      ),
    ).filter(r => r.length > 0);
    if (!rows.length) return '';
    const colCount = Math.max(...rows.map(r => r.length));
    const pad = (r: string[]) => Array.from({ length: colCount }, (_, idx) => r[idx] ?? '');
    const head = pad(rows[0]);
    const sep = head.map(() => '---');
    const body = rows.slice(1).map(pad);
    return '\n' + [`| ${head.join(' | ')} |`, `| ${sep.join(' | ')} |`, ...body.map(r => `| ${r.join(' | ')} |`)].join('\n') + '\n';
  });
  return unescapeHtmlEntities(
    withTables
      .replace(/<pre><code[^>]*>([\s\S]*?)<\/code><\/pre>/gi, '\n```\n$1\n```\n')
      .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n# $1\n')
      .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n## $1\n')
      .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n### $1\n')
      .replace(/<h4[^>]*>([\s\S]*?)<\/h4>/gi, '\n#### $1\n')
      .replace(/<hr\s*\/?>/gi, '\n---\n')
      .replace(/<li[^>]*>\s*(?:<p>)?([\s\S]*?)(?:<\/p>)?\s*<\/li>/gi, '- $1\n')
      .replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner: string) =>
        inner
          .replace(/<\/?p>/gi, '')
          .trim()
          .split('\n')
          .map(l => `> ${l}`)
          .join('\n') + '\n',
      )
      .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
      .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
      .replace(/<s[^>]*>([\s\S]*?)<\/s>/gi, '~~$1~~')
      .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>\s*<p[^>]*>/gi, '\n\n')
      .replace(/<\/?(?:p|div|ul|ol)[^>]*>/gi, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
  ) + '\n';
}

export function plainTextToHtml(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n');
  if (!normalized.trim()) return '<p></p>';
  return normalized
    .split('\n')
    .map(line => (line ? `<p>${escapeHtml(line)}</p>` : '<p></p>'))
    .join('\n');
}

export function htmlToPlainText(html: string): string {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return '';
    return [...root.childNodes]
      .map(n => (n.textContent ?? '').replace(/\u00a0/g, ' '))
      .join('\n');
  }
  return unescapeHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  );
}

export function extractOutlineFromMarkdown(markdown: string): DocHeadingItem[] {
  const items: DocHeadingItem[] = [];
  let inFence = false;
  let index = 0;
  for (const rawLine of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = rawLine.trim();
    if (trimmed.startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (!match) continue;
    const text = match[2].replace(/[*_`~]/g, '').replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    items.push({ id: `doc-h-${index++}`, level: match[1].length, text });
  }
  return items;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractDocxParagraphText(pXml: string): { text: string; mdText: string } {
  const runs = [...pXml.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g)];
  if (!runs.length) {
    const fallback = [...pXml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)]
      .map(m => decodeXmlEntities(m[1]))
      .join('');
    return { text: fallback, mdText: fallback };
  }
  let plain = '';
  let md = '';
  for (const run of runs) {
    const body = run[1];
    const rPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(body)?.[1] ?? '';
    const isBold = /<w:b(?:\s|\/|>)/.test(rPr) && !/<w:b\s+w:val="(?:0|false)"/i.test(rPr);
    const isItalic = /<w:i(?:\s|\/|>)/.test(rPr) && !/<w:i\s+w:val="(?:0|false)"/i.test(rPr);
    let chunk = '';
    const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br\b[^>]*\/>/g;
    let tok: RegExpExecArray | null;
    while ((tok = tokenRe.exec(body)) !== null) {
      if (tok[1] !== undefined) chunk += decodeXmlEntities(tok[1]);
      else if (tok[0].startsWith('<w:tab')) chunk += '\t';
      else chunk += '\n';
    }
    plain += chunk;
    if (!chunk.trim()) {
      md += chunk;
    } else if (isBold && isItalic) {
      md += `***${chunk}***`;
    } else if (isBold) {
      md += `**${chunk}**`;
    } else if (isItalic) {
      md += `*${chunk}*`;
    } else {
      md += chunk;
    }
  }
  return { text: plain, mdText: md };
}

/**
 * Unpack a `.docx` file using `readZip` and extract headings, paragraphs, lists,
 * and tables into clean Markdown and read-only HTML.
 */
export async function docxBytesToMarkdownAndHtml(bytes: Uint8Array): Promise<{ markdown: string; html: string }> {
  const zip = await readZip(bytes);
  const docXmlBytes = zip.get('word/document.xml');
  if (!docXmlBytes) {
    throw new Error('File .docx không hợp lệ (không tìm thấy word/document.xml).');
  }
  const xml = new TextDecoder('utf-8').decode(docXmlBytes);
  const bodyMatch = /<w:body[^>]*>([\s\S]*?)<\/w:body>/.exec(xml);
  const bodyXml = bodyMatch ? bodyMatch[1] : xml;

  const mdBlocks: string[] = [];
  // Iterate top-level tables and paragraphs in document order
  const blockRe = /<w:tbl\b[^>]*>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(bodyXml)) !== null) {
    const block = match[0];
    if (block.startsWith('<w:tbl')) {
      const rows = [...block.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map(tr =>
        [...tr[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)].map(tc =>
          [...tc[1].matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)]
            .map(p => extractDocxParagraphText(p[0]).text.trim())
            .filter(Boolean)
            .join(' ')
            .replace(/\|/g, '\\|'),
        ),
      );
      const validRows = rows.filter(r => r.length > 0);
      if (validRows.length) {
        const colCount = Math.max(...validRows.map(r => r.length));
        const padRow = (r: string[]) => Array.from({ length: colCount }, (_, idx) => r[idx] ?? '');
        const head = padRow(validRows[0]);
        const sep = head.map(() => '---');
        const body = validRows.slice(1).map(padRow);
        mdBlocks.push(
          [`| ${head.join(' | ')} |`, `| ${sep.join(' | ')} |`, ...body.map(r => `| ${r.join(' | ')} |`)].join('\n'),
        );
      }
      continue;
    }

    const { text, mdText } = extractDocxParagraphText(block);
    if (!text.trim()) continue;
    const pStyle = /<w:pStyle\s+w:val="([^"]+)"/i.exec(block)?.[1] ?? '';
    const isList = /<w:numPr\b/.test(block);
    const headingMatch = /^(?:Heading|Title)(\d)?$/i.exec(pStyle);

    if (headingMatch) {
      const level = pStyle.toLowerCase() === 'title' ? 1 : Math.min(4, Math.max(1, Number(headingMatch[1] || '1')));
      mdBlocks.push(`${'#'.repeat(level)} ${text.trim()}`);
    } else if (isList) {
      mdBlocks.push(`- ${mdText.trim()}`);
    } else {
      mdBlocks.push(mdText.trim());
    }
  }

  const markdown = mdBlocks.join('\n\n').trim() || '(Tài liệu Word không có nội dung văn bản)';
  const html = markdownToHtml(markdown, { forEditor: false });
  return { markdown, html };
}
