import type {
  BranchMapping,
  BranchMatchBasis,
  BranchRecord,
  CarMapping,
  CarMappingStatus,
  CarRecord,
  SynonymEntry,
} from './types';

export const DEFAULT_SYNONYMS: SynonymEntry[] = [
  { id: 'syn-toyota', canonical: 'toyota', aliases: ['تويوتا', 'تيوتا', 'toyota'] },
  { id: 'syn-camry', canonical: 'camry', aliases: ['كامري', 'كامرى', 'camry'] },
  { id: 'syn-corolla', canonical: 'corolla', aliases: ['كورولا', 'كرولا', 'corolla'] },
  { id: 'syn-yaris', canonical: 'yaris', aliases: ['يارس', 'ياريس', 'yaris'] },
  { id: 'syn-hyundai', canonical: 'hyundai', aliases: ['هيونداي', 'هونداي', 'hyundai'] },
  { id: 'syn-elantra', canonical: 'elantra', aliases: ['النترا', 'إلنترا', 'الانترا', 'elantra'] },
  { id: 'syn-accent', canonical: 'accent', aliases: ['اكسنت', 'أكسنت', 'اكسينت', 'accent'] },
  { id: 'syn-sonata', canonical: 'sonata', aliases: ['سوناتا', 'sonata'] },
  { id: 'syn-nissan', canonical: 'nissan', aliases: ['نيسان', 'nissan'] },
  { id: 'syn-sunny', canonical: 'sunny', aliases: ['صني', 'صنى', 'sunny'] },
  { id: 'syn-altima', canonical: 'altima', aliases: ['التيما', 'ألتيما', 'altima'] },
  { id: 'syn-kia', canonical: 'kia', aliases: ['كيا', 'kia'] },
  { id: 'syn-pegas', canonical: 'pegas', aliases: ['بيجاس', 'بيقاس', 'pegas'] },
  { id: 'syn-k5', canonical: 'k5', aliases: ['كي 5', 'كي5', 'k5'] },
  { id: 'syn-ford', canonical: 'ford', aliases: ['فورد', 'ford'] },
  { id: 'syn-taurus', canonical: 'taurus', aliases: ['تورس', 'توروس', 'taurus'] },
  { id: 'syn-chevrolet', canonical: 'chevrolet', aliases: ['شيفروليه', 'شفروليه', 'شفر', 'chevrolet', 'chevy'] },
  { id: 'syn-tahoe', canonical: 'tahoe', aliases: ['تاهو', 'tahoe'] },
  { id: 'syn-gmc', canonical: 'gmc', aliases: ['جمس', 'جي ام سي', 'gmc'] },
  { id: 'syn-yukon', canonical: 'yukon', aliases: ['يوكن', 'يوكون', 'yukon'] },
  { id: 'syn-mg', canonical: 'mg', aliases: ['ام جي', 'إم جي', 'mg'] },
  { id: 'syn-changan', canonical: 'changan', aliases: ['شانجان', 'شنجان', 'changan'] },
  { id: 'syn-alsvin', canonical: 'alsvin', aliases: ['السفن', 'السفين', 'alsvin'] },
  { id: 'syn-geely', canonical: 'geely', aliases: ['جيلي', 'جيلى', 'geely'] },
  { id: 'syn-emgrand', canonical: 'emgrand', aliases: ['امجراند', 'إمجراند', 'emgrand'] },
  { id: 'syn-mazda', canonical: 'mazda', aliases: ['مازدا', 'mazda'] },
  { id: 'syn-sedan', canonical: 'sedan', aliases: ['سيدان', 'sedan', 'اقتصادية', 'economy'] },
  { id: 'syn-suv', canonical: 'suv', aliases: ['دفع رباعي', 'عائلية', 'suv', 'جيب'] },
];

const STOP_WORDS = new Set([
  'موديل',
  'model',
  'سنة',
  'فئة',
  'سيارة',
  'car',
  'auto',
  'automatic',
  'اوتوماتيك',
  'أوتوماتيك',
  'اتوماتيك',
  'بنزين',
  'petrol',
  'gas',
  'standard',
  'ستاندر',
  'استاندر',
  'gl',
  'le',
  'se',
  'smart',
  'سمارت',
  'كومفورت',
  'comfort',
  'فل',
  'full',
  'نص',
  'mid',
]);

