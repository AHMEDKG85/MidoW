import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTHORIZED_SHOP_ADMIN_EMAILS,
  clearRuntimeAllowedAdminEmails,
  extractPublicTrackToken,
  isAuthorizedAdminEmail,
  isAuthorizedAdminUser,
  isOwnerAdminEmail,
  isOwnerAdminUser,
  isValidAllowedEmail,
  OWNER_ADMIN_EMAIL,
  parseOperationsRoute,
  setRuntimeAllowedAdminEmail,
} from './adminAuth';

describe('adminAuth allowlist & route isolation', () => {
  it('allows ahmeddres66@gmail.com as sole owner and ah429034@gmail.com as pre-authorized co-admin', () => {
    clearRuntimeAllowedAdminEmails();
    assert.equal(OWNER_ADMIN_EMAIL, 'ahmeddres66@gmail.com');
    assert.deepEqual(AUTHORIZED_SHOP_ADMIN_EMAILS, [
      'ahmeddres66@gmail.com',
      'ah429034@gmail.com',
    ]);
    assert.equal(isOwnerAdminEmail('ahmeddres66@gmail.com'), true);
    assert.equal(isOwnerAdminEmail('  AHMEDDRES66@GMAIL.COM  '), true);
    assert.equal(isOwnerAdminEmail('ah429034@gmail.com'), false);
    assert.equal(isOwnerAdminEmail('a3972098@gmail.com'), false);
    assert.equal(isAuthorizedAdminEmail('ahmeddres66@gmail.com'), true);
    assert.equal(isAuthorizedAdminEmail('ah429034@gmail.com'), true);
    assert.equal(isAuthorizedAdminEmail('  AH429034@GMAIL.COM  '), true);
    assert.equal(isOwnerAdminUser({ email: 'ah429034@gmail.com', emailVerified: true }), false);
    assert.equal(isAuthorizedAdminUser({ email: 'ah429034@gmail.com', emailVerified: true }), true);
    assert.equal(isAuthorizedAdminUser({ email: 'ah429034@gmail.com', emailVerified: false }), false);
    assert.equal(isAuthorizedAdminEmail('a3972098@gmail.com'), false);
    assert.equal(isAuthorizedAdminEmail('m43688481@gmail.com'), false);
    assert.equal(isAuthorizedAdminEmail('m64152228@gmail.com'), false);
    assert.equal(isAuthorizedAdminEmail('customer@gmail.com'), false);
    assert.equal(isAuthorizedAdminEmail(''), false);
    assert.equal(isAuthorizedAdminEmail(null), false);
    assert.equal(isAuthorizedAdminEmail(undefined), false);
  });

  it('supports runtime-verified added accounts while keeping pre-authorized accounts immutable', () => {
    clearRuntimeAllowedAdminEmails();
    assert.equal(isValidAllowedEmail('staff.member@gmail.com'), true);
    assert.equal(isValidAllowedEmail('invalid-email'), false);
    assert.equal(isAuthorizedAdminEmail('staff.member@gmail.com'), false);
    setRuntimeAllowedAdminEmail('staff.member@gmail.com', true);
    assert.equal(isAuthorizedAdminEmail('staff.member@gmail.com'), true);
    assert.equal(isOwnerAdminEmail('staff.member@gmail.com'), false);
    assert.equal(
      isOwnerAdminUser({ email: 'staff.member@gmail.com', emailVerified: true }),
      false
    );
    assert.equal(
      isAuthorizedAdminUser({ email: 'staff.member@gmail.com', emailVerified: true }),
      true
    );
    assert.equal(
      isAuthorizedAdminUser({ email: 'staff.member@gmail.com', emailVerified: false }),
      false
    );
    setRuntimeAllowedAdminEmail('staff.member@gmail.com', false);
    assert.equal(isAuthorizedAdminEmail('staff.member@gmail.com'), false);
    setRuntimeAllowedAdminEmail('ahmeddres66@gmail.com', false);
    setRuntimeAllowedAdminEmail('ah429034@gmail.com', false);
    assert.equal(isAuthorizedAdminEmail('ahmeddres66@gmail.com'), true);
    assert.equal(isAuthorizedAdminEmail('ah429034@gmail.com'), true);
    clearRuntimeAllowedAdminEmails();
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
