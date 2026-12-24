// The components, compiled from their .vue files and rendered on the server: the markup an app gets, with the ids and
// accessible names AppProbe and a screen reader read, and every control marked for keyboard and gamepad navigation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { DEFAULT_ACTIONS } from '@vrmxg/input';
import { hudModel, dialogueModel, GameSettings, memorySettingsStore } from '../src/index.js';
import { loadSFC, render } from './sfc.mjs';

const src = (f) => path.join(import.meta.dirname, '../src', f);
const view = { scene: 'counter.vrmxs', step: 120, counters: { score: 10, served: 0 }, labels: { score: 'Score', served: 'Served' }, timers: { clock: { limit: true, leftSteps: 500, elapsedSteps: 700, running: true, done: false, declared: true, label: 'Until closing' } }, objectives: [], goal: { key: 'serve', text: 'Bring the order to the table' }, outcome: null };
const hud = hudModel(view, { prompts: [{ actor: 'mira', item: 'key', verb: 'take', prompt: 'Take' }], names: () => 'Brass key', bindings: structuredClone(DEFAULT_ACTIONS), carrying: [{ id: 'coin', name: 'Coin' }], notices: [{ id: 'n1', text: 'Saved' }] });
const asking = dialogueModel({ node: 'order', title: null, index: 0, line: null, speaker: 'hana', name: 'Hana', text: 'What can I get you?', clip: null, phase: 'choice', since: 0, duration: 2, skippable: true, choices: [{ id: 'latte', text: 'A latte, please.' }, { id: 'tea', text: 'Just tea.' }] });
// the text an element says, as a screen reader gets it: its content with the tags taken out (nothing is aria-hidden)
const textOf = (html, id) => {
  const start = html.indexOf(`id="${id}"`);
  if (start < 0) return null;
  const open = html.lastIndexOf('<', start), tag = /^<(\w+)/.exec(html.slice(open))[1];
  let depth = 0, i = open;
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g'); re.lastIndex = open;
  for (let m; (m = re.exec(html));) { depth += m[1] ? -1 : 1; if (depth === 0) { i = m.index; break; } }
  return html.slice(html.indexOf('>', open) + 1, i).replace(/<!--[^]*?-->/g, '').replace(/<[^>]+>/g, '').replace(/&#39;/g, '\'').replace(/&amp;/g, '&');
};
const controls = (html) => [...html.matchAll(/<(button|input)\b[^>]*>/g)].map((m) => m[0]);

test('the HUD: every readout is text that says its value whole, nothing hidden from a screen reader', async () => {
  const Hud = await loadSFC(src('Hud.vue'));
  const html = await render(Hud, { model: hud });
  assert.equal(textOf(html, 'hud-goal'), 'Goal: Bring the order to the table');
  assert.equal(textOf(html, 'hud-score'), 'Score 10');
  assert.equal(textOf(html, 'hud-counter-served'), 'Served 0');
  assert.match(html, /id="hud-timer-clock"[^>]*role="timer"/);
  assert.equal(textOf(html, 'hud-timer-clock'), 'Until closing 0:09, hurry');
  assert.match(html, /id="hud-carrying"[^>]*aria-label="Carrying: Coin"/);
  assert.equal(textOf(html, 'hud-prompt'), 'Press E or Gamepad X to Take Brass key', 'the prompt says the whole sentence');
  assert.equal(textOf(html, 'hud-prompt'), hud.prompt.label);
  assert.match(html, /<kbd[^>]*>E<\/kbd>/);
  assert.match(html, /id="hud-notice-n1"[^>]*>Saved</);
  const two = hudModel(view, { prompts: [{ actor: 'mira', item: 'torch', verb: 'take', prompt: 'Take', more: [{ verb: 'use', prompt: 'Light it' }] }], names: () => 'Torch', bindings: structuredClone(DEFAULT_ACTIONS) });
  assert.equal(textOf(await render(Hud, { model: two }), 'hud-prompt'), 'Press E or Gamepad X to Take Torch, Q or Gamepad B for Light it', 'and what else the item offers');
  assert.equal(two.prompt.label, 'Press E or Gamepad X to Take Torch, Q or Gamepad B for Light it');
  assert.match(html, /aria-live="polite"><p id="hud-prompt"/, 'the prompt is visible text in a polite live region');
  assert.doesNotMatch(html, /aria-hidden/);
  assert.doesNotMatch(html, /<p [^>]*aria-label/, 'no names on paragraphs (ARIA doesn\'t allow them there)');
  assert.deepEqual(controls(html), [], 'the HUD has no controls');
  const won = await render(Hud, { model: { ...hud, outcome: 'won', prompt: null } });
  assert.match(won, /id="hud-outcome"[^>]*>You won</);
  assert.doesNotMatch(won, /id="hud-prompt"/);
});

test('the dialogue box: the speaker and line, numbered choices as buttons with which-of-how-many names', async () => {
  const Box = await loadSFC(src('DialogueBox.vue'));
  const html = await render(Box, { model: asking });
  assert.match(html, /id="dialogue"[^>]*role="dialog"[^>]*aria-label="Conversation with Hana"/);
  assert.equal(textOf(html, 'dialogue-line'), 'Hana: What can I get you?', 'the line is text, the speaker first');
  assert.doesNotMatch(html, /aria-live/, 'the box comes and goes: the overlay\'s own region, mounted all along, announces the line');
  assert.doesNotMatch(html, /<p [^>]*aria-(label|hidden)/);
  assert.match(html, /id="dialogue-choice-latte"[^>]*data-nav[^>]*aria-label="Choice 1 of 2: A latte, please."/);
  assert.match(html, /id="dialogue-choice-tea"[^>]*aria-label="Choice 2 of 2: Just tea."/);
  assert.doesNotMatch(html, /dialogue-continue/);
  const line = await render(Box, { model: dialogueModel({ node: 'o', index: 0, line: null, speaker: 'hana', name: 'Hana', text: 'Good morning there', phase: 'line', skippable: true, choices: [] }, [{ actor: 'hana', words: ['Good', 'morning', 'there'], spoken: 1 }]) });
  assert.match(line, /id="dialogue-continue"[^>]*data-nav[^>]*aria-label="Continue"/);
  assert.match(line, /<span class="said">Good <\/span><span class="unsaid">morning <\/span><span class="unsaid">there<\/span>/, 'words appear as they are said, with the spaces between them');
  assert.equal(textOf(line, 'dialogue-line'), 'Hana: Good morning there', 'the whole line is there for a screen reader, said or not');
});

test('the root overlay draws the HUD, captions and the dialogue from one model', async () => {
  const Overlay = await loadSFC(src('GameOverlay.vue'));
  const html = await render(Overlay, { flow: {}, model: { hud, dialogue: asking, captions: [{ actor: 'guest', name: 'Guest', text: 'Hello?', label: 'Guest: Hello?' }], holding: true } });
  assert.match(html, /class="gu-overlay"[^>]*role="region"[^>]*aria-label="Game"/);
  for (const id of ['hud-goal', 'hud-prompt', 'dialogue', 'dialogue-choice-latte', 'captions', 'caption-guest']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /<p id="dialogue-live" class="gu-sr" aria-live="polite">Hana: What can I get you\?<\/p>/, 'the line goes into the overlay\'s live region');
  const empty = await render(Overlay, { flow: {} });
  assert.match(empty, /aria-label="Game status"/, 'renders with nothing to show yet');
  assert.match(empty, /<p id="dialogue-live" class="gu-sr" aria-live="polite"><\/p>/, 'the live region is there, empty, before any conversation');
  assert.match(empty, /id="captions"[^>]*aria-live="polite"/, 'and so is the captions\' list');
});

test('the settings controls: a slider and a mute button per bus; a key and a button slot per action; all navigable', async () => {
  const settings = await new GameSettings({ store: memorySettingsStore({ volumes: { music: { volume: 0.4 } } }) }).load();
  const Volume = await loadSFC(src('VolumeControls.vue'));
  const vol = await render(Volume, { settings });
  assert.match(vol, /aria-label="Volume"/);
  assert.match(vol, /id="volume-music"[^>]*type="range"[^>]*value="40"[^>]*aria-label="Music volume"[^>]*aria-valuetext="40 percent"/);
  assert.match(vol, /id="mute-voice"[^>]*aria-pressed="false"[^>]*aria-label="Mute Voices"/);
  assert.equal(controls(vol).length, 10);
  assert.ok(controls(vol).every((c) => /data-nav/.test(c)), 'every control is reachable from the keyboard and a gamepad');
  const Rebind = await loadSFC(src('RebindList.vue'));
  const input = { bindings: () => structuredClone(DEFAULT_ACTIONS), peek: () => ({ gamepad: null }) };
  const reb = await render(Rebind, { input, settings, hide: ['look_x', 'look_y', 'zoom'] });
  assert.match(reb, /aria-label="Controls"/);
  assert.match(reb, /id="rebind-jump-keyboard"[^>]*aria-label="Jump, keyboard: Space. Change"/);
  assert.match(reb, /id="rebind-jump-gamepad"[^>]*aria-label="Jump, gamepad: Gamepad A. Change"/);
  assert.match(reb, /id="rebind-move_x\+-keyboard"[^>]*aria-label="Move right, keyboard: D, Right. Change"/);
  assert.match(reb, /id="rebind-reset"/);
  assert.doesNotMatch(reb, /rebind-zoom/);
  assert.ok(controls(reb).every((c) => /data-nav/.test(c)));
});
