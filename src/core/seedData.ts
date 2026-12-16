import type {
  BranchMapping,
  BranchRecord,
  CarMapping,
  CarRecord,
  InventoryRecord,
  PersistedSyncState,
} from './types';
import { DEFAULT_SYNONYMS } from './matching';

export const SANDBOX_MAQAM_BRANCHES: BranchRecord[] = [
  { id: 'MQ-BR-01', name: 'فرع مكة المكرمة - العزيزية', city: 'مكة المكرمة' },
  { id: 'MQ-BR-02', name: 'مطار الملك عبدالعزيز الدولي - جدة', city: 'جدة' },
  { id: 'MQ-BR-03', name: 'فرع الرياض - طريق الملك فهد', city: 'الرياض' },
  { id: 'MQ-BR-04', name: 'مطار الأمير محمد بن عبدالعزيز - المدينة', city: 'المدينة المنورة' },
];

export const SANDBOX_RG_BRANCHES: BranchRecord[] = [
  { id: 'RG-BR-101', name: 'مكة - العزيزية', city: 'مكة المكرمة' },
  { id: 'RG-BR-102', name: 'جدة - مطار الملك عبدالعزيز (JED)', city: 'جدة' },
  { id: 'RG-BR-103', name: 'الرياض - العليا وطريق الملك فهد', city: 'الرياض' },
  { id: 'RG-BR-104', name: 'المدينة المنورة - المطار', city: 'المدينة المنورة' },
  { id: 'RG-BR-105', name: 'الدمام - مطار الملك فهد', city: 'الدمام' },
];

export const SANDBOX_MAQAM_CARS: CarRecord[] = [
  { id: 'MQ-CAR-01', name: 'Toyota Camry 2026', modelYear: '2026', category: 'سيدان متوسطة' },
  { id: 'MQ-CAR-02', name: 'Hyundai Elantra 2025', modelYear: '2025', category: 'سيدان مدمجة' },
  { id: 'MQ-CAR-03', name: 'Toyota Yaris 2025', modelYear: '2025', category: 'اقتصادية' },
  { id: 'MQ-CAR-04', name: 'Hyundai Accent 2026', modelYear: '2026', category: 'اقتصادية' },
  { id: 'MQ-CAR-05', name: 'Ford Taurus 2025', modelYear: '2025', category: 'سيدان كبيرة' },
  { id: 'MQ-CAR-06', name: 'GMC Yukon XL 2025', modelYear: '2025', category: 'عائلية دفع رباعي' },
  { id: 'MQ-CAR-07', name: 'Changan Alsvin 2025', modelYear: '2025', category: 'اقتصادية' },
];

export const SANDBOX_RG_CARS: CarRecord[] = [
  { id: 'RG-CAR-501', name: 'كامري GL موديل 2026', modelYear: '2026', category: 'سيدان متوسطة' },
  { id: 'RG-CAR-502', name: 'هيونداي إلنترا سمارت 2025', modelYear: '2025', category: 'سيدان مدمجة' },
  { id: 'RG-CAR-503', name: 'تويوتا يارس استاندر 2025', modelYear: '2025', category: 'اقتصادية' },
  { id: 'RG-CAR-504', name: 'أكسنت أوتوماتيك موديل 2026', modelYear: '2026', category: 'اقتصادية' },
  { id: 'RG-CAR-505', name: 'فورد تورس أمبيانتي 2025', modelYear: '2025', category: 'سيدان كبيرة' },
  { id: 'RG-CAR-506', name: 'جمس يوكن عائلي 2025', modelYear: '2025', category: 'عائلية دفع رباعي' },
  { id: 'RG-CAR-507', name: 'شانجان السفن 2025', modelYear: '2025', category: 'اقتصادية' },
  { id: 'RG-CAR-508', name: 'كيا بيجاس 2024', modelYear: '2024', category: 'اقتصادية' }, // RG-only: must stay untouched!
];

