// ═══════════════════════════════════════════════════════════════
// CONNECTOR 2036 — DATABASE SEED v2.0
// Reference data + Test data for AI-powered matching
// ═══════════════════════════════════════════════════════════════

import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

// ═══════════════════════════════════════════════════════════════
// REFERENCE DATA: Categories & Subcategories
// ═══════════════════════════════════════════════════════════════

const CATEGORIES = [
  {
    code: 'plumbing',
    nameRu: 'Сантехника',
    nameHe: 'אינסטלציה',
    nameEn: 'Plumbing',
    nameAr: 'سباكة',
    icon: '🔧',
    basePrice: 200,
    minPrice: 150,
    maxPrice: 800,
    keywords: ['сантехник', 'труба', 'кран', 'унитаз', 'течь', 'אינסטלטור', 'צינור', 'ברז', 'plumber', 'pipe', 'faucet', 'leak'],
    subcategories: [
      { code: 'plumbing_repair', nameRu: 'Ремонт сантехники', nameHe: 'תיקון אינסטלציה', nameEn: 'Plumbing Repair', basePrice: 200, estimatedHours: 1.5, keywords: ['ремонт', 'починить', 'תיקון', 'repair', 'fix'] },
      { code: 'plumbing_installation', nameRu: 'Установка сантехники', nameHe: 'התקנת אינסטלציה', nameEn: 'Plumbing Installation', basePrice: 300, estimatedHours: 2, keywords: ['установка', 'установить', 'התקנה', 'install'] },
      { code: 'plumbing_unclog', nameRu: 'Прочистка засоров', nameHe: 'פתיחת סתימות', nameEn: 'Unclogging', basePrice: 250, estimatedHours: 1, keywords: ['засор', 'прочистить', 'забился', 'סתימה', 'clog', 'blocked'] },
      { code: 'plumbing_leak', nameRu: 'Устранение течи', nameHe: 'תיקון נזילות', nameEn: 'Leak Repair', basePrice: 220, estimatedHours: 1, keywords: ['течь', 'протекает', 'נזילה', 'leak', 'drip'] },
      { code: 'plumbing_boiler', nameRu: 'Бойлер/водонагреватель', nameHe: 'דוד חימום', nameEn: 'Water Heater', basePrice: 350, estimatedHours: 2, keywords: ['бойлер', 'водонагреватель', 'דוד', 'boiler', 'water heater'] },
    ],
  },
  {
    code: 'electrical',
    nameRu: 'Электрика',
    nameHe: 'חשמל',
    nameEn: 'Electrical',
    nameAr: 'كهرباء',
    icon: '⚡',
    basePrice: 250,
    minPrice: 180,
    maxPrice: 1200,
    keywords: ['электрик', 'розетка', 'выключатель', 'свет', 'חשמלאי', 'שקע', 'מפסק', 'electrician', 'outlet', 'switch', 'light'],
    subcategories: [
      { code: 'electrical_repair', nameRu: 'Ремонт электрики', nameHe: 'תיקון חשמל', nameEn: 'Electrical Repair', basePrice: 250, estimatedHours: 1.5, keywords: ['ремонт', 'תיקון', 'repair'] },
      { code: 'electrical_installation', nameRu: 'Монтаж электрики', nameHe: 'התקנת חשמל', nameEn: 'Electrical Installation', basePrice: 350, estimatedHours: 3, keywords: ['монтаж', 'установка', 'התקנה', 'install'] },
      { code: 'electrical_outlet', nameRu: 'Розетки и выключатели', nameHe: 'שקעים ומפסקים', nameEn: 'Outlets & Switches', basePrice: 180, estimatedHours: 1, keywords: ['розетка', 'выключатель', 'שקע', 'מפסק', 'outlet', 'switch'] },
      { code: 'electrical_lighting', nameRu: 'Освещение', nameHe: 'תאורה', nameEn: 'Lighting', basePrice: 200, estimatedHours: 1.5, keywords: ['свет', 'люстра', 'лампа', 'תאורה', 'מנורה', 'light', 'lamp'] },
      { code: 'electrical_panel', nameRu: 'Электрощиток', nameHe: 'לוח חשמל', nameEn: 'Electrical Panel', basePrice: 400, estimatedHours: 2, keywords: ['щиток', 'автомат', 'לוח חשמל', 'panel', 'breaker'] },
    ],
  },
  {
    code: 'ac',
    nameRu: 'Кондиционеры',
    nameHe: 'מיזוג אוויר',
    nameEn: 'Air Conditioning',
    nameAr: 'تكييف',
    icon: '❄️',
    basePrice: 300,
    minPrice: 200,
    maxPrice: 1500,
    keywords: ['кондиционер', 'климат', 'מזגן', 'מיזוג', 'AC', 'air conditioner', 'cooling'],
    subcategories: [
      { code: 'ac_repair', nameRu: 'Ремонт кондиционера', nameHe: 'תיקון מזגן', nameEn: 'AC Repair', basePrice: 300, estimatedHours: 2, keywords: ['ремонт', 'не работает', 'תיקון', 'repair'] },
      { code: 'ac_installation', nameRu: 'Установка кондиционера', nameHe: 'התקנת מזגן', nameEn: 'AC Installation', basePrice: 500, estimatedHours: 4, keywords: ['установка', 'монтаж', 'התקנה', 'install'] },
      { code: 'ac_cleaning', nameRu: 'Чистка кондиционера', nameHe: 'ניקוי מזגן', nameEn: 'AC Cleaning', basePrice: 200, estimatedHours: 1, keywords: ['чистка', 'почистить', 'ניקוי', 'clean'] },
      { code: 'ac_gas', nameRu: 'Заправка фреоном', nameHe: 'מילוי גז', nameEn: 'Refrigerant Refill', basePrice: 350, estimatedHours: 1.5, keywords: ['фреон', 'газ', 'заправка', 'גז', 'refrigerant', 'gas'] },
    ],
  },
  {
    code: 'locksmith',
    nameRu: 'Замки и двери',
    nameHe: 'מנעולן',
    nameEn: 'Locksmith',
    nameAr: 'أقفال',
    icon: '🔐',
    basePrice: 250,
    minPrice: 150,
    maxPrice: 800,
    keywords: ['замок', 'дверь', 'ключ', 'מנעול', 'דלת', 'מפתח', 'lock', 'door', 'key'],
    subcategories: [
      { code: 'locksmith_open', nameRu: 'Вскрытие замка', nameHe: 'פתיחת דלת', nameEn: 'Lock Opening', basePrice: 300, estimatedHours: 0.5, keywords: ['вскрыть', 'открыть', 'заперся', 'פתיחה', 'open', 'locked out'] },
      { code: 'locksmith_replace', nameRu: 'Замена замка', nameHe: 'החלפת מנעול', nameEn: 'Lock Replacement', basePrice: 350, estimatedHours: 1, keywords: ['замена', 'поменять', 'החלפה', 'replace'] },
      { code: 'locksmith_install', nameRu: 'Установка замка', nameHe: 'התקנת מנעול', nameEn: 'Lock Installation', basePrice: 300, estimatedHours: 1.5, keywords: ['установка', 'התקנה', 'install'] },
      { code: 'locksmith_repair', nameRu: 'Ремонт замка', nameHe: 'תיקון מנעול', nameEn: 'Lock Repair', basePrice: 200, estimatedHours: 1, keywords: ['ремонт', 'תיקון', 'repair'] },
    ],
  },
  {
    code: 'appliances',
    nameRu: 'Бытовая техника',
    nameHe: 'מכשירי חשמל',
    nameEn: 'Home Appliances',
    nameAr: 'أجهزة منزلية',
    icon: '🏠',
    basePrice: 250,
    minPrice: 150,
    maxPrice: 600,
    keywords: ['стиральная', 'холодильник', 'посудомойка', 'духовка', 'מכונת כביסה', 'מקרר', 'washing', 'refrigerator', 'dishwasher', 'oven'],
    subcategories: [
      { code: 'appliances_washing', nameRu: 'Стиральная машина', nameHe: 'מכונת כביסה', nameEn: 'Washing Machine', basePrice: 250, estimatedHours: 1.5, keywords: ['стиральная', 'машинка', 'מכונת כביסה', 'washing'] },
      { code: 'appliances_fridge', nameRu: 'Холодильник', nameHe: 'מקרר', nameEn: 'Refrigerator', basePrice: 300, estimatedHours: 2, keywords: ['холодильник', 'מקרר', 'fridge', 'refrigerator'] },
      { code: 'appliances_dishwasher', nameRu: 'Посудомоечная машина', nameHe: 'מדיח כלים', nameEn: 'Dishwasher', basePrice: 250, estimatedHours: 1.5, keywords: ['посудомойка', 'מדיח', 'dishwasher'] },
      { code: 'appliances_oven', nameRu: 'Духовка/плита', nameHe: 'תנור/כיריים', nameEn: 'Oven/Stove', basePrice: 280, estimatedHours: 1.5, keywords: ['духовка', 'плита', 'תנור', 'כיריים', 'oven', 'stove'] },
      { code: 'appliances_dryer', nameRu: 'Сушильная машина', nameHe: 'מייבש כביסה', nameEn: 'Dryer', basePrice: 250, estimatedHours: 1.5, keywords: ['сушилка', 'сушильная', 'מייבש', 'dryer'] },
    ],
  },
  {
    code: 'cleaning',
    nameRu: 'Уборка',
    nameHe: 'ניקיון',
    nameEn: 'Cleaning',
    nameAr: 'تنظيف',
    icon: '🧹',
    basePrice: 150,
    minPrice: 100,
    maxPrice: 500,
    keywords: ['уборка', 'клининг', 'почистить', 'ניקיון', 'לנקות', 'cleaning', 'clean'],
    subcategories: [
      { code: 'cleaning_regular', nameRu: 'Регулярная уборка', nameHe: 'ניקיון שוטף', nameEn: 'Regular Cleaning', basePrice: 150, estimatedHours: 3, keywords: ['уборка', 'регулярная', 'ניקיון', 'cleaning'] },
      { code: 'cleaning_deep', nameRu: 'Генеральная уборка', nameHe: 'ניקיון יסודי', nameEn: 'Deep Cleaning', basePrice: 300, estimatedHours: 6, keywords: ['генеральная', 'глубокая', 'יסודי', 'deep'] },
      { code: 'cleaning_after_construction', nameRu: 'После ремонта', nameHe: 'ניקיון אחרי שיפוץ', nameEn: 'Post-Construction', basePrice: 400, estimatedHours: 8, keywords: ['после ремонта', 'стройка', 'אחרי שיפוץ', 'construction'] },
      { code: 'cleaning_windows', nameRu: 'Мытьё окон', nameHe: 'ניקוי חלונות', nameEn: 'Window Cleaning', basePrice: 200, estimatedHours: 2, keywords: ['окна', 'חלונות', 'windows'] },
    ],
  },
  {
    code: 'moving',
    nameRu: 'Переезды',
    nameHe: 'הובלות',
    nameEn: 'Moving',
    nameAr: 'نقل',
    icon: '📦',
    basePrice: 400,
    minPrice: 250,
    maxPrice: 2000,
    keywords: ['переезд', 'перевозка', 'грузчики', 'הובלה', 'סבלים', 'moving', 'movers'],
    subcategories: [
      { code: 'moving_apartment', nameRu: 'Квартирный переезд', nameHe: 'הובלת דירה', nameEn: 'Apartment Moving', basePrice: 500, estimatedHours: 6, keywords: ['квартира', 'דירה', 'apartment'] },
      { code: 'moving_office', nameRu: 'Офисный переезд', nameHe: 'הובלת משרד', nameEn: 'Office Moving', basePrice: 800, estimatedHours: 8, keywords: ['офис', 'משרד', 'office'] },
      { code: 'moving_furniture', nameRu: 'Перевозка мебели', nameHe: 'הובלת רהיטים', nameEn: 'Furniture Moving', basePrice: 350, estimatedHours: 3, keywords: ['мебель', 'רהיטים', 'furniture'] },
      { code: 'moving_piano', nameRu: 'Перевозка пианино', nameHe: 'הובלת פסנתר', nameEn: 'Piano Moving', basePrice: 600, estimatedHours: 4, keywords: ['пианино', 'рояль', 'פסנתר', 'piano'] },
    ],
  },
  {
    code: 'handyman',
    nameRu: 'Мелкий ремонт',
    nameHe: 'עבודות קטנות',
    nameEn: 'Handyman',
    nameAr: 'صيانة',
    icon: '🛠️',
    basePrice: 180,
    minPrice: 100,
    maxPrice: 500,
    keywords: ['мастер', 'ремонт', 'починить', 'בעל מקצוע', 'תיקון', 'handyman', 'fix', 'repair'],
    subcategories: [
      { code: 'handyman_furniture', nameRu: 'Сборка мебели', nameהe: 'הרכבת רהיטים', nameEn: 'Furniture Assembly', basePrice: 200, estimatedHours: 2, keywords: ['сборка', 'мебель', 'IKEA', 'הרכבה', 'רהיטים', 'assembly', 'furniture'] },
      { code: 'handyman_hanging', nameRu: 'Навешивание', nameHe: 'תליה', nameEn: 'Hanging & Mounting', basePrice: 150, estimatedHours: 1, keywords: ['повесить', 'навесить', 'карниз', 'תליה', 'וילון', 'hang', 'mount', 'curtain'] },
      { code: 'handyman_shelves', nameRu: 'Полки', nameHe: 'מדפים', nameEn: 'Shelves', basePrice: 180, estimatedHours: 1.5, keywords: ['полка', 'полки', 'מדף', 'מדפים', 'shelf', 'shelves'] },
      { code: 'handyman_doors', nameRu: 'Двери', nameHe: 'דלתות', nameEn: 'Doors', basePrice: 200, estimatedHours: 1.5, keywords: ['дверь', 'דלת', 'door'] },
    ],
  },
  {
    code: 'painting',
    nameRu: 'Малярные работы',
    nameHe: 'צביעה',
    nameEn: 'Painting',
    nameAr: 'دهان',
    icon: '🎨',
    basePrice: 300,
    minPrice: 200,
    maxPrice: 2000,
    keywords: ['покраска', 'маляр', 'краска', 'צבע', 'צביעה', 'painter', 'paint'],
    subcategories: [
      { code: 'painting_walls', nameRu: 'Покраска стен', nameHe: 'צביעת קירות', nameEn: 'Wall Painting', basePrice: 350, estimatedHours: 4, keywords: ['стены', 'קירות', 'walls'] },
      { code: 'painting_ceiling', nameRu: 'Покраска потолка', nameHe: 'צביעת תקרה', nameEn: 'Ceiling Painting', basePrice: 400, estimatedHours: 4, keywords: ['потолок', 'תקרה', 'ceiling'] },
      { code: 'painting_doors', nameRu: 'Покраска дверей', nameHe: 'צביעת דלתות', nameEn: 'Door Painting', basePrice: 200, estimatedHours: 2, keywords: ['двери', 'דלתות', 'doors'] },
      { code: 'painting_exterior', nameRu: 'Фасадные работы', nameHe: 'צביעת חוץ', nameEn: 'Exterior Painting', basePrice: 500, estimatedHours: 8, keywords: ['фасад', 'снаружи', 'חוץ', 'exterior', 'outside'] },
    ],
  },
  {
    code: 'renovation',
    nameRu: 'Ремонт квартир',
    nameHe: 'שיפוצים',
    nameEn: 'Renovation',
    nameAr: 'تجديد',
    icon: '🏗️',
    basePrice: 500,
    minPrice: 300,
    maxPrice: 5000,
    keywords: ['ремонт', 'шипуц', 'שיפוץ', 'renovation', 'remodel'],
    subcategories: [
      { code: 'renovation_bathroom', nameRu: 'Ремонт ванной', nameHe: 'שיפוץ אמבטיה', nameEn: 'Bathroom Renovation', basePrice: 1500, estimatedHours: 40, keywords: ['ванная', 'אמבטיה', 'bathroom'] },
      { code: 'renovation_kitchen', nameRu: 'Ремонт кухни', nameHe: 'שיפוץ מטבח', nameEn: 'Kitchen Renovation', basePrice: 2000, estimatedHours: 60, keywords: ['кухня', 'מטבח', 'kitchen'] },
      { code: 'renovation_tiles', nameRu: 'Плиточные работы', nameHe: 'ריצוף', nameEn: 'Tiling', basePrice: 400, estimatedHours: 8, keywords: ['плитка', 'кафель', 'אריחים', 'ריצוף', 'tiles'] },
      { code: 'renovation_drywall', nameRu: 'Гипсокартон', nameHe: 'גבס', nameEn: 'Drywall', basePrice: 350, estimatedHours: 6, keywords: ['гипсокартон', 'ГКЛ', 'גבס', 'drywall'] },
    ],
  },
];

