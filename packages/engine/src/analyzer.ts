import _traverse from '@babel/traverse';
import type { NodePath } from '@babel/traverse';
import type * as t from '@babel/types';
import { isCodeFile, isTestFile, lineText, parseSource, resolveRelative } from './parse.js';
import type { CallCheck, Invariant, SourceFile } from './types.js';

// @babel/traverse ships as CJS-with-default in some bundlers and ESM in others.
const traverse: typeof _traverse = ((_traverse as any).default ?? _traverse) as typeof _traverse;

type Status = 'yes' | 'no' | 'unknown';
interface Eval {
  status: Status;
  reason: string;
}

export interface MemberCall {
  module: string;
  method: string;
  functionName: string;
  path: NodePath<t.CallExpression | t.OptionalCallExpression>;
  line: number;
}

const MAX_DEPTH = 8;

/**
 * Analyses one repository snapshot. Resolves which values come from which npm module
 * (through imports, aliases, factories, `new`, destructuring and local re-export modules),
 * finds calls to a target method and checks an invariant on each call.
 */
export class RepoAnalyzer {
  readonly repo: string;
  private files = new Map<string, string>();
  private asts = new Map<string, t.File | null>();
  private programFile = new WeakMap<t.Node, string>();
  private pathSet: Set<string>;
  /** local module file -> exported name ('*' = namespace) -> npm module it derives from */
  private proxies = new Map<string, Map<string, string>>();
  private proxiesBuilt = false;

  constructor(repo: string, files: SourceFile[]) {
    this.repo = repo;
    for (const f of files) this.files.set(f.path, f.content);
    this.pathSet = new Set(this.files.keys());
  }

  /** A copy of this analyzer where some files have different content (e.g. the code before a fix). */
  withOverrides(overrides: SourceFile[]): RepoAnalyzer {
    const merged = new Map(this.files);
    for (const o of overrides) merged.set(o.path, o.content);
    return new RepoAnalyzer(
      this.repo,
      [...merged].map(([path, content]) => ({ path, content })),
    );
  }

  filePaths(): string[] {
    return [...this.files.keys()];
  }

  content(path: string): string | undefined {
    return this.files.get(path);
  }

  ast(path: string): t.File | null {
    if (!this.asts.has(path)) {
      const c = this.files.get(path);
      const ast = c === undefined ? null : parseSource(c, path);
      if (ast) this.programFile.set(ast.program, path);
      this.asts.set(path, ast);
    }
    return this.asts.get(path) ?? null;
  }

  /** Code files worth analysing (skips tests, declaration files and vendored code). */
  codeFiles(includeTests = false): string[] {
    return this.filePaths().filter((p) => isCodeFile(p) && (includeTests || !isTestFile(p)));
  }

  // ---------------------------------------------------------------- module provenance

