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
    || ts.isNonNullExpression(value)) value = value.expression;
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
