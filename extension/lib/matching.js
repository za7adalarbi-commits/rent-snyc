// Maqam – Rental Gate Inventory Sync | Arabic/English Matching & Synonym Engine

export const DEFAULT_SYNONYMS = [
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
  { id: 'syn-ford', canonical: 'ford', aliases: ['فورد', 'ford'] },
  { id: 'syn-taurus', canonical: 'taurus', aliases: ['تورس', 'توروس', 'taurus'] },
  { id: 'syn-gmc', canonical: 'gmc', aliases: ['جمس', 'جي ام سي', 'gmc'] },
  { id: 'syn-yukon', canonical: 'yukon', aliases: ['يوكن', 'يوكون', 'yukon'] },
  { id: 'syn-changan', canonical: 'changan', aliases: ['شانجان', 'شنجان', 'changan'] },
  { id: 'syn-alsvin', canonical: 'alsvin', aliases: ['السفن', 'السفين', 'alsvin'] },
  { id: 'syn-mg', canonical: 'mg', aliases: ['ام جي', 'إم جي', 'mg'] },
];

const STOP_WORDS = new Set([
  'موديل', 'model', 'سنة', 'فئة', 'سيارة', 'car', 'auto', 'automatic',
  'اوتوماتيك', 'أوتوماتيك', 'اتوماتيك', 'بنزين', 'petrol', 'standard',
  'ستاندر', 'استاندر', 'gl', 'le', 'se', 'smart', 'سمارت', 'كومفورت', 'comfort',
]);

export function normalizeText(raw) {
  if (!raw) return '';
  let text = String(raw).toLowerCase();
  text = text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  text = text.replace(/[\u064B-\u065F\u0670\u0640]/g, '');
  text = text
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');
  text = text.replace(/[^\u0621-\u064Aa-z0-9\s]/g, ' ');
  return text.replace(/\s+/g, ' ').trim();
}

export function extractModelYear(text, explicitYear) {
  if (explicitYear && /^\d{4}$/.test(String(explicitYear).trim())) {
    return String(explicitYear).trim();
  }
  const match = normalizeText(text).match(/\b(20\d{2}|19\d{2})\b/);
  return match ? match[1] : null;
}

function stripDefinite(w) {
  return w.startsWith('ال') && w.length > 3 ? w.slice(2) : w;
}

export function extractCanonicalTokens(text, synonyms = DEFAULT_SYNONYMS, extraAliases = []) {
  const combined = [text, ...(extraAliases || [])].filter(Boolean).join(' ');
  let normalized = normalizeText(combined);
  const singleMap = new Map();

  for (const entry of synonyms) {
    const canonical = normalizeText(entry.canonical);
    for (const rawAlias of entry.aliases || []) {
      const alias = normalizeText(rawAlias);
      if (!alias) continue;
      if (alias.includes(' ')) {
        const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        normalized = normalized.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, 'g'), `$1${canonical}`);
      } else {
        singleMap.set(alias, canonical);
      }
    }
  }

  const out = new Set();
  for (const token of normalized.split(' ').filter(Boolean)) {
    if (/^(20\d{2}|19\d{2})$/.test(token)) continue;
    const mapped = singleMap.get(token) || token;
    if (STOP_WORDS.has(mapped) || STOP_WORDS.has(token)) continue;
    out.add(mapped);
  }
  return Array.from(out);
}

export function suggestCarMatches(maqamCar, rgCars, synonyms = DEFAULT_SYNONYMS) {
  const mYear = extractModelYear(maqamCar.name, maqamCar.modelYear);
  const mTokens = new Set(extractCanonicalTokens(maqamCar.name, synonyms, maqamCar.aliases));
  const mCat = maqamCar.category ? normalizeText(maqamCar.category) : null;

  const suggestions = [];
  for (const rgCar of rgCars) {
    const exactId = maqamCar.id && rgCar.id && String(maqamCar.id).toLowerCase() === String(rgCar.id).toLowerCase();
    const rYear = extractModelYear(rgCar.name, rgCar.modelYear);
    const rTokens = new Set(extractCanonicalTokens(rgCar.name, synonyms, rgCar.aliases));
    const rCat = rgCar.category ? normalizeText(rgCar.category) : null;

    let intersection = 0;
    for (const t of mTokens) if (rTokens.has(t)) intersection++;
    const union = new Set([...mTokens, ...rTokens]).size;
    const minLen = Math.min(mTokens.size, rTokens.size);
    const jaccard = union > 0 ? intersection / union : 0;
    const containment = minLen > 0 ? intersection / minLen : 0;

    let score = Math.round((jaccard * 0.45 + containment * 0.55) * 75);
    const reasons = [];
    if (exactId) { score = Math.min(100, score + 30); reasons.push('تطابق المعرف'); }
    if (intersection > 0) reasons.push(`تطابق ${intersection} مرادف`);

    let yearMatches = null;
    if (mYear && rYear) {
      if (mYear === rYear) { yearMatches = true; score = Math.min(100, score + 20); reasons.push(`نفس الموديل (${mYear})`); }
      else { yearMatches = false; score = Math.max(0, score - 45); reasons.push(`اختلاف الموديل (${mYear} ≠ ${rYear})`); }
    }

    if (mCat && rCat && mCat === rCat) {
      score = Math.min(100, score + 5);
      reasons.push('تطابق الفئة');
    }

    if (score >= 30) {
      suggestions.push({ rgCar, score, yearMatches, reason: reasons.join(' · ') || 'تشابه جزئي' });
    }
  }
  return suggestions.sort((a, b) => b.score - a.score);
}

export function suggestBranchMatch(maqamBranchName, rgBranches) {
  const mNorm = normalizeText(maqamBranchName);
  const mTokens = new Set(mNorm.split(' ').filter((w) => w.length > 1).map(stripDefinite));
  let best = null;
  for (const rg of rgBranches) {
    const rNorm = normalizeText(rg.name);
    if (mNorm === rNorm) return { id: rg.id, name: rg.name, score: 100 };
    const rTokens = new Set(rNorm.split(' ').filter((w) => w.length > 1).map(stripDefinite));
    let common = 0;
    for (const t of mTokens) if (rTokens.has(t)) common++;
    const containment = common / Math.max(Math.min(mTokens.size, rTokens.size), 1);
    const dice = (2 * common) / Math.max(mTokens.size + rTokens.size, 1);
    const score = Math.round((containment * 0.65 + dice * 0.35) * 100);
    if (score >= 40 && (!best || score > best.score)) {
      best = { id: rg.id, name: rg.name, score };
    }
  }
  return best;
}
