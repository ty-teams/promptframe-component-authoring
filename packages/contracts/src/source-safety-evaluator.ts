import ts from 'typescript';

const declaration = /(?:^|[;{])\s*(?:-(?:webkit|moz|o)-)?transition(?:-delay|-duration|-property|-timing-function|-behavior)?\s*:/iu;
const cssProperty = /^(?:[Ww]ebkit|Moz|O)?[Tt]ransition(?:Delay|Duration|Property|TimingFunction|Behavior)?$|^(?:-(?:webkit|moz|o)-)?transition(?:-delay|-duration|-property|-timing-function|-behavior)?$/u;

function cssContainsTransition(source: string): boolean {
  const withoutLiterals = source.replace(/\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gu, ' ');
  return declaration.test(withoutLiterals);
}

function expressionValue(input: ts.Expression): ts.Expression {
  let value = input;
  while (ts.isParenthesizedExpression(value) || ts.isAsExpression(value) || ts.isSatisfiesExpression(value)
    || ts.isTypeAssertionExpression(value) || ts.isNonNullExpression(value)) value = value.expression;
  return value;
}

function isCssTag(tag: ts.Expression): boolean {
  return ts.isIdentifier(tag) && tag.text === 'css'
    || ts.isPropertyAccessExpression(tag) && ts.isIdentifier(tag.expression) && tag.expression.text === 'styled'
    || ts.isCallExpression(tag) && ts.isIdentifier(tag.expression) && tag.expression.text === 'styled';
}

function propertyName(property: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(property) || ts.isStringLiteral(property)) return property.text;
  if (ts.isComputedPropertyName(property) && ts.isStringLiteral(property.expression)) return property.expression.text;
}

function styleContainsTransition(styles: ts.Expression, bindings: ReadonlyMap<string, ts.Expression | null>,
  seen = new Set<string>()): boolean {
  const expression = expressionValue(styles);
  if (ts.isStringLiteralLike(expression)) return cssContainsTransition(expression.text);
  if (ts.isIdentifier(expression)) {
    const value = bindings.get(expression.text);
    if (!value || seen.has(expression.text)) return false;
    return styleContainsTransition(value, bindings, new Set([...seen, expression.text]));
  }
  return ts.isObjectLiteralExpression(expression) && expression.properties.some(property => {
    if (ts.isSpreadAssignment(property)) return styleContainsTransition(property.expression, bindings, seen);
    const name = property.name && propertyName(property.name);
    return name !== undefined && cssProperty.test(name);
  });
}

/** Match rendered CSS declarations and React style values. TS binding patterns,
 * types, source prop names, strings and comments are unrelated to styling. */
export function hasComponentCssTransition(file: string, source: string): boolean {
  if (/\.css$/iu.test(file)) return cssContainsTransition(source);
  if (!/\.[mc]?[jt]sx?$/iu.test(file)) return false;
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const bindings = new Map<string, ts.Expression | null>();
  function collectBindings(node: ts.Node): void {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const name = node.name.text;
      bindings.set(name, bindings.has(name) ? null : node.initializer ?? null);
    }
    ts.forEachChild(node, collectBindings);
  }
  collectBindings(parsed);
  function visit(node: ts.Node): boolean {
    if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name) && node.name.text === 'style' && node.initializer) {
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (value && styleContainsTransition(value, bindings)) return true;
    }
    if (ts.isTaggedTemplateExpression(node) && isCssTag(node.tag)) {
      const template = node.template;
      const body = ts.isNoSubstitutionTemplateLiteral(template) ? template.text
        : [template.head.text, ...template.templateSpans.map(span => span.literal.text)].join(' ');
      if (cssContainsTransition(body)) return true;
    }
    if (ts.isVariableDeclaration(node) && node.initializer && node.type
      && /^(?:React\.)?CSSProperties$/u.test(node.type.getText(parsed))
      && styleContainsTransition(node.initializer, bindings)) return true;
    if (ts.isSatisfiesExpression(node) && /^(?:React\.)?CSSProperties$/u.test(node.type.getText(parsed))
      && styleContainsTransition(node.expression, bindings)) return true;
    return ts.forEachChild(node, visit) ?? false;
  }
  return visit(parsed);
}

