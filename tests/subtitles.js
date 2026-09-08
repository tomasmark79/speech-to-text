// SPDX-License-Identifier: GPL-3.0-or-later
import {nextSubtitle, SubtitlePlayer} from '../app/subtitle-protocol.js';
const assert = (value, message) => { if (!value) throw new Error(message); };
const player = new SubtitlePlayer();
player.update('  Ahoj\n světe.  Další věta.', 0);
assert(player.tick(200) === '', 'Wait for recognition to settle');
assert(player.tick(300) === 'Ahoj světe.', 'Prefer sentence boundary');
assert(player.tick(1500) === 'Ahoj světe.', 'Allow reading time');
assert(player.tick(2100) === 'Další věta.', 'Replace instead of accumulating');
assert(player.tick(9000) === 'Další věta.', 'Keep final cue without replay');
player.update('', 9100);
assert(player.tick(9200) === '', 'Clear immediately');

const paragraph = 'Toto je delší souvislý text bez interpunkce který potřebujeme rozdělit na čitelné titulky a zobrazit postupně bez ztracených nebo opakovaných slov';
let cursor = 0;
const pages = [];
while (cursor < paragraph.length) {
    const cue = nextSubtitle(paragraph, cursor);
    assert(cue.end > cursor, 'Always advance');
    assert(cue.text.split('\n').length <= 2, 'At most two lines');
    assert(cue.text.split('\n').every(line => Array.from(line).length <= 38), 'Bound line lengths');
    pages.push(cue.text);
    cursor = cue.end;
}
assert(pages.join(' ').replace(/\s+/gu, ' ') === paragraph, 'Read every word exactly once');
const unicode = '😀'.repeat(200);
cursor = 0;
let recovered = '';
while (cursor < unicode.length) {
    const cue = nextSubtitle(unicode, cursor);
    recovered += cue.text.replace(/\n/gu, '');
    cursor = cue.end;
}
assert(recovered === unicode, 'Preserve Unicode and split long tokens');

player.seekLatest('Staré věty. Další historie. Aktuální věta.', 0);
assert(player.tick(600) === 'Aktuální věta.', 'Enabling or switching starts at current speech');
player.reset();
player.update('Hello', 0);
assert(player.tick(600) === 'Hello', 'Show unfinished speech after a pause');
player.update('Hello world and more words', 700);
assert(player.tick(1200) === 'Hello', 'Freeze displayed cue while more speech arrives');
assert(player.tick(2400) === 'world and more words', 'Advance after reading interval');

player.reset();
player.update('I like cats.', 0);
player.tick(300);
player.update('I like dogs.', 400);
assert(player.tick(700) === 'I like dogs.', 'Correct active cue without replaying history');
player.update('I like dogs. Next sentence.', 800);
assert(player.tick(2500) === 'Next sentence.', 'Continue after corrected cue');
player.update('We really like dogs. Next sentence. Final.', 2600);
assert(player.tick(4300) === 'Final.', 'Correction in read history does not replay it');

player.reset();
player.update('hel', 0);
player.tick(600);
player.update('hello', 700);
assert(player.tick(1300) === 'hello', 'Word extension corrects current cue');
player.update('hello.', 1400);
assert(player.tick(1700) === 'hello.', 'Punctuation belongs to current cue');

player.reset();
for (let i = 0; i <= 15; i++) {
    player.update('word '.repeat(i + 1), i * 100);
    player.tick(i * 100);
}
assert(player.text.length > 0, 'Continuous streaming cannot postpone captions indefinitely');
for (const speed of [0.5, 1, 1.25, 2]) {
    player.reset();
    player.update('První věta. Druhá věta. Třetí věta.', 0);
    assert(player.tick(299, speed) === '', 'Speed preserves recognition settling');
    assert(player.tick(300, speed) === 'První věta.', 'Same first cue at every speed');
    const deadline = 300 + player.hold / speed;
    assert(player.tick(deadline - 1, speed) === 'První věta.', 'Proportional reading duration');
    assert(player.tick(deadline, speed) === 'Druhá věta.', 'No skipped cue when catching up');
    assert(player.tick(deadline + player.hold / speed, speed) === 'Třetí věta.', 'Keep queue order');
}
player.reset();
player.update('První věta. Druhá věta. Třetí věta.', 0);
player.tick(300);
assert(player.tick(1200) === 'První věta.', 'Original timing before slider change');
assert(player.tick(1200, 2) === 'Druhá věta.', 'Speed change applies to current cue immediately');
assert(player.tick(2200, 1) === 'Druhá věta.', 'Returning to normal preserves the current cue');
assert(player.tick(3000, 1) === 'Třetí věta.', 'Queue survives speed changes');
player.reset();
player.update(paragraph, 0);
player.tick(300);
assert(player.hold > 1800, 'Long cue has longer base reading time');
const longDeadline = 300 + player.hold / 1.25;
const firstPage = player.text;
assert(player.tick(longDeadline - 1, 1.25) === firstPage, 'Scale long cues proportionally too');
assert(player.tick(longDeadline, 1.25) !== firstPage, 'Advance long cue at scaled deadline');
print('PASS: two-line pages, proportional speed, live speed changes, corrections and Unicode');
