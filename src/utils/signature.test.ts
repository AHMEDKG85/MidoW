import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_OWNER_SIGNATURE_URL,
  createDefaultSignatureConfig,
  getConfiguredSigners,
  normalizeSignatureConfig,
  resolveActiveSignature,
} from './signature';

test('createDefaultSignatureConfig initializes 3 signer slots with owner default on slot 1', () => {
  const cfg = createDefaultSignatureConfig();
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.activeSignerId, 'signer-1');
  assert.equal(cfg.signers.length, 3);
  const resolved = getConfiguredSigners(cfg);
  assert.equal(resolved[0].imageUrl, DEFAULT_OWNER_SIGNATURE_URL);
  assert.equal(resolved[0].hasImage, true);
  assert.equal(resolved[1].hasImage, false);
  assert.equal(resolved[2].hasImage, false);
});

test('normalizeSignatureConfig migrates legacy single-signer config into signer-1 cleanly', () => {
  const migrated = normalizeSignatureConfig({
    enabled: true,
    signerName: 'ميدو',
    customImageDataUrl: 'data:image/png;base64,abc123',
  });
  assert.equal(migrated.activeSignerId, 'signer-1');
  assert.equal(migrated.signers[0].name, 'ميدو');
  assert.equal(migrated.signers[0].imageDataUrl, 'data:image/png;base64,abc123');
  assert.equal(migrated.signers[1].name, '');
  assert.equal(migrated.signers[2].name, '');
});

test('resolveActiveSignature selects the requested signer among 3 or hides when signerId is none', () => {
  const cfg = createDefaultSignatureConfig();
  cfg.signers[0].name = 'ميدو';
  cfg.signers[1].name = 'أحمد';
  cfg.signers[1].imageDataUrl = 'data:image/png;base64,ahmed';
  cfg.signers[2].name = 'محمد';

  const picked2 = resolveActiveSignature({
    signers: cfg.signers,
    activeSignerId: 'signer-1',
    signerId: 'signer-2',
  });
  assert.equal(picked2.enabled, true);
  assert.equal(picked2.signerId, 'signer-2');
  assert.equal(picked2.signerName, 'أحمد');
  assert.equal(picked2.imageUrl, 'data:image/png;base64,ahmed');
  assert.equal(picked2.isCustom, true);

  // Signer 3 has name only (no image yet) -> still enabled so name appears on receipt
  const picked3 = resolveActiveSignature({
    signers: cfg.signers,
    signerId: 'signer-3',
  });
  assert.equal(picked3.enabled, true);
  assert.equal(picked3.signerName, 'محمد');
  assert.equal(picked3.hasImage, false);

  // Explicit none hides signature block for this single document
  const hidden = resolveActiveSignature({
    signers: cfg.signers,
    signerId: 'none',
  });
  assert.equal(hidden.enabled, false);
});
