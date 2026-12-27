import { expect, it } from 'vitest';
import { likelyPlatform } from '../../src/web/chat/utils/likely-platform.js';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const WINDOWS_PHONE = 'Mozilla/5.0 (Windows Phone 10.0; Android 6.0.1; Microsoft; Lumia 950) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/52.0.2743.116 Mobile Safari/537.36 Edge/15.15063';

it.each([
  ['iPhone', IPHONE, 'iPhone', 5, 'ios'],
  ['Safari on a Mac', MAC_SAFARI, 'MacIntel', 0, 'desktop'],
  ['Android', ANDROID, 'Linux armv81', 5, 'android'],
  ['Firefox on Android', 'Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0', 'Linux aarch64', 5, 'android'],
  ['Windows with a touch screen', WINDOWS, 'Win32', 10, 'desktop'],
  ['Linux', LINUX, 'Linux x86_64', 0, 'desktop'],
  ['a Mac with touch, which can be an iPad', MAC_SAFARI, 'MacIntel', 5, 'unknown'],
  ['Linux with touch, which can be Android', LINUX, 'Linux armv81', 5, 'unknown'],
  ['a test browser on a Mac posing as an iPhone', IPHONE, 'MacIntel', 0, 'unknown'],
  ['a test browser on a Mac posing as Android', ANDROID, 'MacIntel', 1, 'unknown'],
  ['a browser it has no rule for', WINDOWS_PHONE, 'Win32', 5, 'unknown'],
  ['nothing to go on', '', '', 0, 'unknown'],
] as const)('%s', (_name, userAgent, platform, maxTouchPoints, expected) => {
  expect(likelyPlatform({ userAgent, platform, maxTouchPoints })).toBe(expected);
});
