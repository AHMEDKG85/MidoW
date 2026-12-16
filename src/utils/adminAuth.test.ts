import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTHORIZED_SHOP_ADMIN_EMAILS,
  extractPublicTrackToken,
  isAuthorizedAdminEmail,
  isAuthorizedAdminUser,
  parseOperationsRoute,
} from './adminAuth';

describe('adminAuth allowlist & route isolation', () => {
  it('recognizes authorized shop admin emails case-insensitively', () => {
    for (const email of AUTHORIZED_SHOP_ADMIN_EMAILS) {
      assert.equal(isAuthorizedAdminEmail(email), true);
      assert.equal(isAuthorizedAdminEmail(`  ${email.toUpperCase()}  `), true);
    }
    assert.equal(isAuthorizedAdminEmail('m43688481@gmail.com'), true);
    assert.equal(isAuthorizedAdminEmail('customer@gmail.com'), false);
    assert.equal(isAuthorizedAdminEmail(''), false);
    assert.equal(isAuthorizedAdminEmail(null), false);
    assert.equal(isAuthorizedAdminEmail(undefined), false);
  });

  it('requires emailVerified === true and authorized email for admin access', () => {
    assert.equal(
      isAuthorizedAdminUser({ email: 'ahmeddres66@gmail.com', emailVerified: true }),
      true
    );
    assert.equal(
      isAuthorizedAdminUser({ email: 'ahmeddres66@gmail.com', emailVerified: false }),
      false
    );
    assert.equal(
      isAuthorizedAdminUser({ email: 'random.customer@gmail.com', emailVerified: true }),
      false
    );
    assert.equal(isAuthorizedAdminUser(null), false);
  });

  it('extractPublicTrackToken rejects short/malformed tokens instead of generating random ones', () => {
    assert.equal(extractPublicTrackToken('ax2reya57t'), 'ax2reya57t');
    assert.equal(extractPublicTrackToken('  A1b2C3d4E5f6G7h8  '), 'A1b2C3d4E5f6G7h8');
    assert.equal(extractPublicTrackToken('abc'), '');
    assert.equal(extractPublicTrackToken('short7'), '');
    assert.equal(extractPublicTrackToken('invalid/slash'), '');
    assert.equal(extractPublicTrackToken('invalid token space'), '');
    assert.equal(extractPublicTrackToken(''), '');
    assert.equal(extractPublicTrackToken(undefined), '');
  });

  it('isolates public track/rtrack routes from admin hashes including inventory', () => {
    assert.deepEqual(parseOperationsRoute('#track-ax2reya57t'), {
      isPublicTrack: true,
      page: 'track',
      trackToken: 'ax2reya57t',
    });
    assert.deepEqual(parseOperationsRoute('#rtrack-rep12345678'), {
      isPublicTrack: true,
      page: 'rtrack',
      trackToken: 'rep12345678',
    });
    // Malformed tracking token must stay in public track mode (never fall back to #customers admin)
    assert.deepEqual(parseOperationsRoute('#track-bad'), {
      isPublicTrack: true,
      page: 'track',
      trackToken: null,
    });
    assert.deepEqual(parseOperationsRoute('#track-'), {
      isPublicTrack: true,
      page: 'track',
      trackToken: null,
    });

    assert.deepEqual(parseOperationsRoute('#inventory'), {
      isPublicTrack: false,
      page: 'inventory',
      trackToken: null,
    });
    assert.deepEqual(parseOperationsRoute('#customers'), {
      isPublicTrack: false,
      page: 'customers',
      trackToken: null,
    });
    assert.deepEqual(parseOperationsRoute(''), {
      isPublicTrack: false,
      page: 'customers',
      trackToken: null,
    });
  });
});
