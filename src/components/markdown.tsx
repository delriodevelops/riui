"use client";
import { InputControl } from "@/components/ui/input";
import type { ReactNode } from "react";

/**
 * Safe, dependency-free Markdown renderer for assistant replies and prompts.
 * Everything becomes React elements: no raw HTML and only http(s), mailto,
 * root-relative and hash links are allowed. Supports headings, paragraphs,
 * ordered/unordered/task lists, fenced code, tables, blockquotes, rules,
 * links, bold, italic, strikethrough and inline code.
 */

const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

function safeHref(raw: string): string | null {
  const url = raw.trim();
  if (!url) return null;
  if (/^(https?:|mailto:)/i.test(url)) return url;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  if (url.startsWith("#")) return url;
  return null;
}

function renderInline(text: string, prefix = "i"): ReactNode[] {
  const nodes: ReactNode[] = [];
  let buffer = "";
  let index = 0;
  let key = 0;
  const nextKey = () => `${prefix}-${key++}`;
  const flush = () => {
    if (buffer) {
      nodes.push(buffer);
      buffer = "";
    }
  };
  const push = (node: ReactNode) => {
    flush();
    nodes.push(node);
  };

  while (index < text.length) {
    const rest = text.slice(index);
    if (rest[0] === "\n") {
      push(<br key={nextKey()} />);
      index++;
      continue;
    }
    let match = /^\\([\\`*_{}\[\]()#+\-.!|>~])/.exec(rest);
    if (match) {
      buffer += match[1];
      index += match[0].length;
      continue;
    }
    match = /^(`+)([\s\S]*?)\1/.exec(rest);
    if (match) {
      const code = match[2].replace(/^ | $/g, "");
      push(<code key={nextKey()}>{code}</code>);
      index += match[0].length;
      continue;
    }
    match = /^!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(rest);
    if (match) {
      const label = renderInline(match[1], `${prefix}-l${key}`);
      const href = safeHref(match[2]);
      const currentKey = nextKey();
      if (href) {
        const external = /^https?:/i.test(href);
        push(
          <a key={currentKey} href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer noopener" : undefined}>
            {label}
          </a>,
        );
      } else {
        push(<span key={currentKey}>{label}</span>);
      }
      index += match[0].length;
      continue;
    }
    match = /^<((?:https?:\/\/|mailto:)[^>\s]+)>/.exec(rest);
    if (match) {
      const href = safeHref(match[1]);
      if (href) {
        const external = /^https?:/i.test(href);
        push(
          <a key={nextKey()} href={href} target={external ? "_blank" : undefined} rel={external ? "noreferrer noopener" : undefined}>
            {match[1]}
          </a>,
        );
      } else {
        buffer += match[0];
      }
      index += match[0].length;
      continue;
    }
    match = /^https?:\/\/[^\s<)]+/.exec(rest);
    if (match) {
      let url = match[0];
      let trailing = "";
      while (/[.,;:!?]$/.test(url)) {
        trailing = url.slice(-1) + trailing;
        url = url.slice(0, -1);
      }
      const href = safeHref(url);
      if (href) {
        push(
          <a key={nextKey()} href={href} target="_blank" rel="noreferrer noopener">
            {url}
          </a>,
        );
      } else {
        buffer += url;
      }
      buffer += trailing;
      index += match[0].length;
      continue;
    }
    match = /^~~([\s\S]+?)~~/.exec(rest);
    if (match) {
      push(<del key={nextKey()}>{renderInline(match[1], `${prefix}-del${key}`)}</del>);
      index += match[0].length;
      continue;
    }
    match = /^(\*\*\*|___)([\s\S]+?)\1/.exec(rest);
    if (match) {
      const inner = renderInline(match[2], `${prefix}-bi${key}`);
      push(
        <strong key={nextKey()}>
          <em>{inner}</em>
        </strong>,
      );
      index += match[0].length;
      continue;
    }
    match = /^(\*\*|__)([\s\S]+?)\1/.exec(rest);
    if (match) {
      push(<strong key={nextKey()}>{renderInline(match[2], `${prefix}-b${key}`)}</strong>);
      index += match[0].length;
      continue;
    }
    match = /^(\*|_)(?=\S)([\s\S]*?\S)\1/.exec(rest);
    if (match && !(match[1] === "_" && index > 0 && /\w/.test(text[index - 1]))) {
      push(<em key={nextKey()}>{renderInline(match[2], `${prefix}-i${key}`)}</em>);
      index += match[0].length;
      continue;
    }
    buffer += rest[0];
    index++;
  }
  flush();
  return nodes;
}

function splitRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith("|")) value = value.slice(1);
  if (value.endsWith("|")) value = value.slice(0, -1);
  return value.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  if (!line.includes("-")) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{1,}:?$/.test(cell));
}

function isTableStart(lines: string[], index: number): boolean {
  return lines[index].includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1]);
}

