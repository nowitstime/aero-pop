import test from 'node:test';
import assert from 'node:assert/strict';
import { getInstallHint } from './installHint';

const hint = (userAgent: string, maxTouchPoints = 0) => getInstallHint({ userAgent, maxTouchPoints });

test('install hint matches the browser', () => {
  const macSafari =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  assert.match(
    hint(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      5
    ),
    /Add to Home Screen/
  );
  assert.match(hint(macSafari, 5), /Add to Home Screen/, 'iPad posing as a Mac');
  assert.match(hint(macSafari), /Add to Dock/);
  assert.match(
    hint(
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
      5
    ),
    /browser menu/
  );
  assert.match(
    hint(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
    ),
    /address bar/
  );
  assert.match(
    hint('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'),
    /Chrome or Edge/
  );
});
