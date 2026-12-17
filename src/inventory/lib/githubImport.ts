import { validateExcelImportRows, ExcelImportRowRaw, ExcelImportValidationResult } from './excel';
import {
  DEFAULT_INVENTORY_CATEGORIES,
  InvBackupPayload,
  InvCategory,
  InvModel,
  InvVariant,
} from '../types';
import { parseInventoryBackupPayload } from './backup';

export const DEFAULT_GLASSES_GITHUB_REPO =
  'https://github.com/AHMEDKG85/Mido-Optics-Glasses.git';

export interface ParsedGitHubRepoRef {
  owner: string;
  repo: string;
  cleanRepoUrl: string;
  canonicalGitUrl: string;
  branchHint?: string;
  filePathHint?: string;
}

export interface GitHubCatalogCandidateItem {
  sku: string;
  modelName: string;
  brand: string;
  category: string;
  colorName: string;
  qty: number;
  price: number;
  size: string;
  barcode?: string;
  notes?: string;
  imageUrl?: string;
}

export type ParsedGitHubContentResult =
  | {
      kind: 'backup';
      backupPayload: InvBackupPayload;
      items: GitHubCatalogCandidateItem[];
    }
  | {
      kind: 'catalog';
      items: GitHubCatalogCandidateItem[];
    };

const IGNORED_REPO_FILE_PATTERNS = [
  /^node_modules\//i,
  /^dist\//i,
  /^dist-tracker\//i,
  /^dev-dist\//i,
  /^functions\//i,
  /^mido-optics-tracking\//i,
  /^package(-lock)?\.json$/i,
  /^tsconfig(\.[^/]+)?\.json$/i,
  /^vercel\.json$/i,
  /^firebase(-applet-config|-blueprint)?\.json$/i,
  /^firestore\.indexes\.json$/i,
  /^database\.rules\.json$/i,
  /^metadata\.json$/i,
];

const PREFERRED_CATALOG_KEYWORDS = [
  'inventory',
  'glasses',
  'eyewear',
  'catalog',
  'products',
  'frames',
  'stock',
  'backup',
  'مخزون',
  'نظارات',
];

export function parseGitHubRepoUrl(rawInput: string): ParsedGitHubRepoRef | null {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed || trimmed.length > 300) return null;

  // Support shorthand "owner/repo"
  const shortMatch = /^([a-zA-Z0-9-]{1,39})\/([a-zA-Z0-9._-]{1,100})(?:\.git)?$/.exec(
    trimmed
  );
  if (shortMatch) {
    const owner = shortMatch[1];
    const repo = shortMatch[2].replace(/\.git$/i, '');
    if (repo.includes('..') || !repo) return null;
    return {
      owner,
      repo,
      cleanRepoUrl: `https://github.com/${owner}/${repo}`,
      canonicalGitUrl: `https://github.com/${owner}/${repo}.git`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'github.com') {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;

  const owner = segments[0];
  const rawRepo = segments[1].replace(/\.git$/i, '');
  if (
    !/^[a-zA-Z0-9-]{1,39}$/.test(owner) ||
    !/^[a-zA-Z0-9._-]{1,100}$/.test(rawRepo) ||
    rawRepo.includes('..')
  ) {
    return null;
  }

  let branchHint: string | undefined;
  let filePathHint: string | undefined;
  if ((segments[2] === 'tree' || segments[2] === 'blob') && segments[3]) {
    const candidateBranch = decodeURIComponent(segments[3]);
    if (/^[a-zA-Z0-9._/-]{1,100}$/.test(candidateBranch) && !candidateBranch.includes('..')) {
      branchHint = candidateBranch;
      if (segments.length > 4) {
        const restPath = segments.slice(4).map((s) => decodeURIComponent(s)).join('/');
        if (!restPath.includes('..') && restPath.length <= 240) {
          filePathHint = restPath;
        }
      }
    }
  }

  return {
    owner,
    repo: rawRepo,
    cleanRepoUrl: `https://github.com/${owner}/${rawRepo}`,
    canonicalGitUrl: `https://github.com/${owner}/${rawRepo}.git`,
    ...(branchHint ? { branchHint } : {}),
    ...(filePathHint ? { filePathHint } : {}),
  };
}

export function sanitizeGitHubRelativePath(rawPath: string): string | null {
  const cleaned = String(rawPath || '')
    .trim()
    .replace(/^\/+/, '');
  if (!cleaned || cleaned.length > 240) return null;
  if (cleaned.includes('..') || cleaned.includes('\\') || /\0/.test(cleaned)) return null;
  if (!/^[a-zA-Z0-9._/-]+$/.test(cleaned)) return null;
  return cleaned;
}

export function rankGitHubInventoryFiles(paths: string[]): string[] {
  const candidates = paths.filter((p) => {
    if (!/\.(json|csv|xlsx)$/i.test(p)) return false;
    return !IGNORED_REPO_FILE_PATTERNS.some((rx) => rx.test(p));
  });

  const scorePath = (p: string): number => {
    const lower = p.toLowerCase();
    let score = 0;
    for (let i = 0; i < PREFERRED_CATALOG_KEYWORDS.length; i += 1) {
      if (lower.includes(PREFERRED_CATALOG_KEYWORDS[i])) {
        score += 20 - i;
      }
    }
    if (lower.endsWith('.json')) score += 6;
    else if (lower.endsWith('.xlsx')) score += 5;
    else if (lower.endsWith('.csv')) score += 4;
    if (!lower.includes('/')) score += 3;
    return score;
  };

  return [...candidates].sort((a, b) => scorePath(b) - scorePath(a) || a.localeCompare(b));
}

function readStringField(obj: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
    if (typeof val === 'number' && Number.isFinite(val)) {
      return String(val);
    }
  }
  return '';
}

