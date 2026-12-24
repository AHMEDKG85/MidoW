import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkImageIds,
  collectMissingImageIds,
  mergeInvImages,
  resolveModelDisplayImageUrl,
} from './imageSync';

test('collectMissingImageIds prioritizes active models/variants and skips loaded, attempted, and empty IDs', () => {
  const missing = collectMissingImageIds({
    models: [
      { imageId: 'img_loaded', status: 'active' },
      { imageId: 'img_active_m1', status: 'active' },
      { imageId: 'img_trashed_m1', status: 'trashed' },
      { imageId: '   ', status: 'active' },
      { imageId: 'img_attempted', status: 'active' },
      { imageId: undefined, status: 'active' },
    ],
    variants: [
      { imageId: 'img_active_v1', status: 'active' },
      { imageId: 'img_active_m1', status: 'active' },
      { imageId: 'img_trashed_v1', status: 'trashed' },
      { imageId: 'x'.repeat(65), status: 'active' },
    ],
    loadedImageIds: new Set(['img_loaded']),
    attemptedIds: new Set(['img_attempted']),
  });

  assert.deepEqual(missing, ['img_active_m1', 'img_active_v1', 'img_trashed_m1', 'img_trashed_v1']);
});

test('chunkImageIds splits IDs into Firestore-safe chunks of at most 30', () => {
  const ids = Array.from({ length: 65 }, (_, i) => `img_${i + 1}`);
  const chunks = chunkImageIds(ids, 30);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 30);
  assert.equal(chunks[1].length, 30);
  assert.equal(chunks[2].length, 5);
  assert.deepEqual(chunks.flat(), ids);
});

test('mergeInvImages deduplicates by id and never drops existing newly uploaded images', () => {
  const merged = mergeInvImages(
    [
      { id: 'img_new', ownerId: 'u1', dataUrl: 'data:image/jpeg;base64,NEW', kind: 'model' },
      { id: 'img_old', ownerId: 'u1', dataUrl: 'data:image/jpeg;base64,OLD', kind: 'model' },
    ],
    [
      { id: 'img_old', ownerId: 'u1', dataUrl: 'data:image/jpeg;base64,OLD_SERVER', kind: 'model' },
      { id: 'img_extra', ownerId: 'u1', dataUrl: 'data:image/jpeg;base64,EXTRA', kind: 'variant' },
      { id: 'img_empty', ownerId: 'u1', dataUrl: '', kind: 'variant' },
    ]
  );

  const byId = new Map(merged.map((i) => [i.id, i.dataUrl]));
  assert.equal(byId.size, 3);
  assert.equal(byId.get('img_new'), 'data:image/jpeg;base64,NEW');
  assert.equal(byId.get('img_old'), 'data:image/jpeg;base64,OLD_SERVER');
  assert.equal(byId.get('img_extra'), 'data:image/jpeg;base64,EXTRA');
  assert.equal(byId.has('img_empty'), false);
});

test('resolveModelDisplayImageUrl prefers model imageId and falls back to first loaded variant image', () => {
  const imageMap = new Map<string, string>([
    ['img_m1', 'data:image/jpeg;base64,MODEL'],
    ['img_v2', 'data:image/jpeg;base64,VAR2'],
  ]);

  assert.equal(
    resolveModelDisplayImageUrl({
      model: { imageId: 'img_m1' },
      variants: [{ imageId: 'img_v2' }],
      imageMap,
    }),
    'data:image/jpeg;base64,MODEL'
  );

  assert.equal(
    resolveModelDisplayImageUrl({
      model: { imageId: undefined },
      variants: [{ imageId: 'img_missing' }, { imageId: 'img_v2' }],
      imageMap,
    }),
    'data:image/jpeg;base64,VAR2'
  );

  assert.equal(
    resolveModelDisplayImageUrl({
      model: { imageId: 'img_missing' },
      variants: [{ imageId: 'img_v2' }],
      imageMap,
    }),
    'data:image/jpeg;base64,VAR2'
  );

  assert.equal(
    resolveModelDisplayImageUrl({
      model: { imageId: undefined },
      variants: [{ imageId: undefined }],
      imageMap,
    }),
    undefined
  );
});