function isBlockStart(lines: string[], index: number): boolean {
  const line = lines[index];
  return /^\s{0,3}(`{3,}|~{3,})/.test(line) ||
    /^\s{0,3}#{1,6}\s+/.test(line) ||
    /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line) ||
    /^\s{0,3}>/.test(line) ||
    LIST_ITEM.test(line) ||
    isTableStart(lines, index);
}

interface ListItem {
  text: string;
  task?: boolean;
  checked?: boolean;
  children: ReactNode[];
}

function renderList(lines: string[], start: number, prefix: string): { node: ReactNode; next: number } {
  const first = LIST_ITEM.exec(lines[start])!;
  const baseIndent = first[1].length;
  const ordered = /^\d/.test(first[2]);
  const items: ListItem[] = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      const m = j < lines.length ? LIST_ITEM.exec(lines[j]) : null;
      if (m && m[1].length >= baseIndent) {
        i = j;
        continue;
      }
      break;
    }
    const match = LIST_ITEM.exec(line);
    if (match) {
      const indent = match[1].length;
      if (indent < baseIndent) break;
      if (indent > baseIndent && items.length) {
        const nested = renderList(lines, i, `${prefix}-n${items.length}`);
        items[items.length - 1].children.push(nested.node);
        i = nested.next;
        continue;
      }
      if (/^\d/.test(match[2]) !== ordered) break;
      let content = match[3];
      let task = false;
      let checked = false;
      const taskMatch = /^\[([ xX])\]\s+/.exec(content);
      if (taskMatch) {
        task = true;
        checked = taskMatch[1].toLowerCase() === "x";
        content = content.slice(taskMatch[0].length);
      }
      items.push({ text: content, task, checked, children: [] });
      i++;
      continue;
    }
    const indent = line.match(/^\s*/)![0].length;
    if (indent > baseIndent && items.length) {
      items[items.length - 1].text += `\n${line.trim()}`;
      i++;
      continue;
    }
    break;
  }
  const List = ordered ? "ol" : "ul";
  const node = (
    <List key={`${prefix}-${start}`}>
      {items.map((item, index) => (
        <li key={index}>
          {item.task && (
            <InputControl
              type="checkbox"
              checked={!!item.checked}
              readOnly
              disabled
              aria-label={item.checked ? "Hecho" : "Pendiente"}
            />
          )}
          {renderInline(item.text, `${prefix}-${index}`)}
          {item.children}
        </li>
      ))}
    </List>
  );
  return { node, next: i };
}

function renderBlocks(lines: string[], prefix: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^\s{0,3}(`{3,}|~{3,})\s*(\S*)\s*$/.exec(line);
    if (fence) {
      const marker = fence[1][0];
      const fenceLength = fence[1].length;
      const language = fence[2] || "";
      const code: string[] = [];
      let j = i + 1;
      const closing = new RegExp(`^\\s{0,3}${marker}{${fenceLength},}\\s*$`);
      while (j < lines.length) {
        if (closing.test(lines[j])) {
          j++;
          break;
        }
        code.push(lines[j]);
        j++;
      }
      blocks.push(
        <pre key={`${prefix}-code-${i}`} data-lang={language || undefined}>
          <code>{code.join("\n")}</code>
        </pre>,
      );
      i = j;
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      const level = Math.min(6, heading[1].length);
      const Heading = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
      blocks.push(<Heading key={`${prefix}-h-${i}`}>{renderInline(heading[2], `${prefix}-${i}`)}</Heading>);
      i++;
      continue;
    }
    if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      blocks.push(<hr key={`${prefix}-hr-${i}`} />);
      i++;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const inner: string[] = [];
      let j = i;
      while (j < lines.length) {
        if (/^\s{0,3}>/.test(lines[j])) {
          inner.push(lines[j].replace(/^\s{0,3}>\s?/, ""));
          j++;
          continue;
        }
        if (!lines[j].trim() && j + 1 < lines.length && /^\s{0,3}>/.test(lines[j + 1])) {
          inner.push("");
          j++;
          continue;
        }
        break;
      }
      blocks.push(<blockquote key={`${prefix}-bq-${i}`}>{renderBlocks(inner, `${prefix}-bq${i}`)}</blockquote>);
      i = j;
      continue;
    }
    if (isTableStart(lines, i)) {
      const header = splitRow(line);
      const aligns = splitRow(lines[i + 1]).map((cell) =>
        cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : "left",
      );
      const rows: string[][] = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim() && lines[j].includes("|")) {
        rows.push(splitRow(lines[j]));
        j++;
      }
      blocks.push(
        <div key={`${prefix}-table-${i}`} className="md__table">
          <table>
            <thead>
              <tr>
                {header.map((cell, cellIndex) => (
                  <th key={cellIndex} style={{ textAlign: aligns[cellIndex] ?? "left" }}>
                    {renderInline(cell, `${prefix}-th${i}-${cellIndex}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {header.map((_, cellIndex) => (
                    <td key={cellIndex} style={{ textAlign: aligns[cellIndex] ?? "left" }}>
                      {renderInline(row[cellIndex] ?? "", `${prefix}-td${i}-${rowIndex}-${cellIndex}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      i = j;
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const list = renderList(lines, i, `${prefix}-list${i}`);
      blocks.push(list.node);
      i = list.next;
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines, i)) {
      paragraph.push(lines[i]);
      i++;
    }
    if (!paragraph.length) {
      paragraph.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={`${prefix}-p-${i}`}>
        {paragraph.map((part, partIndex) => (
          <span key={partIndex}>
            {renderInline(part, `${prefix}-${i}-${partIndex}`)}
            {partIndex < paragraph.length - 1 && <br />}
          </span>
        ))}
      </p>,
    );
  }
  return blocks;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  return <div className="md">{renderBlocks(lines, "md")}</div>;
}