/**
 * Normalizes Arabic & English text:
 * - Lowercases Latin letters
 * - Removes Arabic diacritics (tashkeel) and tatweel
 * - Normalizes Alef variants (أ إ آ -> ا), Teh Marbuta (ة -> ه), Alef Maksura (ى -> ي)
 * - Converts Arabic-Indic numerals (٠-٩) to Western digits (0-9)
 * - Strips punctuation and extra whitespace
 */
export function normalizeVehicleText(raw: string): string {
  if (!raw) return '';
  let text = raw.toLowerCase();

  // Arabic-Indic digits to ASCII digits
  text = text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

  // Remove Arabic diacritics and tatweel
  text = text.replace(/[\u064B-\u065F\u0670\u0640]/g, '');

  // Normalize Arabic letters
  text = text
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');

  // Replace punctuation and symbols (including Arabic ، ؛ ؟) with space
  text = text.replace(/[^\u0621-\u064Aa-z0-9\s]/g, ' ');

  // Collapse whitespace
  return text.replace(/\s+/g, ' ').trim();
}

export function extractModelYear(text: string, explicitYear?: string | null): string | null {
  if (explicitYear && /^\d{4}$/.test(explicitYear.trim())) {
    return explicitYear.trim();
  }
  const normalized = normalizeVehicleText(text);
  const match = normalized.match(/\b(20\d{2}|19\d{2})\b/);
  return match ? match[1] : null;
}

