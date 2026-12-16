import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SYNONYMS,
  normalizeVehicleText,
  suggestCarMatches,
  suggestBranchMatch,
} from './matching';
import {
  computeDryRunPlan,
  maskToken,
  sanitizeMessage,
  SyncExecutionGuard,
  verifyReadBackCount,
} from './syncEngine';
import { inspectApiPayload, extractInventoryFromPayload } from './schemaInspector';
import { buildZipArchive, buildReportCsv, buildReportXlsx, crc32 } from './zipAndExcel';
import {
  SANDBOX_MAQAM_CARS,
  SANDBOX_RG_CARS,
  SANDBOX_MAQAM_INVENTORY,
  SANDBOX_RG_INVENTORY,
  INITIAL_BRANCH_MAPPINGS,
  INITIAL_CAR_MAPPINGS,
  SANDBOX_RG_BRANCHES,
} from './seedData';

test('Arabic/English normalization strips diacritics, punctuation, and unifies letters', () => {
  assert.equal(normalizeVehicleText('  تُويوتا — كامرى، 2026! '), 'تويوتا كامري 2026');
  assert.equal(normalizeVehicleText('أكسنت ٢٠٢٦'), 'اكسنت 2026');
});

test('Car matching accurately suggests Toyota Camry 2026 <-> كامري GL موديل 2026', () => {
  const maqamCamry = SANDBOX_MAQAM_CARS[0]; // Toyota Camry 2026
  const suggestions = suggestCarMatches(maqamCamry, SANDBOX_RG_CARS, DEFAULT_SYNONYMS);
  assert.ok(suggestions.length > 0);
  assert.equal(suggestions[0].rgCar.id, 'RG-CAR-501');
  assert.equal(suggestions[0].yearMatches, true);
  assert.ok(suggestions[0].score >= 70);
});

test('Car matching penalizes different model years to prevent wrong auto-matching', () => {
  const camry2026 = { id: 'm1', name: 'Toyota Camry 2026', modelYear: '2026', category: 'سيدان' };
  const camry2023 = { id: 'r1', name: 'كامري GL موديل 2023', modelYear: '2023', category: 'سيدان' };
  const camry2026Rg = { id: 'r2', name: 'كامري GL موديل 2026', modelYear: '2026', category: 'سيدان' };

  const suggestions = suggestCarMatches(camry2026, [camry2023, camry2026Rg], DEFAULT_SYNONYMS);
  assert.equal(suggestions[0].rgCar.id, 'r2');
  const oldSuggestion = suggestions.find((s) => s.rgCar.id === 'r1');
  if (oldSuggestion) {
    assert.equal(oldSuggestion.yearMatches, false);
    assert.ok(oldSuggestion.score < suggestions[0].score - 30);
  }
});

test('Branch suggestion identifies Arabic branch name correspondence', () => {
  const suggestion = suggestBranchMatch('مطار الأمير محمد بن عبدالعزيز - المدينة', SANDBOX_RG_BRANCHES);
  assert.ok(suggestion);
  assert.equal(suggestion.id, 'RG-BR-104');
});

test('Dry run replaces exact quantity, skips unchanged, excludes unmatched, and preserves RG-only cars', () => {
  const plan = computeDryRunPlan({
    maqamInventory: SANDBOX_MAQAM_INVENTORY,
    rgInventory: SANDBOX_RG_INVENTORY,
    branchMappings: INITIAL_BRANCH_MAPPINGS,
    carMappings: INITIAL_CAR_MAPPINGS,
    rgWriteConfigured: true,
  });

  // Toyota Camry 2026 in Makkah: Maqam=5, RG=2 -> target must be 5 (NOT 2+5=7)
  const camryMakkah = plan.find((i) => i.maqamBranchId === 'MQ-BR-01' && i.maqamCarId === 'MQ-CAR-01');
  assert.ok(camryMakkah);
  assert.equal(camryMakkah.currentRgCount, 2);
  assert.equal(camryMakkah.targetCount, 5);
  assert.equal(camryMakkah.diff, 3);
  assert.equal(camryMakkah.status, 'updated');
  assert.equal(camryMakkah.willUpdate, true);

  // Elantra in Makkah: Maqam=4, RG=4 -> unchanged
  const elantraMakkah = plan.find((i) => i.maqamBranchId === 'MQ-BR-01' && i.maqamCarId === 'MQ-CAR-02');
  assert.ok(elantraMakkah);
  assert.equal(elantraMakkah.status, 'unchanged');
  assert.equal(elantraMakkah.willUpdate, false);

  // Accent in Jeddah: car is NOT confirmed -> unmatched_car
  const accentJeddah = plan.find((i) => i.maqamBranchId === 'MQ-BR-02' && i.maqamCarId === 'MQ-CAR-04');
  assert.ok(accentJeddah);
  assert.equal(accentJeddah.status, 'unmatched_car');
  assert.equal(accentJeddah.willUpdate, false);

  // Madinah branch is NOT confirmed -> unmatched_branch
  const madinahAlsvin = plan.find((i) => i.maqamBranchId === 'MQ-BR-04');
  assert.ok(madinahAlsvin);
  assert.equal(madinahAlsvin.status, 'unmatched_branch');
  assert.equal(madinahAlsvin.willUpdate, false);

  // Kia Pegas 2024 exists ONLY in Rental Gate -> preserved untouched, NEVER zeroed!
  const rgOnlyPegas = plan.find((i) => i.rgCarId === 'RG-CAR-508');
  assert.ok(rgOnlyPegas);
  assert.equal(rgOnlyPegas.status, 'rg_only_preserved');
  assert.equal(rgOnlyPegas.targetCount, 6);
  assert.equal(rgOnlyPegas.willUpdate, false);
});

