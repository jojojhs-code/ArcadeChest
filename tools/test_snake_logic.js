#!/usr/bin/env node
/**
 * Logic tests for Snake (arcade.tsx) + Arena Snake (newgames1.tsx)
 * steering/interpolation helpers. Extracts the marked pure-logic blocks
 * from the real source files, transpiles them with the project's
 * TypeScript, and asserts behaviour — so the tests always run against
 * the shipped code, not a copy.
 *
 * Run: node tools/test_snake_logic.js
 */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const root = path.join(__dirname, '..');

function extract(file, startMark, endMark, prelude) {
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  const a = src.indexOf(startMark);
  const b = src.indexOf(endMark);
  if (a < 0 || b < 0 || b <= a) throw new Error(`markers not found in ${file}`);
  const block = src.slice(a + startMark.length, b);
  const js = ts.transpileModule(prelude + block, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', js)(mod, mod.exports);
  return mod.exports;
}

const snake = extract(
  'src/games/arcade.tsx', '// snake-logic:start', '// snake-logic:end',
  "const OPPOSITE = { up: 'down', down: 'up', left: 'right', right: 'left' };\n",
);
const arena = extract(
  'src/games/newgames1.tsx', '// arena-logic:start', '// arena-logic:end', '',
);

let failures = 0;
function eq(actual, expected, label) {
  const a = JSON.stringify(actual); const e = JSON.stringify(expected);
  if (a !== e) { failures++; console.error(`FAIL ${label}: got ${a}, want ${e}`); }
  else console.log(`ok   ${label}`);
}
function near(actual, expected, label, eps = 1e-9) {
  if (Math.abs(actual - expected) > eps) { failures++; console.error(`FAIL ${label}: got ${actual}, want ${expected}`); }
  else console.log(`ok   ${label}`);
}

/* ---- Snake direction queue ---- */
eq(snake.queueSnakeDir([], 'right', 'up'), ['up'], 'queue: first turn buffered');
eq(snake.queueSnakeDir([], 'right', 'left'), [], 'queue: 180 rejected');
eq(snake.queueSnakeDir([], 'right', 'right'), [], 'queue: same dir dropped');
eq(snake.queueSnakeDir(['up'], 'right', 'left'), ['up', 'left'], 'queue: chained corner turns');
eq(snake.queueSnakeDir(['up'], 'right', 'down'), ['up'], 'queue: opposite of buffered rejected');
eq(snake.queueSnakeDir(['up', 'left', 'down'], 'right', 'right'), ['up', 'left', 'down'], 'queue: capped at 3');

/* ---- Snake swipe direction ---- */
eq(snake.swipeDir(9, 0, 10), null, 'swipe: below threshold');
eq(snake.swipeDir(10, 3, 10), 'right', 'swipe: dominant x');
eq(snake.swipeDir(-4, -20, 10), 'up', 'swipe: dominant y');
eq(snake.swipeDir(0, 15, 10), 'down', 'swipe: down');

/* ---- Snake interpolation: monotonic, no back-jump, growth ---- */
{
  const prev = [{ x: 8, y: 8 }, { x: 7, y: 8 }, { x: 6, y: 8 }];
  const curr = [{ x: 8, y: 7 }, { x: 8, y: 8 }, { x: 7, y: 8 }]; // turned up
  eq(snake.interpSnakePts(prev, curr, 0), prev, 'interp: alpha 0 = prev');
  eq(snake.interpSnakePts(prev, curr, 1), curr, 'interp: alpha 1 = curr');
  eq(snake.interpSnakePts(prev, curr, 2), curr, 'interp: alpha clamped');
  let last = -Infinity; let monotonic = true;
  for (let a = 0; a <= 1.0001; a += 0.05) {
    const head = snake.interpSnakePts(prev, curr, a)[0];
    const progress = (head.x - 8) + (8 - head.y); // distance along path
    if (progress < last - 1e-9) monotonic = false;
    last = progress;
  }
  eq(monotonic, true, 'interp: head progress monotonic in alpha (no flash/back-jump)');
  const grown = snake.interpSnakePts(prev, [...curr, { x: 6, y: 8 }], 0.5);
  eq(grown[3], { x: 6, y: 8 }, 'interp: grown tail emerges from old tail cell');
}

/* ---- Arena joystick ---- */
eq(arena.joySteer(5, 5), null, 'joy: dead zone');
near(arena.joySteer(30, 0).angle, 0, 'joy: right = 0 rad');
near(arena.joySteer(0, -30).angle, -Math.PI / 2, 'joy: up = -PI/2');
near(arena.joySteer(-30, 30).angle, (3 * Math.PI) / 4, 'joy: down-left diagonal');
eq(arena.joySteer(30, 0).boost, false, 'joy: normal push no boost');
eq(arena.joySteer(60, 0).boost, true, 'joy: far push boosts');
eq(arena.joySteer(54, 0).boost, false, 'joy: boost threshold exclusive');

/* ---- Arena angle lerp wraps the short way ---- */
near(arena.lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5), Math.PI, 'lerpAngle: wraps through PI', 1e-9);
near(arena.lerpAngle(0, Math.PI / 2, 0.5), Math.PI / 4, 'lerpAngle: midpoint');
near(arena.lerpAngle(1, 2, 5), 2, 'lerpAngle: t clamped');

/* ---- Arena point interpolation ---- */
eq(arena.interpArenaPts([{ x: 0, y: 0 }], [{ x: 10, y: -4 }], 0.25),
  [{ x: 2.5, y: -1 }], 'arena interp: quarter step');
eq(arena.interpArenaPts([{ x: 0, y: 0 }, { x: -10, y: 0 }],
  [{ x: 10, y: 0 }, { x: 0, y: 0 }, { x: -10, y: 0 }], 0)[2],
  { x: -10, y: 0 }, 'arena interp: new tail starts at old tail');

if (failures) { console.error(`\n${failures} failure(s)`); process.exit(1); }
console.log('\nAll snake logic tests passed.');