export const SANDBOX_MAQAM_INVENTORY: InventoryRecord[] = [
  { branchId: 'MQ-BR-01', branchName: 'فرع مكة المكرمة - العزيزية', carId: 'MQ-CAR-01', carName: 'Toyota Camry 2026', modelYear: '2026', category: 'سيدان متوسطة', availableCount: 5 },
  { branchId: 'MQ-BR-01', branchName: 'فرع مكة المكرمة - العزيزية', carId: 'MQ-CAR-02', carName: 'Hyundai Elantra 2025', modelYear: '2025', category: 'سيدان مدمجة', availableCount: 4 },
  { branchId: 'MQ-BR-01', branchName: 'فرع مكة المكرمة - العزيزية', carId: 'MQ-CAR-03', carName: 'Toyota Yaris 2025', modelYear: '2025', category: 'اقتصادية', availableCount: 8 },
  { branchId: 'MQ-BR-02', branchName: 'مطار الملك عبدالعزيز الدولي - جدة', carId: 'MQ-CAR-01', carName: 'Toyota Camry 2026', modelYear: '2026', category: 'سيدان متوسطة', availableCount: 6 },
  { branchId: 'MQ-BR-02', branchName: 'مطار الملك عبدالعزيز الدولي - جدة', carId: 'MQ-CAR-04', carName: 'Hyundai Accent 2026', modelYear: '2026', category: 'اقتصادية', availableCount: 7 },
  { branchId: 'MQ-BR-02', branchName: 'مطار الملك عبدالعزيز الدولي - جدة', carId: 'MQ-CAR-06', carName: 'GMC Yukon XL 2025', modelYear: '2025', category: 'عائلية دفع رباعي', availableCount: 3 },
  { branchId: 'MQ-BR-03', branchName: 'فرع الرياض - طريق الملك فهد', carId: 'MQ-CAR-05', carName: 'Ford Taurus 2025', modelYear: '2025', category: 'سيدان كبيرة', availableCount: 2 },
  { branchId: 'MQ-BR-04', branchName: 'مطار الأمير محمد بن عبدالعزيز - المدينة', carId: 'MQ-CAR-07', carName: 'Changan Alsvin 2025', modelYear: '2025', category: 'اقتصادية', availableCount: 5 },
];

export const SANDBOX_RG_INVENTORY: InventoryRecord[] = [
  { branchId: 'RG-BR-101', branchName: 'مكة - العزيزية', carId: 'RG-CAR-501', carName: 'كامري GL موديل 2026', modelYear: '2026', category: 'سيدان متوسطة', availableCount: 2 },
  { branchId: 'RG-BR-101', branchName: 'مكة - العزيزية', carId: 'RG-CAR-502', carName: 'هيونداي إلنترا سمارت 2025', modelYear: '2025', category: 'سيدان مدمجة', availableCount: 4 },
  { branchId: 'RG-BR-101', branchName: 'مكة - العزيزية', carId: 'RG-CAR-503', carName: 'تويوتا يارس استاندر 2025', modelYear: '2025', category: 'اقتصادية', availableCount: 5 },
  { branchId: 'RG-BR-102', branchName: 'جدة - مطار الملك عبدالعزيز (JED)', carId: 'RG-CAR-501', carName: 'كامري GL موديل 2026', modelYear: '2026', category: 'سيدان متوسطة', availableCount: 9 },
  { branchId: 'RG-BR-102', branchName: 'جدة - مطار الملك عبدالعزيز (JED)', carId: 'RG-CAR-504', carName: 'أكسنت أوتوماتيك موديل 2026', modelYear: '2026', category: 'اقتصادية', availableCount: 4 },
  { branchId: 'RG-BR-102', branchName: 'جدة - مطار الملك عبدالعزيز (JED)', carId: 'RG-CAR-506', carName: 'جمس يوكن عائلي 2025', modelYear: '2025', category: 'عائلية دفع رباعي', availableCount: 1 },
  { branchId: 'RG-BR-103', branchName: 'الرياض - العليا وطريق الملك فهد', carId: 'RG-CAR-505', carName: 'فورد تورس أمبيانتي 2025', modelYear: '2025', category: 'سيدان كبيرة', availableCount: 2 },
  // Present ONLY in Rental Gate — must NEVER be zeroed or deleted!
  { branchId: 'RG-BR-101', branchName: 'مكة - العزيزية', carId: 'RG-CAR-508', carName: 'كيا بيجاس 2024', modelYear: '2024', category: 'اقتصادية', availableCount: 6 },
];

export const INITIAL_BRANCH_MAPPINGS: BranchMapping[] = [
  {
    maqamBranchId: 'MQ-BR-01',
    maqamBranchName: 'فرع مكة المكرمة - العزيزية',
    rgBranchId: 'RG-BR-101',
    rgBranchName: 'مكة - العزيزية',
    confirmed: true,
    updatedAt: '2026-12-16T08:00:00.000Z',
  },
  {
    maqamBranchId: 'MQ-BR-02',
    maqamBranchName: 'مطار الملك عبدالعزيز الدولي - جدة',
    rgBranchId: 'RG-BR-102',
    rgBranchName: 'جدة - مطار الملك عبدالعزيز (JED)',
    confirmed: true,
    updatedAt: '2026-12-16T08:00:00.000Z',
  },
  {
    maqamBranchId: 'MQ-BR-03',
    maqamBranchName: 'فرع الرياض - طريق الملك فهد',
    rgBranchId: 'RG-BR-103',
    rgBranchName: 'الرياض - العليا وطريق الملك فهد',
    confirmed: true,
    updatedAt: '2026-12-16T08:00:00.000Z',
  },
];