// ═══════════════════════════════════════════════════════════════
// REFERENCE DATA: Cities & Districts (Israel)
// ═══════════════════════════════════════════════════════════════

const CITIES = [
  {
    code: 'tel_aviv',
    nameRu: 'Тель-Авив',
    nameHe: 'תל אביב',
    nameEn: 'Tel Aviv',
    nameAr: 'تل أبيب',
    lat: 32.0853,
    lng: 34.7818,
    priceModifier: 1.15,
    districts: [
      { code: 'tel_aviv_center', nameRu: 'Центр', nameHe: 'מרכז', nameEn: 'Center' },
      { code: 'tel_aviv_north', nameRu: 'Север ТА', nameHe: 'צפון תל אביב', nameEn: 'North Tel Aviv' },
      { code: 'tel_aviv_south', nameRu: 'Юг ТА', nameHe: 'דרום תל אביב', nameEn: 'South Tel Aviv' },
      { code: 'tel_aviv_yafo', nameRu: 'Яффо', nameHe: 'יפו', nameEn: 'Jaffa' },
      { code: 'tel_aviv_florentin', nameRu: 'Флорентин', nameHe: 'פלורנטין', nameEn: 'Florentin' },
      { code: 'tel_aviv_ramat_aviv', nameRu: 'Рамат-Авив', nameHe: 'רמת אביב', nameEn: 'Ramat Aviv' },
    ],
  },
  {
    code: 'jerusalem',
    nameRu: 'Иерусалим',
    nameHe: 'ירושלים',
    nameEn: 'Jerusalem',
    nameAr: 'القدس',
    lat: 31.7683,
    lng: 35.2137,
    priceModifier: 1.05,
    districts: [
      { code: 'jerusalem_center', nameRu: 'Центр', nameHe: 'מרכז', nameEn: 'Center' },
      { code: 'jerusalem_german_colony', nameRu: 'Немецкая колония', nameHe: 'המושבה הגרמנית', nameEn: 'German Colony' },
      { code: 'jerusalem_talpiot', nameRu: 'Тальпиот', nameHe: 'תלפיות', nameEn: 'Talpiot' },
      { code: 'jerusalem_ramot', nameRu: 'Рамот', nameHe: 'רמות', nameEn: 'Ramot' },
    ],
  },
  {
    code: 'haifa',
    nameRu: 'Хайфа',
    nameHe: 'חיפה',
    nameEn: 'Haifa',
    nameAr: 'حيفا',
    lat: 32.7940,
    lng: 34.9896,
    priceModifier: 1.0,
    districts: [
      { code: 'haifa_carmel', nameRu: 'Кармель', nameHe: 'כרמל', nameEn: 'Carmel' },
      { code: 'haifa_downtown', nameRu: 'Центр', nameHe: 'עיר תחתית', nameEn: 'Downtown' },
      { code: 'haifa_hadar', nameRu: 'Хадар', nameHe: 'הדר', nameEn: 'Hadar' },
    ],
  },
  {
    code: 'ramat_gan',
    nameRu: 'Рамат-Ган',
    nameHe: 'רמת גן',
    nameEn: 'Ramat Gan',
    lat: 32.0680,
    lng: 34.8248,
    priceModifier: 1.1,
    districts: [
      { code: 'ramat_gan_center', nameRu: 'Центр', nameHe: 'מרכז', nameEn: 'Center' },
      { code: 'ramat_gan_diamond', nameRu: 'Алмазная биржа', nameHe: 'בורסה', nameEn: 'Diamond Exchange' },
    ],
  },
  {
    code: 'givatayim',
    nameRu: 'Гиватаим',
    nameHe: 'גבעתיים',
    nameEn: 'Givatayim',
    lat: 32.0719,
    lng: 34.8124,
    priceModifier: 1.1,
    districts: [],
  },
  {
    code: 'herzliya',
    nameRu: 'Герцлия',
    nameHe: 'הרצליה',
    nameEn: 'Herzliya',
    lat: 32.1628,
    lng: 34.8447,
    priceModifier: 1.2,
    districts: [
      { code: 'herzliya_pituach', nameRu: 'Герцлия Питуах', nameHe: 'הרצליה פיתוח', nameEn: 'Herzliya Pituach' },
      { code: 'herzliya_center', nameRu: 'Центр', nameHe: 'מרכז', nameEn: 'Center' },
    ],
  },
  {
    code: 'netanya',
    nameRu: 'Нетания',
    nameHe: 'נתניה',
    nameEn: 'Netanya',
    lat: 32.3215,
    lng: 34.8532,
    priceModifier: 0.95,
    districts: [
      { code: 'netanya_center', nameRu: 'Центр', nameHe: 'מרכז', nameEn: 'Center' },
      { code: 'netanya_south', nameRu: 'Юг', nameHe: 'דרום', nameEn: 'South' },
    ],
  },
  {
    code: 'ashdod',
    nameRu: 'Ашдод',
    nameHe: 'אשדוד',
    nameEn: 'Ashdod',
    lat: 31.8044,
    lng: 34.6553,
    priceModifier: 0.9,
    districts: [],
  },
  {
    code: 'beer_sheva',
    nameRu: 'Беэр-Шева',
    nameHe: 'באר שבע',
    nameEn: 'Beer Sheva',
    lat: 31.2518,
    lng: 34.7913,
    priceModifier: 0.85,
    districts: [],
  },
  {
    code: 'rishon_lezion',
    nameRu: 'Ришон ле-Цион',
    nameHe: 'ראשון לציון',
    nameEn: 'Rishon LeZion',
    lat: 31.9730,
    lng: 34.7925,
    priceModifier: 1.0,
    districts: [],
  },
  {
    code: 'petah_tikva',
    nameRu: 'Петах-Тиква',
    nameHe: 'פתח תקווה',
    nameEn: 'Petah Tikva',
    lat: 32.0841,
    lng: 34.8878,
    priceModifier: 0.95,
    districts: [],
  },
  {
    code: 'holon',
    nameRu: 'Холон',
    nameHe: 'חולון',
    nameEn: 'Holon',
    lat: 32.0117,
    lng: 34.7749,
    priceModifier: 0.95,
    districts: [],
  },
  {
    code: 'bat_yam',
    nameRu: 'Бат-Ям',
    nameHe: 'בת ים',
    nameEn: 'Bat Yam',
    lat: 32.0171,
    lng: 34.7517,
    priceModifier: 0.9,
    districts: [],
  },
  {
    code: 'bnei_brak',
    nameRu: 'Бней-Брак',
    nameHe: 'בני ברק',
    nameEn: 'Bnei Brak',
    lat: 32.0833,
    lng: 34.8333,
    priceModifier: 0.9,
    districts: [],
  },
  {
    code: 'raanana',
    nameRu: 'Раанана',
    nameHe: 'רעננה',
    nameEn: 'Ra\'anana',
    lat: 32.1845,
    lng: 34.8710,
    priceModifier: 1.15,
    districts: [],
  },
  {
    code: 'kfar_saba',
    nameRu: 'Кфар-Саба',
    nameHe: 'כפר סבא',
    nameEn: 'Kfar Saba',
    lat: 32.1780,
    lng: 34.9066,
    priceModifier: 1.0,
    districts: [],
  },
  {
    code: 'modiin',
    nameRu: 'Модиин',
    nameHe: 'מודיעין',
    nameEn: 'Modi\'in',
    lat: 31.8978,
    lng: 35.0104,
    priceModifier: 1.0,
    districts: [],
  },
  {
    code: 'rehovot',
    nameRu: 'Реховот',
    nameHe: 'רחובות',
    nameEn: 'Rehovot',
    lat: 31.8969,
    lng: 34.8186,
    priceModifier: 0.95,
    districts: [],
  },
];

