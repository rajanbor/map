/**
 * Minimal indentation-based YAML parser for MAP metadata.
 *
 * It covers nested maps, block sequences (of scalars or maps), scalar values, inline
 * lists, plain scalars continued on indented lines, and folded/literal block strings. It
 * is deliberately not a general-purpose YAML implementation: no anchors, aliases, tags,
 * or complex keys. Input it cannot represent is an error, never silently dropped.
 */

export type YamlNode =
  | string
  | number
  | boolean
  | null
  | YamlNode[]
  | { [key: string]: YamlNode };

interface Line {
  readonly indent: number;
  readonly text: string;
}

export function parseYaml(source: string): YamlNode {
  const lines = tokenize(source);
  if (lines.length === 0) return {};
  const [node, end] = parseBlock(lines, 0, lines[0]!.indent);
  if (end < lines.length) throw new Error(`unsupported YAML near '${lines[end]!.text.slice(0, 60)}'`);
  return node;
}

function tokenize(source: string): Line[] {
  const out: Line[] = [];
  for (const raw of source.split("\n")) {
    const withoutComment = stripComment(raw);
    if (withoutComment.trim() === "") continue;
    const indent = withoutComment.length - withoutComment.trimStart().length;
    out.push({ indent, text: withoutComment.trim() });
  }
  return out;
}

/**
 * Call `visit` for every character outside quotes; stop when it returns true. A quote
 * only opens a string at the start of a value, so apostrophes in prose are plain text.
 */
function scanUnquoted(text: string, visit: (index: number, char: string) => boolean): number {
  let quote = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quote !== "") {
      if (ch === "\\" && quote === '"') i += 1;
      else if (ch === quote) quote = "";
      continue;
    }
    if ((ch === '"' || ch === "'") && (i === 0 || /[\s[,]/.test(text[i - 1]!))) {
      quote = ch;
      continue;
    }
    if (visit(i, ch)) return i;
  }
  return -1;
}

/** Strip a whole-line `#` comment or a trailing ` # ...` comment (outside quotes). */
function stripComment(line: string): string {
  const at = scanUnquoted(line, (i, ch) => ch === "#" && (i === 0 || line[i - 1] === " "));
  return at === -1 ? line : line.slice(0, at);
}

/** Parse the block of lines starting at `start` whose indent is `indent`. */
function parseBlock(lines: Line[], start: number, indent: number): [YamlNode, number] {
  if (lines[start]!.text.startsWith("- ") || lines[start]!.text === "-") {
    return parseSequence(lines, start, indent);
  }
  return parseMapping(lines, start, indent);
}

function parseMapping(lines: Line[], start: number, indent: number): [YamlNode, number] {
  const obj: { [key: string]: YamlNode } = {};
  let i = start;
  while (i < lines.length && lines[i]!.indent === indent) {
    const line = lines[i]!;
    const colon = findColon(line.text);
    if (colon === -1) break;
    const key = unquote(line.text.slice(0, colon).trim());
    if (key === "__proto__") throw new Error("YAML key '__proto__' is not allowed");
    const rest = line.text.slice(colon + 1).trim();
    i += 1;
    if ([">", ">-", "|", "|-"].includes(rest)) {
      const block: string[] = [];
      while (i < lines.length && lines[i]!.indent > indent) {
        block.push(lines[i]!.text);
        i += 1;
      }
      const folded = rest.startsWith(">");
      const keepTrailingNewline = !rest.endsWith("-");
      obj[key] = block.join(folded ? " " : "\n") + (keepTrailingNewline ? "\n" : "");
    } else if (rest !== "") {
      // A plain scalar may continue on more deeply indented lines.
      const parts = [rest];
      while (i < lines.length && lines[i]!.indent > indent) {
        if (/^[\w-]+:(?:\s|$)/.test(lines[i]!.text)) throw new Error(`unexpected nested key '${lines[i]!.text}' under '${key}', which already has a value`);
        parts.push(lines[i]!.text);
        i += 1;
      }
      obj[key] = parseScalar(parts.join(" "));
    } else if (i < lines.length && lines[i]!.indent > indent && !/^-(?:\s|$)/.test(lines[i]!.text) && findColon(lines[i]!.text) === -1) {
      // A scalar may also start on the line after its key.
      const parts: string[] = [];
      while (i < lines.length && lines[i]!.indent > indent) {
        parts.push(lines[i]!.text);
        i += 1;
      }
      obj[key] = parseScalar(parts.join(" "));
    } else if (i < lines.length && lines[i]!.indent > indent) {
      const [child, next] = parseBlock(lines, i, lines[i]!.indent);
      obj[key] = child;
      i = next;
    } else {
      obj[key] = null;
    }
  }
  return [obj, i];
}

function parseSequence(lines: Line[], start: number, indent: number): [YamlNode, number] {
  const arr: YamlNode[] = [];
  let i = start;
  while (i < lines.length && lines[i]!.indent === indent && lines[i]!.text.startsWith("-")) {
    const item = lines[i]!.text.slice(1).trim();
    i += 1;
    if (item === "") {
      // Nested block belonging to this item.
      if (i < lines.length && lines[i]!.indent > indent) {
        const [child, next] = parseBlock(lines, i, lines[i]!.indent);
        arr.push(child);
        i = next;
      } else {
        arr.push(null);
      }
    } else if (findColon(item) !== -1) {
      // Inline `- key: value` starts a mapping; re-parse as a virtual block.
      const virtualIndent = indent + 2;
      const block: Line[] = [{ indent: virtualIndent, text: item }];
      while (i < lines.length && lines[i]!.indent > indent) {
        block.push({ indent: lines[i]!.indent, text: lines[i]!.text });
        i += 1;
      }
      const [child] = parseMapping(block, 0, virtualIndent);
      arr.push(child);
    } else {
      arr.push(parseScalar(item));
    }
  }
  return [arr, i];
}

/** Index of the key/value colon (a `:` followed by space or end), ignoring quotes. */
function findColon(text: string): number {
  return scanUnquoted(text, (i, ch) => ch === ":" && (i + 1 === text.length || text[i + 1] === " "));
}

function parseScalar(text: string): YamlNode {
  if (text.startsWith("[") && text.endsWith("]")) return splitList(text.slice(1, -1)).map(parseScalar);
  if (text.startsWith('"') || text.startsWith("'")) return unquote(text);
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null" || text === "~") return null;
  if (/^-?\d+$/.test(text)) return Number.parseInt(text, 10);
  if (/^-?\d*\.\d+$/.test(text)) return Number.parseFloat(text);
  return text;
}

function splitList(inner: string): string[] {
  if (inner.trim() === "") return [];
  const parts: string[] = [];
  let start = 0;
  scanUnquoted(inner, (i, ch) => {
    if (ch === ",") {
      parts.push(inner.slice(start, i));
      start = i + 1;
    }
    return false;
  });
  parts.push(inner.slice(start));
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

function unquote(text: string): string {
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    try {
      return JSON.parse(text) as string;
    } catch {
      return text.slice(1, -1);
    }
  }
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replaceAll("''", "'");
  return text;
}