export const INITIAL_CAR_MAPPINGS: CarMapping[] = [
  {
    maqamCarId: 'MQ-CAR-01',
    maqamCarName: 'Toyota Camry 2026',
    maqamYear: '2026',
    maqamCategory: 'سيدان متوسطة',
    rgCarId: 'RG-CAR-501',
    rgCarName: 'كامري GL موديل 2026',
    rgYear: '2026',
    rgCategory: 'سيدان متوسطة',
    confirmed: true,
    confidenceScore: 95,
    matchReason: 'تطابق المرادف (كامري/camry) · نفس سنة الموديل (2026) · تطابق الفئة',
    updatedAt: '2026-12-16T08:05:00.000Z',
  },
  {
    maqamCarId: 'MQ-CAR-02',
    maqamCarName: 'Hyundai Elantra 2025',
    maqamYear: '2025',
    maqamCategory: 'سيدان مدمجة',
    rgCarId: 'RG-CAR-502',
    rgCarName: 'هيونداي إلنترا سمارت 2025',
    rgYear: '2025',
    rgCategory: 'سيدان مدمجة',
    confirmed: true,
    confidenceScore: 98,
    matchReason: 'تطابق المرادف (هيونداي/إلنترا) · نفس سنة الموديل (2025)',
    updatedAt: '2026-12-16T08:06:00.000Z',
  },
  {
    maqamCarId: 'MQ-CAR-03',
    maqamCarName: 'Toyota Yaris 2025',
    maqamYear: '2025',
    maqamCategory: 'اقتصادية',
    rgCarId: 'RG-CAR-503',
    rgCarName: 'تويوتا يارس استاندر 2025',
    rgYear: '2025',
    rgCategory: 'اقتصادية',
    confirmed: true,
    confidenceScore: 98,
    matchReason: 'تطابق المرادف (تويوتا/يارس) · نفس سنة الموديل (2025)',
    updatedAt: '2026-12-16T08:07:00.000Z',
  },
  {
    maqamCarId: 'MQ-CAR-05',
    maqamCarName: 'Ford Taurus 2025',
    maqamYear: '2025',
    maqamCategory: 'سيدان كبيرة',
    rgCarId: 'RG-CAR-505',
    rgCarName: 'فورد تورس أمبيانتي 2025',
    rgYear: '2025',
    rgCategory: 'سيدان كبيرة',
    confirmed: true,
    confidenceScore: 96,
    matchReason: 'تطابق المرادف (فورد/تورس) · نفس سنة الموديل (2025)',
    updatedAt: '2026-12-16T08:08:00.000Z',
  },
];

export function createInitialState(): PersistedSyncState {
  return {
    mode: 'sandbox',
    maqamConnection: {
      baseUrl: 'https://elmakam.net/api/',
      endpointPath: 'cars/admin-filter/availability-count',
      authScheme: 'bearer',
      customHeaderName: 'Authorization',
      token: '',
      status: 'unconfigured',
      lastSuccessAt: null,
      lastError: null,
      lastHttpStatus: null,
    },
    rgConnection: {
      baseUrl: 'https://api.rentalgate.net/api/',
      endpointPath: '',
      authScheme: 'bearer',
      customHeaderName: 'X-API-Key',
      token: '',
      status: 'unconfigured',
      lastSuccessAt: null,
      lastError: null,
      lastHttpStatus: null,
    },
    maqamFields: {
      itemsPath: '',
      carIdField: '',
      carNameField: '',
      branchIdField: '',
      branchNameField: '',
      availableCountField: '',
      modelYearField: '',
      categoryField: '',
      totalPagesPath: '',
      confirmed: false,
    },
    rgEndpoints: {
      readInventoryPath: '',
      readMethod: 'GET',
      updateInventoryPath: '',
      updateMethod: 'PUT',
      updateBodyTemplate: '{"branchId":"{{branchId}}","carId":"{{carId}}","quantity":{{quantity}}}',
      itemsPath: '',
      carIdField: '',
      carNameField: '',
      branchIdField: '',
      branchNameField: '',
      quantityField: '',
      modelYearField: '',
      categoryField: '',
      docsConfirmed: false,
    },
    maqamBranches: SANDBOX_MAQAM_BRANCHES,
    rgBranches: SANDBOX_RG_BRANCHES,
    maqamCars: SANDBOX_MAQAM_CARS,
    rgCars: SANDBOX_RG_CARS,
    maqamInventory: SANDBOX_MAQAM_INVENTORY,
    rgInventory: SANDBOX_RG_INVENTORY,
    branchMappings: INITIAL_BRANCH_MAPPINGS,
    carMappings: INITIAL_CAR_MAPPINGS,
    synonyms: DEFAULT_SYNONYMS,
    autoSyncEnabled: false,
    autoSyncIntervalMinutes: 15,
    lastSyncAt: null,
    nextSyncAt: null,
    singleCarTestPassed: false,
    singleCarTestDetail: null,
    syncHistory: [],
    logs: [
      {
        id: 'log-init-1',
        timestamp: new Date().toISOString(),
        level: 'info',
        message: 'تم تهيئة نظام مزامنة المقام مع Rental Gate. وضع المعاينة الآمن مفعّل افتراضياً لحين توثيق الاتصال الحقيقي.',
      },
    ],
  };
}
