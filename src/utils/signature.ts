export const DEFAULT_OWNER_SIGNATURE_URL = '/assets/aistudio/mido_signature_clean.png';
export const DEFAULT_SECOND_SIGNATURE_URL = '/assets/aistudio/mido_signature_2_clean.png';
export const DOCUMENT_SIGNATURE_STORAGE_KEY = 'mido_document_signature_v1';
export const SIGNERS_CHANGED_EVENT = 'mido:signature-config-changed';

export const SIGNER_SLOT_IDS = ['signer-1', 'signer-2', 'signer-3'] as const;
export type SignerSlotId = (typeof SIGNER_SLOT_IDS)[number];

export interface DocumentSignerProfile {
  id: SignerSlotId;
  label: string;
  name: string;
  imageDataUrl: string | null;
  usesDefaultOwnerSignature: boolean;
  enabled: boolean;
}

export interface ResolvedDocumentSigner extends DocumentSignerProfile {
  imageUrl: string;
  hasImage: boolean;
  isCustom: boolean;
  displayName: string;
}

export interface DocumentSignatureConfig {
  enabled: boolean;
  activeSignerId: SignerSlotId;
  signers: [DocumentSignerProfile, DocumentSignerProfile, DocumentSignerProfile];
  // Legacy single-signer mirrors kept in sync for backward compatibility
  signerName: string;
  customImageDataUrl: string | null;
}

export interface ResolvedDocumentSignature {
  enabled: boolean;
  signerId: SignerSlotId;
  signerLabel: string;
  signerName: string;
  imageUrl: string;
  hasImage: boolean;
  isCustom: boolean;
}

const DEFAULT_SLOT_LABELS: Record<SignerSlotId, string> = {
  'signer-1': 'الموقّع 1',
  'signer-2': 'الموقّع 2',
  'signer-3': 'الموقّع 3',
};

function sanitizeImageDataUrl(value: unknown): string | null {
  return typeof value === 'string' && value.startsWith('data:image/') ? value : null;
}

function sanitizeName(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 60) : '';
}

function isValidSlotId(value: unknown): value is SignerSlotId {
  return typeof value === 'string' && (SIGNER_SLOT_IDS as readonly string[]).includes(value);
}

export function getDefaultSignatureUrlForSlot(slotId: SignerSlotId): string {
  if (slotId === 'signer-1') return DEFAULT_OWNER_SIGNATURE_URL;
  if (slotId === 'signer-2') return DEFAULT_SECOND_SIGNATURE_URL;
  return '';
}

export function createDefaultSigners(): [
  DocumentSignerProfile,
  DocumentSignerProfile,
  DocumentSignerProfile,
] {
  return [
    {
      id: 'signer-1',
      label: DEFAULT_SLOT_LABELS['signer-1'],
      name: '',
      imageDataUrl: null,
      usesDefaultOwnerSignature: true,
      enabled: true,
    },
    {
      id: 'signer-2',
      label: DEFAULT_SLOT_LABELS['signer-2'],
      name: '',
      imageDataUrl: null,
      usesDefaultOwnerSignature: true,
      enabled: true,
    },
    {
      id: 'signer-3',
      label: DEFAULT_SLOT_LABELS['signer-3'],
      name: '',
      imageDataUrl: null,
      usesDefaultOwnerSignature: false,
      enabled: true,
    },
  ];
}

export function createDefaultSignatureConfig(): DocumentSignatureConfig {
  const signers = createDefaultSigners();
  return {
    enabled: true,
    activeSignerId: 'signer-1',
    signers,
    signerName: '',
    customImageDataUrl: null,
  };
}

function syncLegacyMirrors(config: DocumentSignatureConfig): DocumentSignatureConfig {
  const active =
    config.signers.find((s) => s.id === config.activeSignerId) ?? config.signers[0];
  return {
    ...config,
    signerName: active.name,
    customImageDataUrl: active.imageDataUrl,
  };
}

export function normalizeSignatureConfig(raw: unknown): DocumentSignatureConfig {
  const fallback = createDefaultSignatureConfig();
  if (!raw || typeof raw !== 'object') return fallback;
  const parsed = raw as Partial<DocumentSignatureConfig>;
  const enabled = typeof parsed.enabled === 'boolean' ? parsed.enabled : true;

  // New 3-signer format
  if (Array.isArray(parsed.signers) && parsed.signers.length > 0) {
    const defaults = createDefaultSigners();
    const merged = SIGNER_SLOT_IDS.map((slotId, idx) => {
      const base = defaults[idx];
      const match =
        parsed.signers!.find((item) => item && item.id === slotId) ?? parsed.signers![idx];
      if (!match || typeof match !== 'object') return base;
      const hasDefaultAsset = Boolean(getDefaultSignatureUrlForSlot(slotId));
      return {
        id: slotId,
        label: DEFAULT_SLOT_LABELS[slotId],
        name: sanitizeName(match.name),
        imageDataUrl: sanitizeImageDataUrl(match.imageDataUrl),
        usesDefaultOwnerSignature: hasDefaultAsset
          ? true
          : typeof match.usesDefaultOwnerSignature === 'boolean'
            ? match.usesDefaultOwnerSignature
            : false,
        enabled: typeof match.enabled === 'boolean' ? match.enabled : true,
      };
    }) as [DocumentSignerProfile, DocumentSignerProfile, DocumentSignerProfile];

    const activeSignerId = isValidSlotId(parsed.activeSignerId)
      ? parsed.activeSignerId
      : 'signer-1';

    return syncLegacyMirrors({
      enabled,
      activeSignerId,
      signers: merged,
      signerName: '',
      customImageDataUrl: null,
    });
  }

  // Backward-compatible migration from legacy single-signer object
  const signers = createDefaultSigners();
  signers[0] = {
    ...signers[0],
    name: sanitizeName(parsed.signerName),
    imageDataUrl: sanitizeImageDataUrl(parsed.customImageDataUrl),
    usesDefaultOwnerSignature: true,
    enabled: true,
  };

  return syncLegacyMirrors({
    enabled,
    activeSignerId: 'signer-1',
    signers,
    signerName: '',
    customImageDataUrl: null,
  });
}