export function extractCanonicalTokens(
  text: string,
  synonyms: SynonymEntry[],
  extraAliases: string[] = []
): string[] {
  const combinedText = [text, ...extraAliases].filter(Boolean).join(' ');
  let normalized = normalizeVehicleText(combinedText);

  const aliasPairs: Array<{ alias: string; canonical: string }> = [];
  for (const entry of synonyms) {
    const canonical = normalizeVehicleText(entry.canonical);
    for (const rawAlias of entry.aliases) {
      const alias = normalizeVehicleText(rawAlias);
      if (alias) {
        aliasPairs.push({ alias, canonical });
      }
    }
  }
  aliasPairs.sort((a, b) => b.alias.length - a.alias.length);

  for (const { alias, canonical } of aliasPairs) {
    if (alias.includes(' ')) {
      const pattern = new RegExp(`(^|\\s)${escapeRegex(alias)}(?=\\s|$)`, 'g');
      normalized = normalized.replace(pattern, `$1${canonical}`);
    }
  }

  const singleAliasMap = new Map<string, string>();
  for (const { alias, canonical } of aliasPairs) {
    if (!alias.includes(' ')) {
      singleAliasMap.set(alias, canonical);
    }
  }

  const rawTokens = normalized.split(' ').filter(Boolean);
  const out = new Set<string>();

  for (const token of rawTokens) {
    if (/^(20\d{2}|19\d{2})$/.test(token)) continue;
    const mapped = singleAliasMap.get(token) ?? token;
    if (STOP_WORDS.has(mapped) || STOP_WORDS.has(token)) continue;
    out.add(mapped);
  }

  return Array.from(out);
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface CarMatchSuggestion {
  rgCar: CarRecord;
  score: number; // 0..100
  yearMatches: boolean | null; // null if one side lacks year
  categoryMatches: boolean | null;
  specsConflict: boolean;
  reason: string;
}

/**
 * Ranks candidate Rental Gate cars for a Maqam car using multi-attribute signals:
 * 1) Official/exact ID, 2) Brand & Model & Synonyms, 3) Model Year, 4) Category & Specs (transmission/fuel/seats).
 * IMPORTANT: Suggestions are NEVER auto-confirmed.
 */
export function suggestCarMatches(
  maqamCar: CarRecord,
  rgCars: CarRecord[],
  synonyms: SynonymEntry[]
): CarMatchSuggestion[] {
  const mText = [maqamCar.name, maqamCar.nameAr, maqamCar.nameEn, maqamCar.brand, maqamCar.model]
    .filter(Boolean)
    .join(' ');
  const mYear = extractModelYear(mText, maqamCar.modelYear);
  const mTokens = extractCanonicalTokens(mText, synonyms, maqamCar.aliases);
  const mCat = maqamCar.category ? normalizeVehicleText(maqamCar.category) : null;
  const mBrand = maqamCar.brand ? extractCanonicalTokens(maqamCar.brand, synonyms)[0] ?? null : null;
  const mModel = maqamCar.model ? extractCanonicalTokens(maqamCar.model, synonyms)[0] ?? null : null;

  const suggestions: CarMatchSuggestion[] = [];

  for (const rgCar of rgCars) {
    const exactIdMatch =
      Boolean(maqamCar.id && rgCar.id) &&
      maqamCar.id.trim().toLowerCase() === rgCar.id.trim().toLowerCase();

    const rText = [rgCar.name, rgCar.nameAr, rgCar.nameEn, rgCar.brand, rgCar.model]
      .filter(Boolean)
      .join(' ');
    const rYear = extractModelYear(rText, rgCar.modelYear);
    const rTokens = extractCanonicalTokens(rText, synonyms, rgCar.aliases);
    const rCat = rgCar.category ? normalizeVehicleText(rgCar.category) : null;
    const rBrand = rgCar.brand ? extractCanonicalTokens(rgCar.brand, synonyms)[0] ?? null : null;
    const rModel = rgCar.model ? extractCanonicalTokens(rgCar.model, synonyms)[0] ?? null : null;

    const mSet = new Set(mTokens);
    const rSet = new Set(rTokens);
    let intersection = 0;
    for (const t of mSet) {
      if (rSet.has(t)) intersection++;
    }

    const union = new Set([...mSet, ...rSet]).size;
    const minLen = Math.min(mSet.size, rSet.size);
    const jaccard = union > 0 ? intersection / union : 0;
    const containment = minLen > 0 ? intersection / minLen : 0;

    let score = Math.round((jaccard * 0.45 + containment * 0.55) * 70);
    const reasons: string[] = [];
    let specsConflict = false;

    if (exactIdMatch) {
      score = Math.min(100, score + 35);
      reasons.push('تطابق المعرف الرسمي');
    }

    if (mBrand && rBrand) {
      if (mBrand === rBrand) {
        score = Math.min(100, score + 8);
        reasons.push(`تطابق الماركة (${mBrand})`);
      } else {
        score = Math.max(0, score - 25);
        specsConflict = true;
        reasons.push(`اختلاف الماركة (${mBrand} ≠ ${rBrand})`);
      }
    }

    if (mModel && rModel) {
      if (mModel === rModel) {
        score = Math.min(100, score + 10);
        reasons.push(`تطابق الموديل (${mModel})`);
      } else {
        score = Math.max(0, score - 25);
        specsConflict = true;
        reasons.push(`اختلاف الموديل (${mModel} ≠ ${rModel})`);
      }
    }

    if (intersection > 0) {
      reasons.push(`تطابق ${intersection} كلمة مفتاحية/مرادف`);
    }

    let yearMatches: boolean | null = null;
    if (mYear && rYear) {
      if (mYear === rYear) {
        yearMatches = true;
        score = Math.min(100, score + 20);
        reasons.push(`نفس سنة الموديل (${mYear})`);
      } else {
        yearMatches = false;
        specsConflict = true;
        score = Math.max(0, score - 45);
        reasons.push(`اختلاف سنة الموديل (${mYear} ≠ ${rYear})`);
      }
    }

    let categoryMatches: boolean | null = null;
    if (mCat && rCat) {
      const mCatTokens = extractCanonicalTokens(mCat, synonyms);
      const rCatTokens = extractCanonicalTokens(rCat, synonyms);
      const catOverlap = mCatTokens.some((t) => rCatTokens.includes(t)) || mCat === rCat;
      categoryMatches = catOverlap;
      if (catOverlap) {
        score = Math.min(100, score + 5);
        reasons.push('تطابق الفئة');
      } else {
        score = Math.max(0, score - 12);
        reasons.push('اختلاف الفئة');
      }
    }

    // Spec comparison (transmission, fuelType, seats) if present on both
    if (maqamCar.transmission && rgCar.transmission) {
      if (normalizeVehicleText(maqamCar.transmission) === normalizeVehicleText(rgCar.transmission)) {
        score = Math.min(100, score + 3);
      } else {
        score = Math.max(0, score - 10);
        specsConflict = true;
        reasons.push('اختلاف ناقل الحركة');
      }
    }
    if (maqamCar.seats && rgCar.seats && maqamCar.seats !== rgCar.seats) {
      score = Math.max(0, score - 8);
      specsConflict = true;
      reasons.push(`اختلاف عدد المقاعد (${maqamCar.seats} ≠ ${rgCar.seats})`);
    }

    if (score >= 30) {
      suggestions.push({
        rgCar,
        score,
        yearMatches,
        categoryMatches,
        specsConflict,
        reason: reasons.join(' · ') || 'تشابه جزئي في الاسم',
      });
    }
  }

  return suggestions.sort((a, b) => b.score - a.score);
}

export interface EvaluatedCarMappingRow {
  maqamCar: CarRecord;
  existingMapping: CarMapping | null;
  bestSuggestion: CarMatchSuggestion | null;
  status: CarMappingStatus;
  confidenceScore: number;
  reason: string;
  conflictDetail: string | null;
  allowedForSync: boolean;
}

/**
 * Phase 4 Car Mapping Engine:
 * Evaluates every Maqam car into one of 5 explicit states:
 * - Matched (confirmed & free of conflicts)
 * - Conflict (duplicate RG target claimed by multiple Maqam cars OR year/brand conflict on an existing link)
 * - Possible Match (strong suggestion >= 75% awaiting human approval)
 * - Needs Review (moderate suggestion 40-74% or manually saved but unconfirmed)
 * - Unmatched (no candidate or explicitly rejected)
 * STRICT RULE: allowedForSync is true ONLY when status === 'Matched' AND confirmed === true AND !rejected.
 */
export function evaluateCarMappings(
  maqamCars: CarRecord[],
  rgCars: CarRecord[],
  existingMappings: CarMapping[],
  synonyms: SynonymEntry[]
): EvaluatedCarMappingRow[] {
  const mappingByMaqamId = new Map<string, CarMapping>();
  const rgClaimants = new Map<string, string[]>();

  for (const cm of existingMappings) {
    mappingByMaqamId.set(cm.maqamCarId, cm);
    if (cm.rgCarId && !cm.rejected) {
      const list = rgClaimants.get(cm.rgCarId) ?? [];
      list.push(cm.maqamCarId);
      rgClaimants.set(cm.rgCarId, list);
    }
  }

  const rgById = new Map(rgCars.map((c) => [c.id, c]));

  return maqamCars.map((maqamCar) => {
    const existing = mappingByMaqamId.get(maqamCar.id) ?? null;
    const suggestions = suggestCarMatches(maqamCar, rgCars, synonyms);
    const bestSuggestion = suggestions[0] ?? null;

    if (existing?.rejected) {
      return {
        maqamCar,
        existingMapping: existing,
        bestSuggestion,
        status: 'Unmatched',
        confidenceScore: 0,
        reason: 'تم رفض الربط يدوياً — مستبعد من التحديث',
        conflictDetail: null,
        allowedForSync: false,
      };
    }

    if (existing && existing.rgCarId) {
      const claimants = rgClaimants.get(existing.rgCarId) ?? [];
      const linkedRg = rgById.get(existing.rgCarId);
      const mYear = extractModelYear(maqamCar.name, maqamCar.modelYear);
      const rYear = linkedRg ? extractModelYear(linkedRg.name, linkedRg.modelYear) : existing.rgYear;

      if (claimants.length > 1) {
        return {
          maqamCar,
          existingMapping: existing,
          bestSuggestion,
          status: 'Conflict',
          confidenceScore: existing.confidenceScore,
          reason: 'تعارض: نفس سيارة Rental Gate مرتبطة بأكثر من سيارة في المقام',
          conflictDetail: `السيارة المستهدفة (${existing.rgCarName}) مرتبطة بـ ${claimants.length} سيارات في المقام.`,
          allowedForSync: false,
        };
      }

      if (mYear && rYear && mYear !== rYear) {
        return {
          maqamCar,
          existingMapping: existing,
          bestSuggestion,
          status: 'Conflict',
          confidenceScore: Math.min(existing.confidenceScore, 45),
          reason: `تعارض سنة الموديل (${mYear} في المقام ≠ ${rYear} في Rental Gate)`,
          conflictDetail: 'يُمنع تحديث المخزون عند اختلاف سنة الموديل حتى تصحيح الربط.',
          allowedForSync: false,
        };
      }

      if (existing.confirmed) {
        return {
          maqamCar,
          existingMapping: existing,
          bestSuggestion,
          status: 'Matched',
          confidenceScore: existing.confidenceScore,
          reason: existing.matchReason || 'مطابقة مؤكدة يدوياً',
          conflictDetail: null,
          allowedForSync: true,
        };
      }

      return {
        maqamCar,
        existingMapping: existing,
        bestSuggestion,
        status: 'Needs Review',
        confidenceScore: existing.confidenceScore,
        reason: existing.matchReason || 'ربط محفوظ غير مؤكد — يتطلب اعتماداً يدوياً',
        conflictDetail: null,
        allowedForSync: false,
      };
    }

    if (bestSuggestion) {
      if (bestSuggestion.specsConflict) {
        return {
          maqamCar,
          existingMapping: null,
          bestSuggestion,
          status: 'Needs Review',
          confidenceScore: bestSuggestion.score,
          reason: `اقتراح يحتاج مراجعة (${bestSuggestion.reason})`,
          conflictDetail: null,
          allowedForSync: false,
        };
      }
      if (bestSuggestion.score >= 75) {
        return {
          maqamCar,
          existingMapping: null,
          bestSuggestion,
          status: 'Possible Match',
          confidenceScore: bestSuggestion.score,
          reason: `تطابق محتمل (${bestSuggestion.score}%): ${bestSuggestion.reason}`,
          conflictDetail: null,
          allowedForSync: false,
        };
      }
      return {
        maqamCar,
        existingMapping: null,
        bestSuggestion,
        status: 'Needs Review',
        confidenceScore: bestSuggestion.score,
        reason: `تطابق جزئي يحتاج مراجعة (${bestSuggestion.score}%): ${bestSuggestion.reason}`,
        conflictDetail: null,
        allowedForSync: false,
      };
    }

    return {
      maqamCar,
      existingMapping: null,
      bestSuggestion: null,
      status: 'Unmatched',
      confidenceScore: 0,
      reason: 'لا يوجد تطابق تلقائي في Rental Gate — اربط يدوياً أو اتركها مستبعدة',
      conflictDetail: null,
      allowedForSync: false,
    };
  });
}

function stripArabicDefiniteArticle(word: string): string {
  if (word.startsWith('ال') && word.length > 3) {
    return word.slice(2);
  }
  return word;
}

/**
 * Suggests best branch match between Maqam and Rental Gate branches
 * without auto-confirming. (Preserved signature for backward compatibility.)
 */
export function suggestBranchMatch(
  maqamBranchName: string,
  rgBranches: Array<{ id: string; name: string }>
): { id: string; name: string; score: number } | null {
  const mNorm = normalizeVehicleText(maqamBranchName);
  const mTokens = new Set(
    mNorm
      .split(' ')
      .filter((w) => w.length > 1)
      .map(stripArabicDefiniteArticle)
  );

  let best: { id: string; name: string; score: number } | null = null;

  for (const rg of rgBranches) {
    const rNorm = normalizeVehicleText(rg.name);
    if (mNorm === rNorm) {
      return { id: rg.id, name: rg.name, score: 100 };
    }
    const rTokens = new Set(
      rNorm
        .split(' ')
        .filter((w) => w.length > 1)
        .map(stripArabicDefiniteArticle)
    );
    let common = 0;
    for (const t of mTokens) {
      if (rTokens.has(t)) common++;
    }
    const minLen = Math.max(Math.min(mTokens.size, rTokens.size), 1);
    const totalLen = Math.max(mTokens.size + rTokens.size, 1);
    const containment = common / minLen;
    const dice = (2 * common) / totalLen;
    const score = Math.round((containment * 0.65 + dice * 0.35) * 100);
    if (score >= 40 && (!best || score > best.score)) {
      best = { id: rg.id, name: rg.name, score };
    }
  }

  return best;
}

export interface StructuredBranchSuggestion {
  rgBranch: BranchRecord;
  score: number;
  basis: BranchMatchBasis;
  reason: string;
}

/**
 * Phase 2 Structured Branch Matching:
 * Evaluates official Branch ID, Company, City, Address, AND Arabic/English name —
 * never relying solely on name similarity.
 */
export function suggestBranchMatchStructured(
  maqamBranch: BranchRecord,
  rgBranches: BranchRecord[]
): StructuredBranchSuggestion | null {
  let best: StructuredBranchSuggestion | null = null;

  const mCity = maqamBranch.city ? normalizeVehicleText(maqamBranch.city) : '';
  const mCompany = maqamBranch.companyName ? normalizeVehicleText(maqamBranch.companyName) : '';
  const mAddress = maqamBranch.address ? normalizeVehicleText(maqamBranch.address) : '';
  const mNameComposite = [maqamBranch.name, maqamBranch.nameAr, maqamBranch.nameEn]
    .filter(Boolean)
    .join(' ');

  for (const rg of rgBranches) {
    const reasons: string[] = [];
    let score = 0;
    let basis: BranchMatchBasis = 'company_city_address';

    // 1. Official ID match
    if (
      maqamBranch.id &&
      rg.id &&
      maqamBranch.id.trim().toLowerCase() === rg.id.trim().toLowerCase()
    ) {
      return {
        rgBranch: rg,
        score: 100,
        basis: 'official_id',
        reason: `تطابق المعرف الرسمي للفرع (${rg.id})`,
      };
    }

    // 2. City match (strong structural anchor; mismatched cities heavily penalized)
    const rCity = rg.city ? normalizeVehicleText(rg.city) : '';
    if (mCity && rCity) {
      if (mCity === rCity || mCity.includes(rCity) || rCity.includes(mCity)) {
        score += 35;
        reasons.push(`نفس المدينة (${maqamBranch.city})`);
      } else {
        score -= 40;
        reasons.push(`اختلاف المدينة (${maqamBranch.city} ≠ ${rg.city})`);
      }
    }

    // 3. Company match
    const rCompany = rg.companyName ? normalizeVehicleText(rg.companyName) : '';
    if (mCompany && rCompany) {
      if (mCompany === rCompany || mCompany.includes(rCompany) || rCompany.includes(mCompany)) {
        score += 15;
        reasons.push('نفس الشركة المشغلة');
      }
    }

    // 4. Address overlap
    const rAddress = rg.address ? normalizeVehicleText(rg.address) : '';
    if (mAddress && rAddress) {
      const mAddrTokens = new Set(mAddress.split(' ').filter((w) => w.length > 2));
      const rAddrTokens = new Set(rAddress.split(' ').filter((w) => w.length > 2));
      let addrCommon = 0;
      for (const t of mAddrTokens) {
        if (rAddrTokens.has(t)) addrCommon++;
      }
      if (addrCommon > 0) {
        score += Math.min(20, addrCommon * 10);
        reasons.push('تشابه العنوان');
      }
    }

    // 5. Arabic + English name similarity (weighted max 35 pts, never sole factor when city conflicts)
    const rNameComposite = [rg.name, rg.nameAr, rg.nameEn].filter(Boolean).join(' ');
    const nameMatch = suggestBranchMatch(mNameComposite, [{ id: rg.id, name: rNameComposite }]);
    if (nameMatch) {
      score += Math.round(nameMatch.score * 0.35);
      reasons.push(`تشابه الاسم (${nameMatch.score}%)`);
    }

    const clamped = Math.max(0, Math.min(99, score));
    if (clamped >= 40 && (!best || clamped > best.score)) {
      best = {
        rgBranch: rg,
        score: clamped,
        basis,
        reason: reasons.join(' · ') || 'تطابق هيكلي',
      };
    }
  }

  return best;
}