function readNumField(obj: Record<string, unknown>, keys: string[], fallback = 0): number {
  for (const key of keys) {
    const raw = obj[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      return Math.max(0, raw);
    }
    if (typeof raw === 'string' && raw.trim()) {
      const cleaned = raw.replace(/[^\d.-]/g, '');
      const n = Number(cleaned);
      if (Number.isFinite(n)) return Math.max(0, n);
    }
  }
  return fallback;
}

function sanitizePreviewImageUrl(raw: string): string | undefined {
  const cleaned = raw.trim();
  if (!cleaned) return undefined;
  if (cleaned.startsWith('data:image/') && cleaned.length <= 200_000) return cleaned;
  try {
    const u = new URL(cleaned);
    if (u.protocol === 'https:') return u.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

function normalizeRecordToCandidateItems(
  rawObj: Record<string, unknown>,
  fallbackCategory = 'Fashion Metal',
  rowIndex = 1
): GitHubCatalogCandidateItem[] {
  const sku =
    readStringField(rawObj, ['sku', 'SKU', 'code', 'modelCode', 'كود', 'الكود']) ||
    `GH-${String(rowIndex).padStart(3, '0')}`;
  const modelName =
    readStringField(rawObj, [
      'modelName',
      'name',
      'title',
      'model',
      'اسم الموديل',
      'الاسم',
      'الموديل',
    ]) || sku;
  const brand = readStringField(rawObj, ['brand', 'Brand', 'ماركة', 'الماركة']) || 'MIDO';
  const category =
    readStringField(rawObj, [
      'category',
      'categoryName',
      'categoryId',
      'categoryAr',
      'التصنيف',
      'الفئة',
    ]) || fallbackCategory;
  const size = readStringField(rawObj, ['size', 'dimensions', 'المقاس']);
  const notes = readStringField(rawObj, ['notes', 'description', 'ملاحظات']);
  const imageUrl = sanitizePreviewImageUrl(
    readStringField(rawObj, ['imageUrl', 'image', 'photo', 'img'])
  );

  // Nested variants array inside a model object
  if (Array.isArray(rawObj.variants) && rawObj.variants.length > 0) {
    const out: GitHubCatalogCandidateItem[] = [];
    for (const vRaw of rawObj.variants) {
      if (!vRaw || typeof vRaw !== 'object') continue;
      const vObj = vRaw as Record<string, unknown>;
      const colorName =
        readStringField(vObj, ['colorName', 'color', 'name', 'اللون']) || 'Black';
      const qty = Math.trunc(readNumField(vObj, ['qty', 'quantity', 'stock', 'الكمية'], 0));
      const price = readNumField(vObj, ['price', 'sellingPrice', 'السعر'], 0);
      const barcode = readStringField(vObj, ['barcode', 'الباركود']) || undefined;
      out.push({
        sku,
        modelName,
        brand,
        category,
        colorName,
        qty,
        price,
        size,
        barcode,
        notes,
        imageUrl:
          sanitizePreviewImageUrl(readStringField(vObj, ['imageUrl', 'image', 'photo'])) ||
          imageUrl,
      });
    }
    if (out.length > 0) return out;
  }

  // Multiple colors array/CSV inside a flat product entry
  if (Array.isArray(rawObj.colors) && rawObj.colors.length > 0) {
    const baseQty = Math.trunc(readNumField(rawObj, ['qty', 'quantity', 'stock', 'الكمية'], 1));
    const basePrice = readNumField(rawObj, ['price', 'sellingPrice', 'السعر'], 0);
    const barcode = readStringField(rawObj, ['barcode', 'الباركود']) || undefined;
    return rawObj.colors
      .map((c) => String(c || '').trim())
      .filter(Boolean)
      .map((colorName, idx) => ({
        sku,
        modelName,
        brand,
        category,
        colorName,
        qty: baseQty,
        price: basePrice,
        size,
        barcode: idx === 0 ? barcode : undefined,
        notes,
        imageUrl,
      }));
  }

  const colorName =
    readStringField(rawObj, ['colorName', 'color', 'اللون', 'لون']) || 'Black';
  const qty = Math.trunc(readNumField(rawObj, ['qty', 'quantity', 'stock', 'الكمية'], 1));
  const price = readNumField(rawObj, ['price', 'sellingPrice', 'السعر'], 0);
  const barcode = readStringField(rawObj, ['barcode', 'الباركود']) || undefined;

  return [
    {
      sku,
      modelName,
      brand,
      category,
      colorName,
      qty,
      price,
      size,
      barcode,
      notes,
      imageUrl,
    },
  ];
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function parseCsvInventoryText(csvText: string): GitHubCatalogCandidateItem[] {
  const cleaned = String(csvText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) return [];
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const firstLine = lines[0];
  const delimiter =
    (firstLine.match(/;/g)?.length || 0) > (firstLine.match(/,/g)?.length || 0) ? ';' : ',';
  const headers = splitCsvLine(firstLine, delimiter).map((h) => h.trim());
  const items: GitHubCatalogCandidateItem[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const vals = splitCsvLine(lines[i], delimiter);
    if (vals.every((v) => !v)) continue;
    const rowObj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      if (h) rowObj[h] = vals[idx] ?? '';
    });
    items.push(...normalizeRecordToCandidateItems(rowObj, 'Fashion Metal', i));
  }

  return items;
}

export function parseGitHubInventoryText(
  fileName: string,
  content: string
): ParsedGitHubContentResult | null {
  const trimmed = String(content || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;

  const isCsv = fileName.toLowerCase().endsWith('.csv');
  if (isCsv) {
    const items = parseCsvInventoryText(trimmed);
    return items.length > 0 ? { kind: 'catalog', items } : null;
  }

  try {
    const parsed = JSON.parse(trimmed) as unknown;

    // Case 1: Official Mido Optics Inventory backup payload (v1, v2 nightly, wrapped, or full-store)
    const parsedObj =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    const looksLikeBackupEnvelope = Boolean(
      parsedObj &&
        (parsedObj.version !== undefined ||
          parsedObj.collections ||
          parsedObj.inventoryBackup ||
          parsedObj.payloadJson ||
          parsedObj.exportedAtMs !== undefined ||
          parsedObj.exportedAtIso !== undefined ||
          (Array.isArray(parsedObj.categories) &&
            (Array.isArray(parsedObj.models) || Array.isArray(parsedObj.variants))) ||
          (Array.isArray(parsedObj.inv_models) && Array.isArray(parsedObj.inv_variants)))
    );
    const backupPayload = looksLikeBackupEnvelope ? parseInventoryBackupPayload(trimmed) : null;
    if (backupPayload) {
      const catById = new Map(
        backupPayload.categories.map((c) => [c.id, c.name || c.nameAr || c.id])
      );
      const modelById = new Map(backupPayload.models.map((m) => [m.id, m]));
      const items: GitHubCatalogCandidateItem[] = backupPayload.variants
        .filter((v) => v.status === 'active')
        .map((v) => {
          const m = modelById.get(v.modelId);
          return {
            sku: v.sku || m?.sku || v.modelId,
            modelName: v.modelName || m?.name || v.sku,
            brand: v.brand || m?.brand || 'MIDO',
            category: catById.get(v.categoryId) || v.categoryId || 'Fashion Metal',
            colorName: v.colorName,
            qty: Math.max(0, Math.trunc(Number(v.qty) || 0)),
            price: Math.max(0, Number(v.price) || 0),
            size: v.size || m?.size || '',
            barcode: v.barcode,
            notes: m?.notes || '',
          };
        });
      return { kind: 'backup', backupPayload, items };
    }

    // Case 2: { models, variants, categories? } structure
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      Array.isArray((parsed as Record<string, unknown>).models) &&
      Array.isArray((parsed as Record<string, unknown>).variants)
    ) {
      const obj = parsed as {
        categories?: Array<Partial<InvCategory>>;
        models: Array<Partial<InvModel> & Record<string, unknown>>;
        variants: Array<Partial<InvVariant> & Record<string, unknown>>;
      };
      const catById = new Map(
        (obj.categories || []).map((c) => [String(c.id || ''), String(c.name || c.nameAr || '')])
      );
      const modelById = new Map(obj.models.map((m) => [String(m.id || m.sku || ''), m]));
      const items: GitHubCatalogCandidateItem[] = obj.variants.map((v, idx) => {
        const m = modelById.get(String(v.modelId || ''));
        return {
          sku: String(v.sku || m?.sku || `GH-${idx + 1}`),
          modelName: String(v.modelName || m?.name || v.sku || `Model ${idx + 1}`),
          brand: String(v.brand || m?.brand || 'MIDO'),
          category:
            catById.get(String(v.categoryId || m?.categoryId || '')) ||
            String(v.categoryId || m?.categoryId || 'Fashion Metal'),
          colorName: String(v.colorName || 'Black'),
          qty: Math.max(0, Math.trunc(Number(v.qty) || 0)),
          price: Math.max(0, Number(v.price) || 0),
          size: String(v.size || m?.size || ''),
          barcode: v.barcode ? String(v.barcode) : undefined,
          notes: m?.notes ? String(m.notes) : '',
        };
      });
      return items.length > 0 ? { kind: 'catalog', items } : null;
    }

    // Case 3: Top-level array or wrapper { products | glasses | items | catalog | inventory }
    let list: unknown[] | null = null;
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      for (const key of ['products', 'glasses', 'items', 'catalog', 'inventory', 'models', 'data']) {
        if (Array.isArray(obj[key])) {
          list = obj[key] as unknown[];
          break;
        }
      }
    }

    if (!list) return null;
    const items: GitHubCatalogCandidateItem[] = [];
    list.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') return;
      items.push(
        ...normalizeRecordToCandidateItems(entry as Record<string, unknown>, 'Fashion Metal', idx + 1)
      );
    });

    return items.length > 0 ? { kind: 'catalog', items } : null;
  } catch {
    return null;
  }
}