export function loadSignatureConfig(): DocumentSignatureConfig {
  const fallback = createDefaultSignatureConfig();
  if (typeof window === 'undefined' || !window.localStorage) return fallback;
  try {
    const raw = window.localStorage.getItem(DOCUMENT_SIGNATURE_STORAGE_KEY);
    if (!raw) return fallback;
    return normalizeSignatureConfig(JSON.parse(raw));
  } catch {
    return fallback;
  }
}

export function saveSignatureConfig(config: DocumentSignatureConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const synced = syncLegacyMirrors(config);
    window.localStorage.setItem(DOCUMENT_SIGNATURE_STORAGE_KEY, JSON.stringify(synced));
    window.dispatchEvent(new CustomEvent(SIGNERS_CHANGED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function setActiveSignerId(signerId: SignerSlotId): DocumentSignatureConfig {
  const current = loadSignatureConfig();
  const next = syncLegacyMirrors({
    ...current,
    activeSignerId: isValidSlotId(signerId) ? signerId : 'signer-1',
  });
  saveSignatureConfig(next);
  return next;
}

export function resolveSignerProfile(profile: DocumentSignerProfile): ResolvedDocumentSigner {
  const isCustom = Boolean(profile.imageDataUrl && profile.imageDataUrl.startsWith('data:image/'));
  const defaultSlotUrl = getDefaultSignatureUrlForSlot(profile.id);
  const imageUrl = isCustom
    ? profile.imageDataUrl!
    : profile.usesDefaultOwnerSignature && defaultSlotUrl
      ? defaultSlotUrl
      : '';
  return {
    ...profile,
    imageUrl,
    hasImage: Boolean(imageUrl),
    isCustom,
    displayName: profile.name.trim() || profile.label,
  };
}

export function getConfiguredSigners(
  config: DocumentSignatureConfig = loadSignatureConfig(),
): [ResolvedDocumentSigner, ResolvedDocumentSigner, ResolvedDocumentSigner] {
  return [
    resolveSignerProfile(config.signers[0]),
    resolveSignerProfile(config.signers[1]),
    resolveSignerProfile(config.signers[2]),
  ];
}

export function resolveActiveSignature(
  override?: Partial<DocumentSignatureConfig> & { signerId?: SignerSlotId | 'none' | null },
): ResolvedDocumentSignature {
  const base = loadSignatureConfig();
  const enabled = typeof override?.enabled === 'boolean' ? override.enabled : base.enabled;
  if (override?.signerId === 'none') {
    const active = base.signers.find((s) => s.id === base.activeSignerId) ?? base.signers[0];
    return {
      enabled: false,
      signerId: active.id,
      signerLabel: active.label,
      signerName: '',
      imageUrl: '',
      hasImage: false,
      isCustom: false,
    };
  }

  const signers = override?.signers ?? base.signers;
  const targetId = isValidSlotId(override?.signerId)
    ? override.signerId
    : isValidSlotId(override?.activeSignerId)
      ? override.activeSignerId
      : base.activeSignerId;

  const picked =
    signers.find((s) => s.id === targetId) ??
    signers.find((s) => s.enabled) ??
    signers[0];
  const resolved = resolveSignerProfile(picked);

  // Explicit single-signer override compatibility
  const hasExplicitLegacyName = override?.signerName !== undefined;
  const hasExplicitLegacyImage = override?.customImageDataUrl !== undefined;
  const finalName = hasExplicitLegacyName ? sanitizeName(override?.signerName) : resolved.name;
  const finalCustom = hasExplicitLegacyImage
    ? sanitizeImageDataUrl(override?.customImageDataUrl)
    : resolved.isCustom
      ? resolved.imageUrl
      : null;
  const defaultSlotUrl = getDefaultSignatureUrlForSlot(picked.id);
  const finalImageUrl = hasExplicitLegacyImage
    ? finalCustom || (picked.usesDefaultOwnerSignature && defaultSlotUrl ? defaultSlotUrl : '')
    : resolved.imageUrl;

  const slotActive = enabled && picked.enabled && (Boolean(finalImageUrl) || Boolean(finalName));

  return {
    enabled: slotActive,
    signerId: picked.id,
    signerLabel: picked.label,
    signerName: finalName,
    imageUrl: finalImageUrl,
    hasImage: Boolean(finalImageUrl),
    isCustom: Boolean(finalCustom),
  };
}

const imageCache = new Map<string, HTMLImageElement>();

export function loadSignatureImage(url: string): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  const cached = imageCache.get(url);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return Promise.resolve(cached);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => resolve(null), 2500)
        : undefined;
    img.onload = () => {
      if (timer !== undefined && typeof window !== 'undefined') window.clearTimeout(timer);
      if (img.naturalWidth > 0) {
        imageCache.set(url, img);
        resolve(img);
      } else {
        resolve(null);
      }
    };
    img.onerror = () => {
      if (timer !== undefined && typeof window !== 'undefined') window.clearTimeout(timer);
      resolve(null);
    };
    img.src = url;
  });
}

export function getLoadedSignatureImageSync(url: string): HTMLImageElement | null {
  const cached = imageCache.get(url);
  return cached && cached.complete && cached.naturalWidth > 0 ? cached : null;
}

export function subscribeSignatureChanges(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback();
  window.addEventListener(SIGNERS_CHANGED_EVENT, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(SIGNERS_CHANGED_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}