// ═══════════════════════════════════════════════════════════════
// SEED FUNCTIONS
// ═══════════════════════════════════════════════════════════════

async function seedCategories() {
  console.log('Seeding categories...');

  for (const cat of CATEGORIES) {
    const category = await prisma.category.upsert({
      where: { code: cat.code },
      update: {
        nameRu: cat.nameRu,
        nameHe: cat.nameHe,
        nameEn: cat.nameEn,
        nameAr: cat.nameAr,
        icon: cat.icon,
        basePrice: cat.basePrice,
        minPrice: cat.minPrice,
        maxPrice: cat.maxPrice,
        keywords: cat.keywords,
      },
      create: {
        code: cat.code,
        nameRu: cat.nameRu,
        nameHe: cat.nameHe,
        nameEn: cat.nameEn,
        nameAr: cat.nameAr,
        icon: cat.icon,
        basePrice: cat.basePrice,
        minPrice: cat.minPrice,
        maxPrice: cat.maxPrice,
        keywords: cat.keywords,
        sortOrder: CATEGORIES.indexOf(cat),
      },
    });

    // Seed subcategories
    for (const sub of cat.subcategories) {
      await prisma.subcategory.upsert({
        where: { code: sub.code },
        update: {
          nameRu: sub.nameRu,
          nameHe: sub.nameHe || sub.nameEn, // Fallback to English if Hebrew missing
          nameEn: sub.nameEn,
          basePrice: sub.basePrice,
          estimatedHours: sub.estimatedHours,
          keywords: sub.keywords,
        },
        create: {
          code: sub.code,
          nameRu: sub.nameRu,
          nameHe: sub.nameHe || sub.nameEn, // Fallback to English if Hebrew missing
          nameEn: sub.nameEn,
          basePrice: sub.basePrice,
          estimatedHours: sub.estimatedHours,
          keywords: sub.keywords,
          categoryId: category.id,
          sortOrder: cat.subcategories.indexOf(sub),
        },
      });
    }
  }

  console.log(`Seeded ${CATEGORIES.length} categories with subcategories`);
}