  private buildProxies() {
    if (this.proxiesBuilt) return;
    this.proxiesBuilt = true;
    const candidates = this.codeFiles(true).filter((p) => /\bexport\b/.test(this.files.get(p) ?? ''));
    // Iterate to a fixpoint so re-exports of re-exports resolve.
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (const file of candidates) {
        const ast = this.ast(file);
        if (!ast) continue;
        const map = this.proxies.get(file) ?? new Map<string, string>();
        const before = map.size;
        traverse(ast, {
          ExportNamedDeclaration: (p) => {
            const node = p.node;
            if (node.source) {
              const src = node.source.value;
              const mod = this.moduleForSource(file, src, '*');
              if (mod) {
                for (const s of node.specifiers) {
                  if (s.type === 'ExportSpecifier') map.set(exportedName(s.exported), mod);
                }
              }
              return;
            }
            const decl = p.get('declaration');
            if (decl.isVariableDeclaration()) {
              for (const d of decl.get('declarations')) {
                const id = d.node.id;
                const init = d.get('init');
                if (id.type === 'Identifier' && init.node) {
                  const mod = this.derivedModule(init as NodePath);
                  if (mod) map.set(id.name, mod);
                }
              }
            }
            for (const s of p.get('specifiers')) {
              if (!s.isExportSpecifier()) continue;
              const local = s.get('local');
              const mod = this.derivedModule(local as NodePath);
              if (mod) map.set(exportedName(s.node.exported), mod);
            }
          },
          ExportDefaultDeclaration: (p) => {
            const decl = p.get('declaration');
            if (decl.isExpression()) {
              const mod = this.derivedModule(decl as NodePath);
              if (mod) map.set('default', mod);
            }
          },
          ExportAllDeclaration: (p) => {
            const mod = this.moduleForSource(file, p.node.source.value, '*');
            if (mod) map.set('*', mod);
          },
        });
        if (map.size > 0) this.proxies.set(file, map);
        if (map.size !== before) changed = true;
      }
      if (!changed) break;
    }
  }

  /** Which npm module does an import source refer to? Follows local re-export modules. */
  private moduleForSource(fromFile: string, source: string, importedName: string): string | null {
    if (!source.startsWith('.')) return source;
    const target = resolveRelative(fromFile, source, this.pathSet);
    if (!target) return null;
    const map = this.proxies.get(target);
    if (!map || map.size === 0) return null;
    if (importedName === '*') return map.values().next().value ?? null;
    return map.get(importedName) ?? map.get('*') ?? null;
  }

  /** If the value of `path` comes from an npm module, return that module's name. */
  derivedModule(path: NodePath, depth = 0): string | null {
    if (depth > MAX_DEPTH || !path?.node) return null;
    this.buildProxies();
    const p = unwrap(path);
    const node = p.node as t.Node;
    switch (node.type) {
      case 'Identifier': {
        const binding = p.scope.getBinding(node.name);
        if (!binding) return null;
        const bp = binding.path;
        if (binding.kind === 'module') {
          const decl = bp.parentPath?.node as t.ImportDeclaration | undefined;
          if (!decl || decl.type !== 'ImportDeclaration') return null;
          const file = this.fileOf(p);
          let imported = '*';
          if (bp.node.type === 'ImportSpecifier') imported = exportedName((bp.node as t.ImportSpecifier).imported);
          else if (bp.node.type === 'ImportDefaultSpecifier') imported = 'default';
          return this.moduleForSource(file, decl.source.value, imported);
        }
        if (bp.isVariableDeclarator()) {
          const init = bp.get('init');
          if (!init.node) return null;
          return this.derivedModule(init as NodePath, depth + 1);
        }
        return null;
      }
      case 'MemberExpression':
      case 'OptionalMemberExpression':
        return this.derivedModule(p.get('object') as NodePath, depth + 1);
      case 'CallExpression':
      case 'OptionalCallExpression': {
        const call = node as t.CallExpression;
        if (call.callee.type === 'Identifier' && call.callee.name === 'require') {
          const arg = call.arguments[0];
          if (arg?.type === 'StringLiteral') return this.moduleForSource(this.fileOf(p), arg.value, '*');
          return null;
        }
        return this.derivedModule(p.get('callee') as NodePath, depth + 1);
      }
      case 'NewExpression':
        return this.derivedModule(p.get('callee') as NodePath, depth + 1);
      default:
        return null;
    }
  }

  private fileOf(p: NodePath): string {
    return this.programFile.get(p.scope.getProgramParent().path.node as t.Node) ?? '';
  }

  // ---------------------------------------------------------------- call discovery

  /** Every `<value from npm module>.method(...)` call in a file. */
  memberCalls(file: string): MemberCall[] {
    const ast = this.ast(file);
    if (!ast) return [];
    const out: MemberCall[] = [];
    const visit = (p: NodePath<t.CallExpression | t.OptionalCallExpression>) => {
      const callee = p.node.callee;
      if (callee.type !== 'MemberExpression' && callee.type !== 'OptionalMemberExpression') return;
      const method = propertyName(callee);
      if (!method) return;
      const mod = this.derivedModule(p.get('callee.object') as NodePath);
      if (!mod) return;
      out.push({ module: mod, method, functionName: enclosingFunctionName(p), path: p, line: p.node.loc?.start.line ?? 0 });
    };
    traverse(ast, {
      CallExpression: visit as any,
      OptionalCallExpression: visit as any,
    });
    return out;
  }

  // ---------------------------------------------------------------- invariant checking

  /** Check an invariant on every matching call in one file. */
  checkFile(file: string, inv: Invariant): CallCheck[] {
    const content = this.files.get(file) ?? '';
    if (!content.includes(inv.target.method)) return [];
    return this.memberCalls(file)
      .filter((c) => c.module === inv.target.module && c.method === inv.target.method)
      .filter((c) => literalFilterMatches(c.path.node, inv))
      .map((c) => {
        const ev = this.evaluate(c.path, inv);
        return {
          file,
          line: c.line,
          column: (c.path.node.loc?.start.column ?? 0) + 1,
          functionName: c.functionName,
          snippet: lineText(content, c.line),
          verdict: ev.status === 'no' ? 'confirmed' : ev.status === 'yes' ? 'cleared' : 'inconclusive',
          reason: ev.reason,
        } satisfies CallCheck;
      });
  }

  /** Check an invariant across the whole repository. */
  checkRepo(inv: Invariant, opts: { includeTests?: boolean; exclude?: Set<string> } = {}): CallCheck[] {
    this.buildProxies();
    const proxyFiles = new Set(this.proxies.keys());
    return this.codeFiles(opts.includeTests)
      .filter((f) => !opts.exclude?.has(f))
      .filter((f) => {
        const c = this.files.get(f) ?? '';
        if (!c.includes(inv.target.method)) return false;
        if (c.includes(inv.target.module)) return true;
        // Files that import a local module which re-exports the target module.
        return [...proxyFiles].some((pf) => importsFile(f, c, pf, this.pathSet));
      })
      .flatMap((f) => this.checkFile(f, inv));
  }

  private evaluate(call: NodePath<t.CallExpression | t.OptionalCallExpression>, inv: Invariant): Eval {
    if (inv.kind === 'required-wrapper') {
      let cur: NodePath | null = call.parentPath;
      while (cur && !cur.isProgram()) {
        if ((cur.isCallExpression() || cur.isOptionalCallExpression()) && calleeName(cur.node.callee) === inv.wrapper) {
          return { status: 'yes', reason: `call runs inside \`${inv.wrapper}()\`` };
        }
        cur = cur.parentPath;
      }
      return { status: 'no', reason: `call is not wrapped in \`${inv.wrapper}()\`` };
    }
    const arg = call.get(`arguments.${inv.argIndex}`) as NodePath;
    return this.hasProperty(arg, inv.property, `${inv.target.method}()`, 0);
  }

  /** Does the value at `path` always carry `prop`? */
  private hasProperty(path: NodePath, prop: string, ctx: string, depth: number): Eval {
    if (!path || !path.node) return { status: 'no', reason: `${ctx} is called without the argument that should carry \`${prop}\`` };
    if (depth > MAX_DEPTH) return { status: 'unknown', reason: 'resolution depth exceeded' };
    const p = unwrap(path);
    const node = p.node as t.Node;
    const code = this.snippetOf(p);
    switch (node.type) {
      case 'ObjectExpression': {
        const unresolved: string[] = [];
        for (const prp of (p as NodePath<t.ObjectExpression>).get('properties')) {
          const n = prp.node;
          if ((n.type === 'ObjectProperty' || n.type === 'ObjectMethod') && keyName(n) === prop) {
            return { status: 'yes', reason: `sets \`${prop}\` inline` };
          }
          if (n.type === 'SpreadElement') {
            const arg = prp.get('argument') as NodePath;
            const r = this.hasProperty(arg, prop, ctx, depth + 1);
            if (r.status === 'yes') return { status: 'yes', reason: `\`${prop}\` comes from spreading \`${this.snippetOf(arg)}\` (${r.reason})` };
            if (r.status === 'unknown') unresolved.push(this.snippetOf(arg));
          }
        }
        if (unresolved.length) return { status: 'unknown', reason: `spreads \`${unresolved.join('`, `')}\`, which could not be resolved` };
        return { status: 'no', reason: `the object passed to ${ctx} has no \`${prop}\`` };
      }
      case 'Identifier': {
        if (node.name === 'undefined') return { status: 'no', reason: `${ctx} receives \`undefined\`` };
        const binding = p.scope.getBinding(node.name);
        if (!binding) return { status: 'unknown', reason: `\`${node.name}\` is not defined in this file` };
        const assignedLater = binding.referencePaths.some((ref) => {
          const parent = ref.parentPath;
          return (
            parent?.isMemberExpression() &&
            parent.node.object === ref.node &&
            propertyName(parent.node) === prop &&
            parent.parentPath?.isAssignmentExpression() &&
            parent.parentPath.node.left === parent.node
          );
        });
        if (assignedLater) return { status: 'yes', reason: `\`${node.name}.${prop}\` is assigned before the call` };
        if (binding.kind === 'param') {
          return this.fromCallers(binding.path, node.name, prop, ctx, depth);
        }
        if (binding.path.isVariableDeclarator()) {
          const init = binding.path.get('init');
          if (!init.node) return { status: 'unknown', reason: `\`${node.name}\` is declared without a value` };
          const r = this.hasProperty(init as NodePath, prop, ctx, depth + 1);
          return { status: r.status, reason: r.status === 'yes' ? `\`${node.name}\` ${r.reason}` : r.reason };
        }
        return { status: 'unknown', reason: `\`${node.name}\` could not be analysed` };
      }
      case 'CallExpression': {
        const returns = this.functionReturns(p.get('callee') as NodePath);
        const name = calleeName((node as t.CallExpression).callee) ?? code;
        if (!returns || returns.length === 0) return { status: 'unknown', reason: `the result of \`${name}()\` could not be analysed` };
        const evals = returns.map((r) => this.hasProperty(r, prop, ctx, depth + 1));
        if (evals.every((e) => e.status === 'yes')) return { status: 'yes', reason: `added by \`${name}()\`` };
        if (evals.some((e) => e.status === 'no')) return { status: 'no', reason: `\`${name}()\` returns an object without \`${prop}\`` };
        return { status: 'unknown', reason: `\`${name}()\` could not be fully analysed` };
      }
      case 'ConditionalExpression':
      case 'LogicalExpression': {
        const branches =
          node.type === 'ConditionalExpression'
            ? [p.get('consequent'), p.get('alternate')]
            : [p.get('left'), p.get('right')];
        const evals = (branches as NodePath[]).map((b) => this.hasProperty(b, prop, ctx, depth + 1));
        if (evals.every((e) => e.status === 'yes')) return { status: 'yes', reason: `every branch sets \`${prop}\`` };
        if (evals.some((e) => e.status === 'no')) return { status: 'no', reason: `one branch passes an object without \`${prop}\`` };
        return { status: 'unknown', reason: `branches of \`${code}\` could not be resolved` };
      }
      case 'NullLiteral':
        return { status: 'no', reason: `${ctx} receives \`null\`` };
      case 'MemberExpression':
      case 'OptionalMemberExpression':
        return { status: 'unknown', reason: `the body is \`${truncate(code)}\`, which is only known at runtime` };
      default:
        return { status: 'unknown', reason: `\`${truncate(code)}\` could not be analysed` };
    }
  }

  /**
   * The value comes from a function parameter: look at what the callers in this repository pass.
   * One level of interprocedural analysis, across files via relative imports.
   */
  private fromCallers(paramPath: NodePath, param: string, prop: string, ctx: string, depth: number): Eval {
    const fn = paramPath.parentPath;
    const fnName = fn?.isFunction() ? functionBindingName(fn) : null;
    const unknown = (why: string): Eval => ({
      status: 'unknown',
      reason: `the body comes from parameter \`${param}\` of \`${fnName ?? enclosingFunctionName(paramPath)}()\`; ${why}`,
    });
    if (!fn || !fn.isFunction() || !fnName) return unknown('its callers could not be found');
    const index = (fn.node.params as t.Node[]).indexOf(paramPath.node as t.Node);
    if (index < 0) return unknown('the parameter is destructured');

    const sites = this.callSites(fn, fnName);
    if (sites.length === 0) return unknown('no caller in this repository');
    const results = sites.map((site) => ({
      site,
      ev: this.hasProperty(site.path.get(`arguments.${index}`) as NodePath, prop, ctx, depth + 1),
    }));
    const bad = results.find((r) => r.ev.status === 'no');
    if (bad) {
      return {
        status: 'no',
        reason: `\`${fnName}()\` gets its body from \`${bad.site.caller}()\` (${bad.site.file}:${bad.site.line}), and ${bad.ev.reason}`,
      };
    }
    if (results.every((r) => r.ev.status === 'yes')) {
      return { status: 'yes', reason: `every caller of \`${fnName}()\` in this repository (${sites.length}) passes \`${prop}\`` };
    }
    const open = results.filter((r) => r.ev.status === 'unknown').length;
    return unknown(`${open} of ${sites.length} caller(s) could not be resolved`);
  }

  /** Calls to a function, in its own file and in files that import it by a relative path. */
  private callSites(fn: NodePath, name: string): { path: NodePath<t.CallExpression>; file: string; line: number; caller: string }[] {
    const out: { path: NodePath<t.CallExpression>; file: string; line: number; caller: string }[] = [];
    const file = this.fileOf(fn);
    const collect = (refs: NodePath[], inFile: string) => {
      for (const ref of refs) {
        const parent = ref.parentPath;
        if (parent?.isCallExpression() && parent.node.callee === ref.node) {
          out.push({ path: parent, file: inFile, line: parent.node.loc?.start.line ?? 0, caller: enclosingFunctionName(parent) });
        }
      }
    };
    const declScope = fn.isFunctionDeclaration() ? fn.parentPath?.scope : fn.parentPath?.isVariableDeclarator() ? fn.parentPath.scope : null;
    const own = declScope?.getBinding(name);
    if (own) collect(own.referencePaths, file);

    for (const other of this.codeFiles(false)) {
      if (other === file) continue;
      const content = this.files.get(other) ?? '';
      if (!content.includes(name) || !importsFile(other, content, file, this.pathSet)) continue;
      const ast = this.ast(other);
      if (!ast) continue;
      traverse(ast, {
        ImportDeclaration: (p) => {
          if (resolveRelative(other, p.node.source.value, this.pathSet) !== file) return;
          for (const s of p.node.specifiers) {
            if (s.type === 'ImportSpecifier' && exportedName(s.imported) === name) {
              const b = p.scope.getBinding(s.local.name);
              if (b) collect(b.referencePaths, other);
            }
          }
        },
      });
    }
    return out;
  }

  /** Return-value expressions of the function a callee refers to (same file or a relative import). */
  private functionReturns(callee: NodePath): NodePath[] | null {
    const c = unwrap(callee);
    if (!c.isIdentifier()) return null;
    const binding = c.scope.getBinding(c.node.name);
    if (!binding) return null;
    let fn: NodePath | null = null;
    if (binding.path.isFunctionDeclaration()) fn = binding.path;
    else if (binding.path.isVariableDeclarator()) {
      const init = binding.path.get('init') as NodePath;
      if (init.isArrowFunctionExpression() || init.isFunctionExpression()) fn = init;
    } else if (binding.kind === 'module') {
      const decl = binding.path.parentPath?.node as t.ImportDeclaration;
      const spec = binding.path.node as t.ImportSpecifier;
      if (decl?.type !== 'ImportDeclaration' || spec.type !== 'ImportSpecifier') return null;
      const target = resolveRelative(this.fileOf(c), decl.source.value, this.pathSet);
      if (!target) return null;
      fn = this.exportedFunction(target, exportedName(spec.imported));
    }
    if (!fn) return null;
    return returnExpressions(fn);
  }

  private exportedFunction(file: string, name: string): NodePath | null {
    const ast = this.ast(file);
    if (!ast) return null;
    let found: NodePath | null = null;
    traverse(ast, {
      FunctionDeclaration: (p) => {
        if (!found && p.node.id?.name === name && p.parentPath.isProgram() === false && p.parentPath.isExportNamedDeclaration()) found = p;
        else if (!found && p.node.id?.name === name && p.parentPath.isProgram()) found = p;
      },
      VariableDeclarator: (p) => {
        if (found || p.node.id.type !== 'Identifier' || p.node.id.name !== name) return;
        const init = p.get('init') as NodePath;
        if (init.isArrowFunctionExpression() || init.isFunctionExpression()) found = init;
      },
    });
    return found;
  }

  private snippetOf(p: NodePath): string {
    const n = p.node as t.Node;
    const file = this.fileOf(p);
    const content = this.files.get(file);
    if (content && n.start != null && n.end != null) return content.slice(n.start, n.end);
    return n.type;
  }
}

