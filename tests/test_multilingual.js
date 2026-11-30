const assert = require('assert');

function detectLang(text, recentCustomerTexts = []) {
  const pick = (s) => {
    const clean = String(s || '').replace(/https?:\/\/\S+/g, '').replace(/[0-9٠-٩+()\-.,!؟?:/\s]+/g, ' ').trim();
    if (!clean) return '';
    // Urdu-specific Arabic-script characters
    if (/[پچژگڑٹڈںےھ]/.test(clean)) return 'ur';
    const arCount = (clean.match(/[\u0600-\u06FF]/g) || []).length;
    const latCount = (clean.match(/[A-Za-zÀ-ÖØ-öø-ÿÇçĞğİıÖöŞşÜü]/g) || []).length;
    const cyrCount = (clean.match(/[\u0400-\u04FF]/g) || []).length;
    const devCount = (clean.match(/[\u0900-\u097F]/g) || []).length;
    const benCount = (clean.match(/[\u0980-\u09FF]/g) || []).length;
    const cjkCount = (clean.match(/[\u4E00-\u9FFF]/g) || []).length;
    if (arCount > 0 && arCount >= latCount) return 'ar';
    if (cyrCount > latCount && cyrCount > 2) return 'ru';
    if (devCount > 2) return 'hi';
    if (benCount > 2) return 'bn';
    if (cjkCount > 1) return 'zh';
    if (latCount > 0) {
      const low = ' ' + clean.toLowerCase() + ' ';
      if (/\b(?:bonjour|bonsoir|merci|voiture|aeroport|hôtel|besoin|combien|s'il vous plaît)\b/.test(low)) return 'fr';
      if (/\b(?:merhaba|teşekkür|araba|havalimanı|otel|fiyat|kaç|istiyorum|lütfen)\b/.test(low)) return 'tr';
      if (/\b(?:selamat|terima kasih|mobil|bandara|berapa|harga|mau|pesan|dari|ke)\b/.test(low)) return 'id';
      if (/\b(?:hola|gracias|coche|aeropuerto|cuánto|quiero|necesito)\b/.test(low)) return 'es';
      return 'en';
    }
    return '';
  };
  const direct = pick(text);
  if (direct) return direct;
  for (let i = recentCustomerTexts.length - 1; i >= 0; i--) {
    const prev = pick(recentCustomerTexts[i]);
    if (prev) return prev;
  }
  return 'ar';
}

function translateProposalToEnglish(summary) {
  return String(summary || '')
    .replace(/^ملخص الحجز للمراجعة/m, 'Booking Summary for Review')
    .replace(/^من:/gm, 'From:')
    .replace(/^إلى:/gm, 'To:')
    .replace(/^الموعد:/gm, 'Date & Time:')
    .replace(/بتوقيت السعودية/g, '(KSA time)')
    .replace(/^العودة:/gm, 'Return:')
    .replace(/^السيارة:/gm, 'Vehicle:')
    .replace(/^الركاب:/gm, 'Passengers:')
    .replace(/^الشنط:/gm, 'Bags:')
    .replace(/^الاسم:/gm, 'Name:')
    .replace(/^الجوال:/gm, 'Phone:')
    .replace(/^الدفع:\s*كاش للسائق/gm, 'Payment: Cash to driver')
    .replace(/^الدفع:/gm, 'Payment:')
    .replace(/^الباقة:/gm, 'Package:')
    .replace(/^الإجمالي:\s*([0-9.,]+)\s*ريال/gm, 'Total: $1 SAR')
    .replace(/هذي التفاصيل مضبوطة\؟\s*أعتمد الحجز\؟/g, 'Are these details correct? Shall I confirm the booking?')
    .replace(/تفاصيل الرحلة:/g, 'Trip Details:');
}

// Tests
assert.strictEqual(detectLang('From madina shmas madina to fawad nas'), 'en');
assert.strictEqual(detectLang('Gmc 2026 ?'), 'en');
assert.strictEqual(detectLang('السلام عليكم عاوز سيارة'), 'ar');
assert.strictEqual(detectLang('مجھے جدہ ایئرپورٹ سے مکہ جانا ہے'), 'ur');
assert.strictEqual(detectLang('Bonjour je veux une voiture de Jeddah'), 'fr');
assert.strictEqual(detectLang('Merhaba havalimanı otel fiyat kaç'), 'tr');
assert.strictEqual(detectLang('4', ['From Jeddah airport to Makkah']), 'en');
assert.strictEqual(detectLang('4', ['من مطار جدة لمكة']), 'ar');
assert.strictEqual(detectLang('4', []), 'ar');

const arSum = `ملخص الحجز للمراجعة
من: مطار جدة
إلى: فندق موفنبيك، مكة
الموعد: 2026-12-01 12:00 بتوقيت السعودية
السيارة: Sedan × 1
الركاب: 2
الشنط: 2
الاسم: Ahmed
الجوال: +923337400736
الدفع: كاش للسائق
الباقة: Umrah Season / موسم العمرة
الإجمالي: 175 ريال
هذي التفاصيل مضبوطة؟ أعتمد الحجز؟`;
const enSum = translateProposalToEnglish(arSum);
assert(enSum.includes('Booking Summary for Review'));
assert(enSum.includes('Payment: Cash to driver'));
assert(enSum.includes('Total: 175 SAR'));
assert(enSum.includes('Are these details correct? Shall I confirm the booking?'));
console.log('ALL 10 MULTILINGUAL TESTS PASSED 100%!');
