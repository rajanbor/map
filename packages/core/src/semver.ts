/** Version comparison and the range forms MAP supports: exact, `^`, `~`, `>=`, and `*`. */

const VERSION = /^(0|[1-9]\d{0,9})\.(0|[1-9]\d{0,9})\.(0|[1-9]\d{0,9})(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

interface Parsed {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly pre: readonly string[];
}

function parse(version: string): Parsed | undefined {
  const match = VERSION.exec(version);
  if (match === null) return undefined;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]), pre: match[4]?.split(".") ?? [] };
}

export function isVersion(text: string): boolean {
  return VERSION.test(text);
}

export function isPrerelease(version: string): boolean {
  return (parse(version)?.pre.length ?? 0) > 0;
}

export function compareVersions(a: string, b: string): number {
  const left = parse(a);
  const right = parse(b);
  if (left === undefined || right === undefined) throw new Error(`invalid version '${left === undefined ? a : b}'`);
  const core = left.major - right.major || left.minor - right.minor || left.patch - right.patch;
  if (core !== 0) return Math.sign(core);
  if (left.pre.length === 0 || right.pre.length === 0) return Math.sign(right.pre.length - left.pre.length);
  for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i += 1) {
    const x = left.pre[i];
    const y = right.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xNumeric = /^\d+$/.test(x);
    const yNumeric = /^\d+$/.test(y);
    if (xNumeric && yNumeric) return Math.sign(Number(x) - Number(y));
    if (xNumeric !== yNumeric) return xNumeric ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

export function isRange(range: string): boolean {
  return range === "*" || isVersion(range.replace(/^(?:\^|~|>=\s*)/, ""));
}

/** Pre-release versions only satisfy an exact range. */
export function satisfies(version: string, range: string): boolean {
  if (!isRange(range)) throw new Error(`unsupported version range '${range}' (use 1.2.3, ^1.2.3, ~1.2.3, >=1.2.3, or *)`);
  if (range === version) return true;
  if (isPrerelease(version)) return false;
  if (range === "*") return true;
  const base = range.replace(/^(?:\^|~|>=\s*)/, "");
  if (base === range) return false;
  if (compareVersions(version, base) < 0) return false;
  if (range.startsWith(">=")) return true;
  const v = parse(version)!;
  const b = parse(base)!;
  if (range.startsWith("~")) return v.major === b.major && v.minor === b.minor;
  if (b.major > 0) return v.major === b.major;
  if (b.minor > 0) return v.major === 0 && v.minor === b.minor;
  return v.major === 0 && v.minor === 0 && v.patch === b.patch;
}

export function highest(versions: readonly string[]): string | undefined {
  return [...versions].sort(compareVersions).at(-1);
}