async function seedCities() {
  console.log('Seeding cities...');

  for (const cityData of CITIES) {
    const city = await prisma.city.upsert({
      where: { code: cityData.code },
      update: {
        nameRu: cityData.nameRu,
        nameHe: cityData.nameHe,
        nameEn: cityData.nameEn,
        nameAr: cityData.nameAr,
        lat: cityData.lat,
        lng: cityData.lng,
        priceModifier: cityData.priceModifier,
      },
      create: {
        code: cityData.code,
        nameRu: cityData.nameRu,
        nameHe: cityData.nameHe,
        nameEn: cityData.nameEn,
        nameAr: cityData.nameAr,
        lat: cityData.lat,
        lng: cityData.lng,
        priceModifier: cityData.priceModifier,
        sortOrder: CITIES.indexOf(cityData),
      },
    });

    // Seed districts
    for (const dist of cityData.districts) {
      await prisma.district.upsert({
        where: { code: dist.code },
        update: {
          nameRu: dist.nameRu,
          nameHe: dist.nameHe,
          nameEn: dist.nameEn,
        },
        create: {
          code: dist.code,
          nameRu: dist.nameRu,
          nameHe: dist.nameHe,
          nameEn: dist.nameEn,
          cityId: city.id,
        },
      });
    }
  }

  console.log(`Seeded ${CITIES.length} cities with districts`);
}