export function extractCategoriesFromTypesTs(tsContent: string): Array<{
  id: string;
  name: string;
  nameAr: string;
}> {
  if (!tsContent.includes('DEFAULT_INVENTORY_CATEGORIES')) {
    return [];
  }
  const found: Array<{ id: string; name: string; nameAr: string }> = [];
  const blockRegex =
    /id:\s*'([^']+)'[\s\S]*?name:\s*(?:'([^']+)'|"([^"]+)")[\s\S]*?nameAr:\s*(?:'([^']+)'|"([^"]+)")/g;
  let match: RegExpExecArray | null;
  while ((match = blockRegex.exec(tsContent)) !== null) {
    found.push({
      id: match[1],
      name: match[2] || match[3] || match[1],
      nameAr: match[4] || match[5] || match[2] || match[1],
    });
  }
  return found;
}

export function buildGitHubCatalogTemplateJson(categories: InvCategory[]): string {
  const activeCats =
    categories.filter((c) => c.status === 'active').length > 0
      ? categories.filter((c) => c.status === 'active')
      : DEFAULT_INVENTORY_CATEGORIES.map((c) => ({ ...c, ownerId: 'template', status: 'active' as const }));

  const firstCat = activeCats[0]?.name || 'Fashion Metal';
  const sunCat =
    activeCats.find((c) => c.slug === 'mens-sunglasses')?.name || "Men's Sunglasses";

  const template = {
    catalogName: 'MIDO OPTICS Eyewear Inventory',
    updatedAt: new Date().toISOString().slice(0, 10),
    products: [
      {
        sku: 'MDO-F205',
        modelName: 'FASHION 205',
        brand: 'MIDO',
        category: firstCat,
        size: '52-18-140',
        notes: 'إطار طبي عملي',
        variants: [
          { colorName: 'أسود × ذهبي', qty: 6, price: 950 },
          { colorName: 'هافان', qty: 4, price: 950 },
        ],
      },
      {
        sku: 'MDO-SUN108',
        modelName: 'SOLAR 108 Polarized',
        brand: 'MIDO SUN',
        category: sunCat,
        size: '54-17-142',
        notes: 'عدسات مستقطبة UV400',
        variants: [{ colorName: 'أسود مطفي', qty: 5, price: 1250 }],
      },
    ],
  };

  return JSON.stringify(template, null, 2);
}

export function mapGitHubItemsToImportRows(params: {
  items: GitHubCatalogCandidateItem[];
  existingModels: InvModel[];
  existingVariants: InvVariant[];
  categories: InvCategory[];
  defaultThreshold: number;
}): ExcelImportValidationResult {
  const rawRows: ExcelImportRowRaw[] = params.items.map((item, idx) => ({
    rowNumber: idx + 1,
    sku: item.sku,
    modelName: item.modelName,
    brand: item.brand,
    category: item.category,
    colorName: item.colorName,
    qty: item.qty,
    price: item.price,
    lowStockThreshold: params.defaultThreshold,
    size: item.size,
    barcode: item.barcode || '',
    notes: item.notes || '',
  }));

  return validateExcelImportRows({
    rawRows,
    existingModels: params.existingModels,
    existingVariants: params.existingVariants,
    categories: params.categories,
    defaultThreshold: params.defaultThreshold,
  });
}
