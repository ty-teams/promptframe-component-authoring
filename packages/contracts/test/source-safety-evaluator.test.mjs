import assert from 'node:assert/strict';
import test from 'node:test';
import {hasComponentCssTransition} from '../dist/source-safety-evaluator.js';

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
