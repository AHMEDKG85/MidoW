import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isDedicatedTrackingHost,
  isEditorPreviewHost,
  isOperationsAdminPath,
  parsePublicTrackingTarget,
  parseUserTrackingInput,
  resolveAppSurface,
  stripAdminPathname,
} from './appRoutes';

describe('appRoutes surface & tracking isolation', () => {
  it('routes the normal homepage and unknown paths to the storefront instead of the removed tracking landing page', () => {
    assert.equal(resolveAppSurface({ pathname: '/', hostname: 'mido-optics.web.app' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/track', hostname: 'mido-optics.web.app' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/', hostname: 'ais-pre-xyz.run.app' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/unknown-path', hostname: 'ais-pre-xyz.run.app' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/MidoOpticWeb/', hostname: 'mido-optics.web.app' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/', hostname: 'mido-rho.vercel.app' }), 'tracking');
    assert.equal(resolveAppSurface({ pathname: '/tracking', hostname: 'mido-rho.vercel.app' }), 'tracking');
  });

  it('keeps dedicated tracking hosts in tracking surface even if /admin is requested', () => {
    assert.equal(isDedicatedTrackingHost('mido-rho.vercel.app'), true);
    assert.equal(resolveAppSurface({ pathname: '/admin', hostname: 'mido-rho.vercel.app' }), 'tracking');
    assert.equal(resolveAppSurface({ pathname: '/ops', hostname: 'mido-rho.vercel.app' }), 'tracking');
  });

  it('routes /admin, /ops, and /manage to operations on non-tracking hosts and /inventory to inventory', () => {
    assert.equal(isOperationsAdminPath('/admin'), true);
    assert.equal(isOperationsAdminPath('/admin/settings'), true);
    assert.equal(resolveAppSurface({ pathname: '/admin', hostname: 'mido-optics.web.app' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/ops', hostname: 'ais-dev-xyz.run.app' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/manage', hostname: 'localhost' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/shop', hostname: 'mido-optics.web.app' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/shop-admin', hostname: 'mido-optics.web.app' }), 'operations');
    assert.equal(resolveAppSurface({ pathname: '/inventory', hostname: 'mido-optics.web.app' }), 'inventory');
  });

  it('strips /admin, /ops, and /manage prefixes from generated tracking link pathnames', () => {
    assert.equal(stripAdminPathname('/admin'), '');
    assert.equal(stripAdminPathname('/admin/orders'), '');
    assert.equal(stripAdminPathname('/ops'), '');
    assert.equal(stripAdminPathname('/manage/'), '');
    assert.equal(stripAdminPathname('/'), '');
    assert.equal(stripAdminPathname('/custom-subpath'), '/custom-subpath');
  });

  it('identifies editor preview hosts strictly', () => {
    assert.equal(isEditorPreviewHost('localhost'), true);
    assert.equal(isEditorPreviewHost('127.0.0.1'), true);
    assert.equal(isEditorPreviewHost('ais-dev-ian3mcl.europe-west2.run.app'), true);
    assert.equal(isEditorPreviewHost('ais-pre-ian3mcl.europe-west2.run.app'), false);
    assert.equal(isEditorPreviewHost('mido-rho.vercel.app'), false);
    assert.equal(isEditorPreviewHost('mido-optics.web.app'), false);
  });

  it('parses customer and repair tracking tokens from hash, path, query, and stripped URLs', () => {
    assert.deepEqual(
      parsePublicTrackingTarget({ pathname: '/', hash: '#track-ax2reya57t' }),
      { mode: 'customer', token: 'ax2reya57t', hasExplicitToken: true }
    );
    assert.deepEqual(
      parsePublicTrackingTarget({ pathname: '/', hash: '#rtrack-rep123456' }),
      { mode: 'repair', token: 'rep123456', hasExplicitToken: true }
    );
    assert.deepEqual(
      parsePublicTrackingTarget({ pathname: '/tracking/ax2reya57t', hash: '' }),
      { mode: 'customer', token: 'ax2reya57t', hasExplicitToken: true }
    );
    assert.deepEqual(
      parsePublicTrackingTarget({ pathname: '/tracking/repair/rep123456', hash: '' }),
      { mode: 'repair', token: 'rep123456', hasExplicitToken: true }
    );
    assert.deepEqual(
      parsePublicTrackingTarget({ pathname: '/', search: '?track=ax2reya57t', hash: '' }),
      { mode: 'customer', token: 'ax2reya57t', hasExplicitToken: true }
    );
    // Stripped or malformed tokens fall back cleanly to lookup (token: null)
    assert.deepEqual(
      parsePublicTrackingTarget({ pathname: '/', hash: '' }),
      { mode: 'customer', token: null, hasExplicitToken: false }
    );
    assert.deepEqual(
      parsePublicTrackingTarget({ pathname: '/tracking', hash: '' }),
      { mode: 'customer', token: null, hasExplicitToken: false }
    );
    assert.deepEqual(
      parsePublicTrackingTarget({ pathname: '/', hash: '#track-' }),
      { mode: 'customer', token: null, hasExplicitToken: false }
    );
    assert.deepEqual(
      parsePublicTrackingTarget({ pathname: '/', hash: '#customers' }),
      { mode: 'customer', token: null, hasExplicitToken: false }
    );
  });

  it('parses raw tokens, hashes, and pasted full URLs in lookup box', () => {
    assert.deepEqual(parseUserTrackingInput('ax2reya57t'), {
      mode: 'customer',
      token: 'ax2reya57t',
      hasExplicitToken: true,
    });
    assert.deepEqual(parseUserTrackingInput('#track-ax2reya57t'), {
      mode: 'customer',
      token: 'ax2reya57t',
      hasExplicitToken: true,
    });
    assert.deepEqual(parseUserTrackingInput('https://mido-rho.vercel.app/#track-ax2reya57t'), {
      mode: 'customer',
      token: 'ax2reya57t',
      hasExplicitToken: true,
    });
    assert.deepEqual(parseUserTrackingInput('https://mido-optics.web.app/#rtrack-rep123456'), {
      mode: 'repair',
      token: 'rep123456',
      hasExplicitToken: true,
    });
    assert.equal(parseUserTrackingInput('bad'), null);
    assert.equal(parseUserTrackingInput(''), null);
  });
});

describe('customer links without a storefront', () => {
  it('opens tracking for a tokened hash on any host', () => {
    assert.equal(resolveAppSurface({ pathname: '/', hash: '#track-abcdef1234567890', hostname: 'mido-optics.web.app' }), 'tracking');
  });
});
