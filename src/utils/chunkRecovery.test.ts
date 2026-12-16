import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCacheBustedReloadUrl,
  isChunkLoadError,
} from './chunkRecovery.ts';

test('chunkRecovery: يكتشف أخطاء تحميل الملفات المجزأة بعد النشر الجديد', () => {
  assert.equal(
    isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://mod-weld.vercel.app/assets/OperationsApp-DCfheUUJ.js')),
    true,
  );
  assert.equal(isChunkLoadError('Importing a module script failed.'), true);
  assert.equal(isChunkLoadError('error loading dynamically imported module'), true);
  assert.equal(isChunkLoadError(new Error('ChunkLoadError: Loading chunk 12 failed')), true);
  assert.equal(isChunkLoadError(new Error('Network timeout connecting to Firestore')), false);
});

test('chunkRecovery: يبني رابط تحديث يتجاوز الكاش مع الحفاظ على المسار والهاش', () => {
  const busted = buildCacheBustedReloadUrl('https://mod-weld.vercel.app/admin?tab=1#track-ABC', 123456);
  assert.equal(busted, 'https://mod-weld.vercel.app/admin?tab=1&_sw_r=123456#track-ABC');
});