async function seedTestData() {
  console.log('Seeding test data...');

  // Get category for skills
  const plumbingCat = await prisma.category.findUnique({ where: { code: 'plumbing' } });
  const electricalCat = await prisma.category.findUnique({ where: { code: 'electrical' } });
  const acCat = await prisma.category.findUnique({ where: { code: 'ac' } });

  // ─── Workers ────────────────────────────────────────────────
  const workers = await Promise.all([
    prisma.worker.upsert({
      where: { phone: '+972501111111' },
      update: {},
      create: {
        phone: '+972501111111',
        firstName: 'Алекс',
        lastName: 'Иванов',
        name: 'Alex Ivanov',
        email: 'alex@example.com',
        language: 'RU',
        skills: ['plumbing', 'ac'],
        city: 'Tel Aviv',
        reliabilityScore: 85,
        latencyScore: 80,
        silenceRatio: 0.05,
        conflictHistoryScore: 90,
        paymentFrictionScore: 85,
        trustScore: 85,
        trustTier: 'GOLD',
        isOnline: true,
        acceptsUrgent: true,
        worksWithPrivate: true,
        worksWithBusiness: true,
        maxDistance: 30,
        canIssueInvoice: true,
        osekType: 'AUTHORIZED',
      },
    }),
    prisma.worker.upsert({
      where: { phone: '+972502222222' },
      update: {},
      create: {
        phone: '+972502222222',
        firstName: 'Мария',
        lastName: 'Петрова',
        name: 'Maria Petrova',
        language: 'RU',
        skills: ['cleaning', 'handyman'],
        city: 'Tel Aviv',
        reliabilityScore: 72,
        latencyScore: 65,
        silenceRatio: 0.15,
        conflictHistoryScore: 75,
        paymentFrictionScore: 80,
        trustScore: 72,
        trustTier: 'SILVER',
        isOnline: true,
        worksWithPrivate: true,
        maxDistance: 20,
      },
    }),
    prisma.worker.upsert({
      where: { phone: '+972503333333' },
      update: {},
      create: {
        phone: '+972503333333',
        firstName: 'Дмитрий',
        lastName: 'Соколов',
        name: 'Dmitry Sokolov',
        language: 'RU',
        skills: ['electrical', 'handyman'],
        city: 'Ramat Gan',
        reliabilityScore: 55,
        latencyScore: 50,
        silenceRatio: 0.30,
        conflictHistoryScore: 60,
        paymentFrictionScore: 70,
        trustScore: 55,
        trustTier: 'BRONZE',
        isOnline: false,
        worksWithPrivate: true,
        maxDistance: 15,
      },
    }),
    prisma.worker.upsert({
      where: { phone: '+972504444444' },
      update: {},
      create: {
        phone: '+972504444444',
        firstName: 'Анна',
        lastName: 'Коэн',
        name: 'Anna Cohen',
        language: 'HE',
        skills: ['plumbing', 'electrical', 'ac'],
        city: 'Herzliya',
        reliabilityScore: 92,
        latencyScore: 88,
        silenceRatio: 0.02,
        conflictHistoryScore: 95,
        paymentFrictionScore: 90,
        trustScore: 92,
        trustTier: 'PLATINUM',
        isOnline: true,
        acceptsUrgent: true,
        worksWithPrivate: true,
        worksWithBusiness: true,
        worksWithEnterprise: true,
        maxDistance: 50,
        canIssueInvoice: true,
        hasInsurance: true,
        insuranceAmount: 500000,
        osekType: 'COMPANY',
      },
    }),
    prisma.worker.upsert({
      where: { phone: '+972505555555' },
      update: {},
      create: {
        phone: '+972505555555',
        firstName: 'Игорь',
        lastName: 'Петров',
        name: 'Igor Petrov',
        language: 'RU',
        skills: ['moving', 'handyman'],
        city: 'Tel Aviv',
        reliabilityScore: 68,
        latencyScore: 70,
        silenceRatio: 0.20,
        conflictHistoryScore: 70,
        paymentFrictionScore: 75,
        trustScore: 68,
        trustTier: 'SILVER',
        isOnline: true,
        worksWithPrivate: true,
        maxDistance: 25,
      },
    }),
  ]);

  console.log(`Created ${workers.length} workers`);

  // Link workers to skills via WorkerSkill
  if (plumbingCat && workers[0]) {
    // Use createMany or findFirst + create instead of upsert with nullable compound key
    const existingSkill = await prisma.workerSkill.findFirst({
      where: {
        workerId: workers[0].id,
        categoryId: plumbingCat.id,
        subcategoryId: null,
      },
    });

    if (!existingSkill) {
      await prisma.workerSkill.create({
        data: {
          workerId: workers[0].id,
          categoryId: plumbingCat.id,
          yearsExperience: 5,
          isVerified: true,
        },
      });
    }
  }

  // ─── Employers ──────────────────────────────────────────────
  const employers = await Promise.all([
    prisma.employer.upsert({
      where: { phone: '+972506666666' },
      update: {},
      create: {
        phone: '+972506666666',
        name: 'Давид Леви',
        companyName: 'FastLogistics Ltd',
        clientType: 'BUSINESS',
        language: 'HE',
        billingStatus: 'ACTIVE',
        reliabilityScore: 90,
        latencyScore: 85,
        trustScore: 90,
        trustTier: 'GOLD',
        needsInvoice: true,
        paymentTerms: 'NET30',
      },
    }),
    prisma.employer.upsert({
      where: { phone: '+972507777777' },
      update: {},
      create: {
        phone: '+972507777777',
        name: 'Михаил Коган',
        companyName: 'QuickMove Israel',
        clientType: 'CONTRACTOR',
        language: 'RU',
        billingStatus: 'ACTIVE',
        reliabilityScore: 80,
        latencyScore: 75,
        trustScore: 80,
        trustTier: 'SILVER',
        needsInvoice: true,
        paymentTerms: 'NET15',
        requiresInsurance: true,
      },
    }),
    prisma.employer.upsert({
      where: { phone: '+972508888888' },
      update: {},
      create: {
        phone: '+972508888888',
        name: 'Елена Браун',
        companyName: 'Marina Events Co',
        clientType: 'ENTERPRISE',
        language: 'EN',
        billingStatus: 'ACTIVE',
        reliabilityScore: 95,
        latencyScore: 90,
        trustScore: 95,
        trustTier: 'PLATINUM',
        needsInvoice: true,
        paymentTerms: 'NET60',
        requiresLicense: true,
        requiresInsurance: true,
        minInsuranceAmount: 1000000,
      },
    }),
    prisma.employer.upsert({
      where: { phone: '+972509999999' },
      update: {},
      create: {
        phone: '+972509999999',
        name: 'Ольга Смирнова',
        companyName: '',
        clientType: 'PRIVATE',
        language: 'RU',
        billingStatus: 'ACTIVE',
        reliabilityScore: 75,
        latencyScore: 70,
        trustScore: 75,
        trustTier: 'SILVER',
        paymentTerms: 'IMMEDIATE',
      },
    }),
  ]);

  console.log(`Created ${employers.length} employers`);

  // ─── Jobs ───────────────────────────────────────────────────
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const dayAfter = new Date(now.getTime() + 48 * 60 * 60 * 1000);

  const jobs = await Promise.all([
    prisma.job.create({
      data: {
        rawText: 'Нужен сантехник срочно! Течёт труба под раковиной на кухне',
        title: 'Устранение течи — Кухня',
        description: 'Течёт труба под раковиной, нужно срочно починить',
        categoryId: plumbingCat?.id,
        problemType: 'REPAIR',
        urgency: 'HIGH',
        urgencyScore: 0.8,
        locationLat: 32.0853,
        locationLng: 34.7818,
        address: 'Tel Aviv, Dizengoff 100',
        cityCode: 'tel_aviv',
        startAt: new Date(now.getTime() + 2 * 60 * 60 * 1000), // через 2 часа
        endAt: new Date(now.getTime() + 4 * 60 * 60 * 1000),
        payRate: 200,
        basePrice: 200,
        finalPrice: 230,
        serviceFee: 23,
        totalPrice: 253,
        flexibility: 'ASAP',
        requirements: ['plumbing'],
        state: 'OPEN',
        employerId: employers[3].id,
      },
    }),
    prisma.job.create({
      data: {
        rawText: 'Установить кондиционер в спальне, нужен опытный мастер с лицензией',
        title: 'Установка кондиционера — Спальня',
        description: 'Установка нового кондиционера 12000 BTU',
        categoryId: acCat?.id,
        problemType: 'INSTALLATION',
        urgency: 'MEDIUM',
        urgencyScore: 0.5,
        scale: 'SMALL',
        locationLat: 32.0680,
        locationLng: 34.8248,
        address: 'Ramat Gan, Jabotinsky 50',
        cityCode: 'ramat_gan',
        startAt: new Date(tomorrow.setHours(9, 0, 0)),
        endAt: new Date(tomorrow.setHours(14, 0, 0)),
        payRate: 500,
        basePrice: 500,
        finalPrice: 500,
        serviceFee: 50,
        totalPrice: 550,
        flexibility: 'FLEXIBLE',
        requirements: ['ac'],
        state: 'OPEN',
        employerId: employers[0].id,
      },
    }),
    prisma.job.create({
      data: {
        rawText: 'Нужен электрик для проверки проводки в офисе, 200 кв.м',
        title: 'Проверка электропроводки — Офис',
        description: 'Диагностика и проверка электропроводки в офисном помещении',
        categoryId: electricalCat?.id,
        problemType: 'DIAGNOSIS',
        urgency: 'LOW',
        urgencyScore: 0.3,
        scale: 'MEDIUM',
        isProject: false,
        locationLat: 32.1628,
        locationLng: 34.8447,
        address: 'Herzliya Pituach, High-Tech Park',
        cityCode: 'herzliya',
        districtCode: 'herzliya_pituach',
        startAt: new Date(dayAfter.setHours(10, 0, 0)),
        endAt: new Date(dayAfter.setHours(16, 0, 0)),
        payRate: 350,
        basePrice: 350,
        priceModifiers: [{ type: 'location', factor: 1.2, reason: 'Herzliya premium' }],
        finalPrice: 420,
        serviceFee: 42,
        totalPrice: 462,
        flexibility: 'EXACT',
        preferredTimeSlot: 'MORNING',
        requirements: ['electrical'],
        state: 'OPEN',
        employerId: employers[2].id,
      },
    }),
  ]);

  console.log(`Created ${jobs.length} jobs`);

  // ─── Create Sample Matches ──────────────────────────────────
  const matches = await Promise.all([
    // Alex (GOLD, plumbing) → Plumbing job
    prisma.match.create({
      data: {
        jobId: jobs[0].id,
        workerId: workers[0].id,
        employerId: employers[3].id,
        state: 'OBSERVED',
        matchScore: 85,
        predictScore: 0.88,
        matchFactors: [
          { name: 'trust_score', value: 0.85, weight: 0.15, contribution: 0.1275 },
          { name: 'category_experience', value: 0.9, weight: 0.15, contribution: 0.135 },
          { name: 'distance', value: 0.95, weight: 0.1, contribution: 0.095 },
        ],
      },
    }),
    // Anna (PLATINUM) → AC installation
    prisma.match.create({
      data: {
        jobId: jobs[1].id,
        workerId: workers[3].id,
        employerId: employers[0].id,
        state: 'OBSERVED',
        matchScore: 92,
        predictScore: 0.94,
        matchFactors: [
          { name: 'trust_score', value: 0.92, weight: 0.15, contribution: 0.138 },
          { name: 'category_experience', value: 0.95, weight: 0.15, contribution: 0.1425 },
          { name: 'works_with_business', value: 1.0, weight: 0.1, contribution: 0.1 },
        ],
      },
    }),
    // Anna (PLATINUM, has insurance) → Enterprise electrical job
    prisma.match.create({
      data: {
        jobId: jobs[2].id,
        workerId: workers[3].id,
        employerId: employers[2].id,
        state: 'CANDIDATE',
        matchScore: 90,
        predictScore: 0.91,
        warnings: ['Worker has limited experience in electrical category'],
      },
    }),
  ]);

  console.log(`Created ${matches.length} sample matches`);
}

// ═══════════════════════════════════════════════════════════════
// MAIN
// ═══════════════════════════════════════════════════════════════

async function main() {
  console.log('🌱 Starting Connector 2036 seed...\n');

  await seedCategories();
  await seedCities();
  await seedTestData();

  console.log('\n✅ Seed complete!');
}

main()
  .catch(e => {
    console.error('❌ Seed error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
