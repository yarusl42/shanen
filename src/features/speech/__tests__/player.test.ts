import { createAudioPlayer } from 'expo-audio';

import { canOpen, play, stop } from '../player';

type Listener = (status: object) => void;

function makePlayer() {
  const calls: string[] = [];
  const player = {
    calls,
    emit: (_status: object) => {},
    isLoaded: false,
    duration: 0,
    addListener: (_name: string, listener: Listener) => void (player.emit = listener),
    play: () => void calls.push('play'),
    pause: () => void calls.push('pause'),
    remove: () => void calls.push('remove'),
    release: () => void calls.push('release'),
  };
  return player;
}

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(),
  setAudioModeAsync: jest.fn(async () => {}),
}));

const next = () => {
  const player = makePlayer();
  jest.mocked(createAudioPlayer).mockReturnValueOnce(player as never);
  return player;
};

it('silences and frees one recording before the next starts', () => {
  const first = next();
  const states: string[] = [];
  play('a', (state) => states.push(state));
  const second = next();
  play('b', () => {});
  expect(first.calls).toEqual(['play', 'pause', 'remove', 'release']);
  expect(second.calls).toEqual(['play']);
  expect(states).toEqual(['playing', 'idle']);
  first.emit({ didJustFinish: true }); // A late event of the old one changes nothing.
  expect(second.calls).toEqual(['play']);
  stop();
  expect(second.calls).toEqual(['play', 'pause', 'remove', 'release']);
});

it('stops only its own recording', () => {
  const player = next();
  play('a', () => {});
  stop(() => {});
  expect(player.calls).toEqual(['play']);
  stop();
});

it('reports a recording that cannot be played', () => {
  const player = next();
  const states: string[] = [];
  play('a', (state) => states.push(state));
  player.emit({ error: 'broken' });
  expect(states).toEqual(['playing', 'failed']);
  expect(player.calls).toContain('release');
});

it('opens a file without a sound, and frees the player once', async () => {
  const player = next();
  const result = canOpen('a');
  player.emit({ isLoaded: true, duration: 1 });
  player.emit({ isLoaded: true, duration: 1 });
  expect(await result).toBe(true);
  expect(player.calls).toEqual(['pause', 'remove', 'release']);
  const damaged = next();
  const refused = canOpen('b');
  damaged.emit({ error: 'broken' });
  expect(await refused).toBe(false);
});