// ---------------------------------------------------------------- helpers

function unwrap(p: NodePath): NodePath {
  let cur = p;
  for (let i = 0; i < 10; i++) {
    const n = cur.node as t.Node;
    if (
      n.type === 'TSAsExpression' ||
      n.type === 'TSSatisfiesExpression' ||
      n.type === 'TSNonNullExpression' ||
      n.type === 'TSTypeAssertion' ||
      n.type === 'ParenthesizedExpression'
    ) {
      cur = cur.get('expression') as NodePath;
    } else if (n.type === 'AwaitExpression') {
      cur = cur.get('argument') as NodePath;
    } else break;
  }
  return cur;
}

function exportedName(n: t.Identifier | t.StringLiteral): string {
  return n.type === 'Identifier' ? n.name : n.value;
}

function keyName(n: t.ObjectProperty | t.ObjectMethod): string | null {
  const k = n.key;
  if (!n.computed && k.type === 'Identifier') return k.name;
  if (k.type === 'StringLiteral') return k.value;
  return null;
}

export function propertyName(m: t.MemberExpression | t.OptionalMemberExpression): string | null {
  const prop = m.property;
  if (!m.computed && prop.type === 'Identifier') return prop.name;
  if (prop.type === 'StringLiteral') return prop.value;
  return null;
}