test('Dry run blocks updates for safety when Rental Gate write endpoint is not documented/confirmed', () => {
  const plan = computeDryRunPlan({
    maqamInventory: SANDBOX_MAQAM_INVENTORY,
    rgInventory: SANDBOX_RG_INVENTORY,
    branchMappings: INITIAL_BRANCH_MAPPINGS,
    carMappings: INITIAL_CAR_MAPPINGS,
    rgWriteConfigured: false,
  });

  const camryMakkah = plan.find((i) => i.maqamBranchId === 'MQ-BR-01' && i.maqamCarId === 'MQ-CAR-01');
  assert.ok(camryMakkah);
  assert.equal(camryMakkah.status, 'skipped_safety');
  assert.equal(camryMakkah.willUpdate, false);
});

test('SyncExecutionGuard prevents overlapping runs and duplicate key updates', () => {
  const guard = new SyncExecutionGuard();
  assert.equal(guard.acquireRun(), true);
  assert.equal(guard.acquireRun(), false); // blocked overlap
  assert.equal(guard.markKeyIfNew('RG-BR-101::RG-CAR-501', 5), true);
  assert.equal(guard.markKeyIfNew('RG-BR-101::RG-CAR-501', 5), false); // duplicate prevented
  guard.releaseRun();
  assert.equal(guard.acquireRun(), true);
});

test('Read-back verification enforces exact target confirmation', () => {
  assert.equal(verifyReadBackCount(5, 5).verified, true);
  assert.equal(verifyReadBackCount(5, 2).verified, false);
  assert.equal(verifyReadBackCount(5, null).verified, false);
});

test('Token masking and log sanitization never expose secrets', () => {
  const secret = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.secretpayload.sig12345';
  const masked = maskToken(secret);
  assert.ok(!masked.includes('secretpayload'));
  assert.ok(masked.includes('••••'));

  const sanitized = sanitizeMessage(`Auth failed with token ${secret}`, [secret]);
  assert.ok(!sanitized.includes(secret));
  assert.ok(sanitized.includes('[REDACTED_TOKEN]'));
});

test('Schema inspector discovers array paths, keys, and extracts confirmed fields', () => {
  const samplePayload = {
    data: {
      content: [
        {
          vehicleId: 42,
          vehicleTitle: 'Toyota Camry 2026',
          office: { id: 7, title: 'مكة العزيزية' },
          availableQty: 5,
          year: 2026,
        },
      ],
      totalPages: 3,
      totalElements: 120,
    },
  };

  const schema = inspectApiPayload(samplePayload);
  assert.equal(schema.itemsPath, 'data.content');
  assert.equal(schema.paginationHints.totalPagesPath, 'data.totalPages');
  assert.ok(schema.sampleKeys.includes('office.title'));

  const records = extractInventoryFromPayload(samplePayload, {
    itemsPath: 'data.content',
    carIdField: 'vehicleId',
    carNameField: 'vehicleTitle',
    branchIdField: 'office.id',
    branchNameField: 'office.title',
    countField: 'availableQty',
    modelYearField: 'year',
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].availableCount, 5);
  assert.equal(records[0].branchName, 'مكة العزيزية');
});

test('ZIP and XLSX builders produce valid PKZIP headers and Arabic CSV includes BOM', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

  const zip = buildZipArchive([
    { name: 'manifest.json', content: '{"manifest_version":3}' },
    { name: 'README.txt', content: 'مرحباً' },
  ]);
  assert.equal(zip[0], 0x50); // 'P'
  assert.equal(zip[1], 0x4b); // 'K'
  assert.equal(zip[2], 0x03);
  assert.equal(zip[3], 0x04);

  const sampleRow = [
    {
      id: '1',
      timestamp: '2026-12-16 10:00',
      branchName: 'مكة - العزيزية',
      maqamCarName: 'Toyota Camry 2026',
      rgCarName: 'كامري GL موديل 2026',
      previousRgCount: 2,
      newMaqamCount: 5,
      diff: 3,
      status: 'updated' as const,
      failureReason: null,
      verifiedByReadBack: true,
    },
  ];
  const csv = buildReportCsv(sampleRow);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('تم التحديث بنجاح'));

  const xlsx = buildReportXlsx(sampleRow);
  assert.equal(xlsx[0], 0x50);
  assert.equal(xlsx[1], 0x4b);
  assert.ok(xlsx.length > 400);
});
