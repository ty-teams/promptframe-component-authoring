import assert from 'node:assert/strict';
import test from 'node:test';
import {PROMPTFRAME_PUBLIC_STANDARD_POLICY} from '../dist/index.js';
import {hasComponentCssTransition, matchComponentSourceSafety} from '../dist/source-safety-evaluator.js';

test('spatial transition prop names, destructuring and ordinary data pass author checks', () => {
  for (const source of [
    'const {promptFrameSpatialTransition: stageTransition} = props;',
    'const {promptFrameSpatialTransition: handoff} = props;',
    'const {promptFrameSpatialTransition} = props;',
    'const {transition: handoff, transitionDuration} = customRecord;',
    'const transition = structuredInput(); const data = {transition};',
    'const hint = "transition: opacity"; /* transition: color; */',
    'const style = {maxWidth: 100}; <div style={style} />;',
    'const a = b, b = a; <div style={a} />;',
  ]) assert.equal(hasComponentCssTransition('src/SceneTransition.tsx', source), false, source);

  assert.equal(hasComponentCssTransition('src/card.css', 'div { content: "; transition: color"; }'), false);
  assert.equal(hasComponentCssTransition('src/card.css', '/* div {transition: all 1s;} */'), false);
});

test('direct and qualified wall clock calls report the precise author location', () => {
  const rules = PROMPTFRAME_PUBLIC_STANDARD_POLICY.sourceSafetyRules;
  const source = [
    '// Math.random() here is documentation',
    'export function sample(clock) {',
    '  Math.random?.();',
    '  globalThis["Date"].now();',
    '  (self.performance)["now"]();',
    '}',
  ].join('\n');
  const matches = matchComponentSourceSafety('src/helper.ts', source, rules);
  assert.deepEqual(matchComponentSourceSafety('src/helper.TS', source, rules), matches);
  assert.deepEqual(matches, [
    {ruleId: 'component_standard.source.no_math_random', location: {line: 3, column: 3}},
    {ruleId: 'component_standard.source.no_date_now', location: {line: 4, column: 3}},
    {ruleId: 'component_standard.source.no_performance_now', location: {line: 5, column: 3}},
  ]);
});

test('lexical shadows, seeded functions, comments and strings do not block author code', () => {
  const rules = PROMPTFRAME_PUBLIC_STANDARD_POLICY.sourceSafetyRules;
  const source = [
    'import {random} from "remotion";',
    'import {clock as performance} from "./time";',
    'let quoted = "Date.now()";',
    'function sample(Math, clock) { Math.random(); return random(clock.seed); }',
    'function setup(window) { window.Date.now(); }',
    '{ const Date = {now: () => 0}; Date.now(); }',
    'performance.now();',
  ].join('\n');
  assert.deepEqual(matchComponentSourceSafety('src/helper.ts', source, rules), []);
});

test('actual CSS, template declarations and React inline style transition properties are rejected', () => {
  for (const [file, source] of [
    ['src/card.css', '.card { color: red; transition: opacity .2s; }'],
    ['src/card.module.css', '.card {-webkit-transition-duration: 2s;}'],
    ['src/Card.tsx', '<div style={{ transition: "opacity .2s" }} />'],
    ['src/Card.tsx', '<div style={{ ["transitionDuration"]: "2s" }} />'],
    ['src/Card.tsx', 'const style = {transition: "opacity .2s"}; <div style={style} />;'],
    ['src/Card.tsx', 'const styles = { transitionProperty: "color" } satisfies React.CSSProperties;'],
    ['src/Card.tsx', 'const Block = styled.div`color: red; transition: opacity .2s;`;'],
    ['src/Card.tsx', 'const style = css`color: ${displayColor}; transition: opacity .2s;`;'],
  ]) assert.equal(hasComponentCssTransition(file, source), true, source);
});