function calleeName(c: t.Node): string | null {
  if (c.type === 'Identifier') return c.name;
  if (c.type === 'MemberExpression' || c.type === 'OptionalMemberExpression') return propertyName(c);
  return null;
}

export function enclosingFunctionName(p: NodePath): string {
  const fn = p.isFunction() ? p : p.getFunctionParent();
  if (!fn) return '<module>';
  const n = fn.node as any;
  if (n.id?.name) return n.id.name;
  if (n.key && (n.key.name || n.key.value)) return n.key.name ?? n.key.value;
  const parent = fn.parentPath;
  if (parent?.isVariableDeclarator() && parent.node.id.type === 'Identifier') return parent.node.id.name;
  if (parent?.isObjectProperty() || parent?.isClassProperty()) {
    const k = (parent.node as any).key;
    if (k?.name || k?.value) return k.name ?? k.value;
  }
  if (parent?.isCallExpression() || parent?.isNewExpression()) {
    // A callback: name it after the function it lives in (e.g. `issueRefund`).
    const outer = fn.parentPath?.getFunctionParent();
    if (outer) return enclosingFunctionName(outer);
    const name = calleeName(parent.node.callee);
    if (name) return `${name}(callback)`;
  }
  return '<anonymous>';
}

/** The name a function is bound to (`function f`, `const f = () => ...`), if any. */
function functionBindingName(fn: NodePath): string | null {
  const n = fn.node as any;
  if (n.id?.name) return n.id.name;
  const parent = fn.parentPath;
  if (parent?.isVariableDeclarator() && parent.node.id.type === 'Identifier') return parent.node.id.name;
  return null;
}