const clockRules = new Map([
  ['Math.random', 'component_standard.source.no_math_random'],
  ['Date.now', 'component_standard.source.no_date_now'],
  ['performance.now', 'component_standard.source.no_performance_now'],
]);
const clockRuleIds = new Set(clockRules.values());
const globalQualifiers = new Set(['globalThis', 'window', 'self', 'global']);
type SourceLocation = {line: number; column: number};

function memberAccess(expression: ts.Expression) {
  const value = expressionValue(expression);
  if (ts.isPropertyAccessExpression(value)) return {receiver: value.expression, name: value.name.text};
  if (ts.isElementAccessExpression(value)) {
    const key = expressionValue(value.argumentExpression);
    if (ts.isStringLiteralLike(key)) return {receiver: value.expression, name: key.text};
  }
}

function isTypeOnlyImport(declaration: ts.Declaration): boolean {
  if (ts.isImportSpecifier(declaration)) return declaration.isTypeOnly || declaration.parent.parent.isTypeOnly;
  if (ts.isNamespaceImport(declaration)) return declaration.parent.isTypeOnly;
  return (ts.isImportClause(declaration) || ts.isImportEqualsDeclaration(declaration)) && declaration.isTypeOnly;
}

function sourceClockLocations(file: string, source: string): Map<string, SourceLocation> {
  const locations = new Map<string, SourceLocation>();
  const extension = file.match(/\.[mc]?[jt]sx?$/iu)?.[0].toLowerCase();
  if (!extension) return locations;
  const virtualPath = '/component-source' + extension;
  const parsed = ts.createSourceFile(virtualPath, source, ts.ScriptTarget.Latest, true);
  const candidates: Array<{call: ts.CallExpression; root: ts.Identifier; ruleId: string}> = [];
  function inspect(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const method = memberAccess(node.expression);
      if (method) {
        const receiver = expressionValue(method.receiver);
        const qualifier = memberAccess(receiver);
        const root = qualifier ? expressionValue(qualifier.receiver) : receiver;
        if (ts.isIdentifier(root) && (!qualifier || globalQualifiers.has(root.text))) {
          const ruleId = clockRules.get((qualifier?.name ?? root.text) + '.' + method.name);
          if (ruleId) candidates.push({call: node, root, ruleId});
        }
      }
    }
    ts.forEachChild(node, inspect);
  }
  inspect(parsed);
  if (candidates.length === 0) return locations;

  // Bind just the author's file. The checker resolves lexical shadows and
  // imports without reading a dependency or the machine's global declarations.
  const options: ts.CompilerOptions = {allowJs: true, noLib: true, noResolve: true, types: []};
  const host = ts.createCompilerHost(options);
  const checker = ts.createProgram([virtualPath], options, {
    ...host,
    getSourceFile: name => name === virtualPath ? parsed : undefined,
    fileExists: name => name === virtualPath,
    readFile: name => name === virtualPath ? source : undefined,
  }).getTypeChecker();
  for (const {call, root, ruleId} of candidates) {
    if (locations.has(ruleId)) continue;
    const symbol = checker.getSymbolAtLocation(root);
    const local = symbol && (
      (symbol.flags & ts.SymbolFlags.Value) !== 0 && symbol.valueDeclaration
      || (symbol.flags & ts.SymbolFlags.Alias) !== 0
        && symbol.declarations?.some(declaration => !isTypeOnlyImport(declaration))
    );
    if (local) continue;
    const {line, character} = parsed.getLineAndCharacterOfPosition(call.getStart(parsed));
    locations.set(ruleId, {line: line + 1, column: character + 1});
  }
  return locations;
}

/** Check the same declared source rules in the CLI and server-side admission. */
export function matchComponentSourceSafety(
  file: string,
  source: string,
  rules: readonly {id: string; pattern: string}[],
): Array<{ruleId: string; location?: SourceLocation}> {
  const clocks = rules.some(rule => clockRuleIds.has(rule.id)) ? sourceClockLocations(file, source) : new Map();
  const matches: Array<{ruleId: string; location?: SourceLocation}> = [];
  for (const {id, pattern} of rules) {
    if (clockRuleIds.has(id)) {
      const location = clocks.get(id);
      if (location) matches.push({ruleId: id, location});
      continue;
    }
    const match = id === 'component_standard.source.no_css_transition'
      ? hasComponentCssTransition(file, source)
      : new RegExp(pattern,
        id === 'component_standard.source.no_native_img' || id === 'component_standard.source.no_native_video' ? '' : 'i').test(source);
    if (match) matches.push({ruleId: id});
  }
  return matches;
}
