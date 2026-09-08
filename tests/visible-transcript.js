import {VisibleTranscript} from '../app/visible-transcript.js';
function assert(actual, expected) { if (actual !== expected) throw new Error(`${actual} != ${expected}`); }
const view = new VisibleTranscript();
assert(view.update('Hello everyone'), 'Hello everyone');
view.clear();
assert(view.update('Hello everyone.'), '');
assert(view.update('Hello everyone. New words'), 'New words');
assert(view.update('Hello to everyone. New words here'), ''); // Ambiguous rewrite stays cleared.
assert(view.update('Hello to everyone. New words here today'), 'today');
view.clear();
assert(view.update('Hello to everyone. New words here today again'), 'again');
view.reset();
assert(view.update('New recording'), 'New recording');
view.clear();
assert(view.update('New recording 🎤'), '🎤');
print('PASS: clear boundary, append, punctuation, corrections, repeated clear and new session');