function returnExpressions(fn: NodePath): NodePath[] {
  const n = fn.node as t.Function;
  if (n.type === 'ArrowFunctionExpression' && n.body.type !== 'BlockStatement') {
    return [fn.get('body') as NodePath];
  }
  const out: NodePath[] = [];
  fn.traverse({
    Function(p) {
      p.skip();
    },
    ReturnStatement(p) {
      const arg = p.get('argument') as NodePath;
      if (arg.node) out.push(arg);
    },
  });
  return out;
}

function literalFilterMatches(call: t.CallExpression | t.OptionalCallExpression, inv: Invariant): boolean {
  if (!inv.literalFilter) return true;
  const arg = call.arguments[inv.literalFilter.argIndex];
  if (!arg) return false;
  if (arg.type === 'StringLiteral') return arg.value === inv.literalFilter.value;
  if (arg.type === 'TemplateLiteral' && arg.expressions.length === 0) {
    return arg.quasis.map((q) => q.value.cooked).join('') === inv.literalFilter.value;
  }
  return false;
}

function importsFile(file: string, content: string, target: string, paths: Set<string>): boolean {
  const re = /(?:from\s+|require\(\s*)['"](\.[^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    if (resolveRelative(file, m[1], paths) === target) return true;
  }
  return false;
}

function truncate(s: string, n = 60): string {
  const one = s.replace(/\s+/g, ' ');
  return one.length > n ? one.slice(0, n - 1) + '…' : one;
}
