// Pure shared logic embedded in existing Code nodes. No network, storage, or booking side effects.
const Conversation = (() => {
  const clone = x => JSON.parse(JSON.stringify(x));
  const digits = x => String(x ?? '').replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776));
  const norm = x => digits(x).normalize('NFC').toLowerCase().replace(/[\u064B-\u065Fـ]/g, '').replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  const empty = x => x == null || x === '' || /^(غير مذكور|غير معروف|غير محدد|لا يوجد|unknown|none|not applicable|n\/a)$/i.test(String(x).trim());
  const fieldAllowed = k => /^(package|trip_type|pickup_manually|drop_off_manually|start_date|arrival_time|end_date|departure_time|car_type|number|adults|bags|gateway|passenger\.(full_name|phone)|trips\.[0-9]\.(pickup_manually|drop_off_manually|trip_date|trip_time|car_type|number))$/.test(k);

  const vehicleAliases = {
    hiace: ['هايس', 'هاي اس', 'هايسه', 'الهايس', 'بهايس', 'لهايس', 'فهايس', 'وهايس', 'تويوتا هايس', 'هايسات'],
    staria: ['ستاريا', 'الستاريا', 'بستاريا', 'لستاريا', 'فستاريا', 'وستاريا', 'استاريا', 'الاستاريا', 'هيونداي ستاريا'],
    sedan: ['سيدان', 'السيدان', 'بسيدان', 'لسيدان', 'فسيدان', 'وسيدان', 'سياره صغيره', 'عربيه صغيره', 'صغيره', 'كامري', 'سوناتا', 'فورد تورس صغيره'],
    ford: ['فورد', 'الفورد', 'بفورد', 'لفورد', 'ففورد', 'وفورد', 'تورس', 'توروس'],
    gmc: ['جمس', 'الجمس', 'بجمس', 'لجمس', 'فجمس', 'وجمس', 'جي ام سي', 'الجي ام سي', 'يوكن', 'سوبربان'],
    coaster: ['كوستر', 'الكوستر', 'بكوستر', 'لكوستر', 'فكوستر', 'وكوستر', 'ميني باص', 'باص متوسط'],
    bus: ['باص', 'الباص', 'بباص', 'لباص', 'فباص', 'وباص', 'حافله', 'الحافله', 'اتوبيس', 'باص كبير', 'الباص الكبير']
  };
  const vehicleAr = { Staria: 'ستاريا (Staria)', Hiace: 'هايس (Hiace)', GMC: 'جمس (GMC)', Sedan: 'سيدان (Sedan)', Ford: 'فورد (Ford)', Coaster: 'كوستر (Coaster)', Bus: 'باص (Bus)' };

  function matchVehiclesIn(segment, rows) {
    const t = ' ' + norm(segment) + ' ';
    const unique = [...new Set(rows.map(r => r.Vehicle).filter(Boolean))];
    return unique.filter(v => [norm(v), ...(vehicleAliases[norm(v)] ?? [])].some(a => t.includes(' ' + a + ' ')));
  }

  function vehicle(text, rows) {
    const raw = String(text ?? '');
    if (/بدل|عوض|انستيد|instead of|مش |مو /i.test(raw)) {
      const afterInstead = raw.match(/(?:بدل|بدلا من|عوضا عن)\s+\S+(?:\s+\S+)?\s+(?:خليها|خلي|تكون|ابغي|ابي|ابغى|اريد|عايز|عاوز|نبي|نختار|اختار|لـ|ل|الي|إلى)?\s*(.+)$/i);
      if (afterInstead) {
        const m1 = matchVehiclesIn(afterInstead[1], rows);
        if (m1.length === 1) return m1[0];
      }
      const beforeInstead = raw.split(/بدل|عوض|instead of|مش |مو /i)[0];
      const m2 = matchVehiclesIn(beforeInstead, rows);
      if (m2.length === 1) return m2[0];
    }
    const found = matchVehiclesIn(raw, rows);
    return found.length === 1 ? found[0] : '';
  }

  function packageName(text, rows) {
    const raw = String(text ?? '');
    const check = seg => {
      const t = norm(seg);
      return [...new Set(rows.map(r => r.Package).filter(Boolean))].filter(p =>
        t.includes(norm(p)) ||
        (/umrah season|موسم العمره|باقه العمره|باقات العمره|(?:^| )العمره(?: |$)/.test(t) && /Umrah Season/.test(p)) ||
        (/nusuk|نسك|باقه نسك|باقات نسك/.test(t) && /Nusuk/.test(p))
      );
    };
    if (/بدل|instead of/.test(raw)) {
      const before = check(raw.split(/بدل|instead of/i)[0]);
      if (before.length === 1) return before[0];
    }
    const found = check(raw);
    return found.length === 1 ? found[0] : '';
  }

  function stripGenericCityScope(t) {
    return t.replace(/(?:^| )(?:من |الي |في |ب)?(?:داخل|وسط|خارج|نطاق|حدود|قلب)\s+(?:المدينه|مدينه)(?=$| )/g, ' ').replace(/\s+/g, ' ').trim();
  }

  const cityPatterns = [
    ['makkah', /(?:^| )(?:[لبفو]|لل|بال|فال|وال)?(?:مكه|makkah|mecca)(?: |$)|الحرم المكي|المسجد الحرام|الكعبه|سويس اوتيل المقام|ابراج البيت|ابراج الساعه|اجياد|العزيزيه بمكه|الششه|محبس الجن|جرول|الرصيفه|محطه قطار مكه/],
    ['madinah', /(?:^| )(?:[لبفو]|لل|بال|فال|وال)?(?:المدينه|مدينه|madinah|medina)(?: |$)|الحرم النبوي|المسجد النبوي|مطار الامير محمد|انوار المدينه|دار التقوي|مسجد قباء|العوالي|محطه قطار المدينه/],
    ['jeddah', /(?:^| )(?:[لبفو]|لل|بال|فال|وال)?(?:جده|jeddah)(?: |$)|مطار الملك عبدالعزيز|مطار الملك عبد العزيز|ابحر|الكورنيش بجده/],
    ['taif', /(?:^| )(?:[لبفو]|لل|بال|فال|وال)?(?:الطايف|الطائف|طايف|طائف|taif)(?: |$)|الهدا|الشفا|السيل الكبير|ميقات قرن المنازل/]
  ];

  function endpoint(x) {
    const rawNorm = norm(x);
    if (!rawNorm) return '';
    const t = stripGenericCityScope(rawNorm), has = re => re.test(t);
    const cities = cityPatterns.filter(([, r]) => has(r)).map(([c]) => c);
    if (cities.length !== 1) return '';
    const c = cities[0];
    if (has(/زيار|ziyarat|visit/)) return c + ':visit';
    if (has(/مطار|airport|الملك عبدالعزيز|الملك عبد العزيز|الامير محمد/)) return c + ':airport';
    if (has(/قطار|محطه|train|station|الحرمين/)) return c + ':station';
    return c + ':city';
  }

  function hasEndpointInText(text, ep) {
    if (!ep) return false;
    const [city, kind] = ep.split(':');
    const t = stripGenericCityScope(norm(text));
    const cityEntry = cityPatterns.find(([c]) => c === city);
    if (!cityEntry || !cityEntry[1].test(t)) return false;
    if (kind === 'airport' && !/مطار|airport|الملك عبدالعزيز|الملك عبد العزيز|الامير محمد/.test(t)) return false;
    if (kind === 'station' && !/قطار|محطه|train|station|الحرمين/.test(t)) return false;
    if (kind === 'visit' && !/زيار|ziyarat|visit/.test(t)) return false;
    return true;
  }

  function routeMatches(row, from, to) {
    const a = endpoint(from), b = endpoint(to);
    if (!a || !b || a === b) return false;
    return [row['Route (AR)'], row['Route (EN)']].some(s => {
      const parts = String(s ?? '').replace(/\s+(or vice versa|أو العكس)$/iu, '').split('⇌');
      if (parts.length !== 2) return false;
      let x = endpoint(parts[0]), y = endpoint(parts[1]);
      if (!y && /^(الفندق|hotel)$/i.test(parts[1].trim()) && x) y = x.split(':')[0] + ':city';
      if ((a === x && b === y) || (a === y && b === x)) return true;
      if ((a.endsWith(':visit') || b.endsWith(':visit')) && (x?.endsWith(':visit') || y?.endsWith(':visit'))) {
        const ac = a.split(':')[0], bc = b.split(':')[0], xc = (x || '').split(':')[0], yc = (y || '').split(':')[0];
        return (ac === xc && bc === yc) || (ac === yc && bc === xc);
      }
      return false;
    });
  }

  const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
  const monthsMap = {
    يناير: 1, 'كانون الثاني': 1, jan: 1, january: 1,
    فبراير: 2, شباط: 2, feb: 2, february: 2,
    مارس: 3, اذار: 3, mar: 3, march: 3,
    ابريل: 4, نيسان: 4, apr: 4, april: 4,
    مايو: 5, ايار: 5, may: 5,
    يونيو: 6, حزيران: 6, jun: 6, june: 6,
    يوليو: 7, تموز: 7, jul: 7, july: 7,
    اغسطس: 8, اب: 8, aug: 8, august: 8,
    سبتمبر: 9, ايلول: 9, sep: 9, sept: 9, september: 9,
    اكتوبر: 10, 'تشرين الاول': 10, oct: 10, october: 10,
    نوفمبر: 11, 'تشرين الثاني': 11, nov: 11, november: 11,
    ديسمبر: 12, 'كانون الاول': 12, dec: 12, december: 12
  };

  function datesIn(text, now) {
    const raw = digits(text), t = norm(text), out = [];
    const riyadhNow = new Date((Number.isFinite(now) ? now : Date.now()) + 10800000);
    const curYear = riyadhNow.getUTCFullYear();
    const todayIso = riyadhNow.toISOString().slice(0, 10);
    const add = v => { if (v && validDate(v) && !out.includes(v)) out.push(v); };

    for (const m of raw.matchAll(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g)) {
      add(`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
    }
    for (const m of raw.matchAll(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](20\d{2})\b/g)) {
      add(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
    }
    const monthNames = Object.keys(monthsMap).join('|');
    const monthRe = new RegExp(`(?:^| )(\\d{1,2})\\s+(${monthNames})(?:\\s+(20\\d{2}))?(?= |$)`, 'g');
    for (const m of t.matchAll(monthRe)) {
      const mm = String(monthsMap[m[2]]).padStart(2, '0'), dd = m[1].padStart(2, '0');
      let y = m[3] ? Number(m[3]) : curYear;
      let cand = `${y}-${mm}-${dd}`;
      if (!m[3] && cand < todayIso) cand = `${y + 1}-${mm}-${dd}`;
      add(cand);
    }
    if (/(?:^| )(بعد بكره|بعد بكرا|بعد غد|day after tomorrow)(?: |$)/.test(t)) {
      add(new Date(riyadhNow.getTime() + 172800000).toISOString().slice(0, 10));
    }
    if (/(?:^| )(بكره|بكرا|غدا|باكر|tomorrow)(?: |$)/.test(t) && !/بعد بكره|بعد بكرا|بعد غد/.test(t)) {
      add(new Date(riyadhNow.getTime() + 86400000).toISOString().slice(0, 10));
    }
    if (/(?:^| )(اليوم|النهارده|today)(?: |$)/.test(t)) {
      add(todayIso);
    }
    return out;
  }

  function dateIn(text, now) {
    const raw = String(text ?? '');
    if (/بدل|instead of/i.test(raw)) {
      const after = raw.match(/(?:بدل|بدلا من)\s+\d{1,2}(?:\s+\S+)?\s+(?:خليها|خلي|خليه|تكون|الي|إلى|لـ|ل|يوم)?\s*(.+)$/i);
      if (after) { const d = datesIn(after[1], now); if (d.length) return d[0]; }
      const before = datesIn(raw.split(/بدل|instead of/i)[0], now);
      if (before.length) return before[0];
    }
    return datesIn(raw, now)[0] || '';
  }

  const wordHours = {
    واحده: 1, وحده: 1, واحد: 1,
    ثنتين: 2, اثنتين: 2, اثنين: 2, اتنين: 2,
    ثلاث: 3, ثلاثه: 3, تلات: 3, تلاته: 3,
    اربع: 4, اربعه: 4,
    خمس: 5, خمسه: 5,
    ست: 6, سته: 6,
    سبع: 7, سبعه: 7,
    ثمان: 8, ثمانيه: 8, تمان: 8, تمانيه: 8,
    تسع: 9, تسعه: 9,
    عشر: 10, عشره: 10,
    حداشر: 11, احدعشر: 11,
    طناشر: 12, اتناشر: 12, اثناعشر: 12
  };

  function timesIn(text) {
    const raw = digits(text), t = norm(text), out = [];
    const add = (h, min, mer) => {
      if (!Number.isFinite(h) || h < 0 || h > 23 || !Number.isFinite(min) || min < 0 || min > 59) return;
      const pm = /عصر|مساء|الليل|ليل|عشاء|العشا|ظهر|\bpm\b/.test(mer);
      const am = /صبح|صباح|فجر|\bam\b/.test(mer);
      let hh = h;
      if (pm && hh < 12) hh += 12;
      else if (am && hh === 12) hh = 0;
      const val = String(hh).padStart(2, '0') + ':' + String(min).padStart(2, '0');
      if (!out.includes(val)) out.push(val);
    };
    for (const m of raw.matchAll(/(?:^|[^\d])(\d{1,2}):(\d{2})(?!\d)\s*(صباحا|صباح|الصبح|فجرا|الفجر|ظهرا|الظهر|عصرا|العصر|مساء|المساء|بالليل|ليلا|الليل|am|pm)?/giu)) {
      add(Number(m[1]), Number(m[2]), norm(m[3] || t));
    }
    const wordKeys = Object.keys(wordHours).join('|');
    const spokenRe = new RegExp(`(?:الساعه|ساعه)\\s+(\\d{1,2}|${wordKeys})(?:\\s+(ونص|ونصف|وربع))?(?:\\s+(صباحا|صباح|الصبح|فجرا|الفجر|ظهرا|الظهر|عصرا|العصر|مساء|المساء|بالليل|ليلا|الليل|am|pm))?`, 'g');
    for (const m of t.matchAll(spokenRe)) {
      const h = /^\d+$/.test(m[1]) ? Number(m[1]) : wordHours[m[1]];
      const min = m[2] ? (/ربع/.test(m[2]) ? 15 : 30) : 0;
      add(h, min, m[3] || t);
    }
    if (!out.length) {
      for (const m of t.matchAll(/(?:^| )(\d{1,2})(?:\s+(ونص|ونصف|وربع))?\s+(صباحا|صباح|الصبح|فجرا|الفجر|ظهرا|الظهر|عصرا|العصر|مساء|المساء|بالليل|ليلا|الليل|am|pm)(?: |$)/g)) {
        const h = Number(m[1]);
        const min = m[2] ? (/ربع/.test(m[2]) ? 15 : 30) : 0;
        add(h, min, m[3]);
      }
    }
    return out;
  }

  function timeIn(text) {
    const raw = String(text ?? '');
    if (/بدل|instead of/i.test(raw)) {
      const before = timesIn(raw.split(/بدل|instead of/i)[0]);
      if (before.length) return before[0];
    }
    return timesIn(raw)[0] || '';
  }

  const weekdays = ['الاحد', 'الاثنين', 'الثلاثاء', 'الاربعاء', 'الخميس', 'الجمعه', 'السبت'];
  function weekdayConflict(evidence, date) {
    if (!validDate(date)) return false;
    const words = norm(evidence).split(' '), day = weekdays.findIndex(x => words.includes(x));
    return day >= 0 && day !== new Date(date + 'T12:00:00Z').getUTCDay();
  }

  function newRequest(text) {
    const t = norm(text);
    return /(?:حجز|رحله|مشوار|طلب)\s+(?:جديد|جديده|ثاني|ثانيه|تاني|تانيه|اخر|أخر|مختلف|مختلفه)|\b(?:new|another)\s+(?:booking|trip|ride)\b/.test(t);
  }

  function isFreshGreetingBooking(text) {
    const t = norm(text);
    if (/بدل|تعديل|تغيير|نفس الحجز|نفس الرحله/.test(t)) return false;
    return /^(?:السلام عليكم|وعليكم السلام|مرحبا|اهلا|صباح الخير|مساء الخير|سلام|هلا)(?: |$)/.test(t) &&
      /(?:^| )(?:محتاج|ابغي|ابي|اريد|عايز|عاوز|احجز|حجز|بكم)(?: |$)/.test(t) &&
      /(?:^| )من\s+\S+/.test(t);
  }

  function state(chat, instance) {
    return {
      contract: 'alsaeh-conversation-state-v1',
      chat_id: chat,
      instance_id: instance,
      fields: {},
      provenance: {},
      phase: 'COLLECTING_DETAILS',
      boundary_id: 0,
      last_receipt_id: 0,
      conflicts: [],
      pricing: null,
      approval: null
    };
  }

  function put(s, k, v, evidence, id) {
    if (!fieldAllowed(k) || empty(v)) return;
    if ((s.provenance[k]?.receipt_id ?? 0) > id) return;
    if (JSON.stringify(s.fields[k]) !== JSON.stringify(v)) {
      if (k === 'trip_type') {
        for (const field of Object.keys(s.fields)) {
          if ((v !== 'multiStop' && field.startsWith('trips.')) ||
              (v === 'multiStop' && /^(pickup_manually|drop_off_manually|start_date|arrival_time|end_date|departure_time)$/.test(field)) ||
              (v === 'onewayTrip' && /^(end_date|departure_time)$/.test(field))) {
            delete s.fields[field];
            delete s.provenance[field];
          }
        }
      }
      s.fields[k] = v;
      s.pricing = null;
      s.approval = null;
      s.phase = 'COLLECTING_DETAILS';
    }
    s.provenance[k] = { receipt_id: id, evidence: String(evidence ?? '').slice(0, 300) };
  }

  function acceptUpdate(s, u, message, id, rows, now) {
    if (!u || !fieldAllowed(u.field) || typeof u.value !== 'string' || typeof u.evidence !== 'string' || !u.evidence.trim() || u.evidence.length > 1500) return false;
    const msgNorm = norm(message), evNorm = norm(u.evidence);
    if (!message.includes(u.evidence) && (!evNorm || !msgNorm.includes(evNorm))) return false;
    const k = u.field, e = u.evidence, t = evNorm;
    let v = u.value.trim();
    if (empty(v) || /[\u0000-\u001f]/.test(v) || v.length > 500) return false;
    if (v === '__UNKNOWN__') {
      if (!/غير محدد|ما حددت|لم احدد|لا اعرف|مش عارف|لسه مش عارف|not decided|unknown/.test(t) || (s.provenance[k]?.receipt_id ?? 0) > id) return false;
      delete s.fields[k];
      s.provenance[k] = { receipt_id: id, evidence: e, status: 'explicitly_unknown' };
      s.pricing = null; s.approval = null; s.phase = 'COLLECTING_DETAILS';
      return true;
    }
    if (/^(adults|bags|number)$|\.number$/.test(k)) {
      if (!/^\d{1,3}$/.test(v)) return false;
      v = Number(v);
      const writtenOne = v === 1 && /number$/.test(k) && /سياره واحده|عربيه واحده|سياره|عربيه|one (vehicle|car)/.test(t);
      const zeroBags = v === 0 && k === 'bags' && /بدون شنط|ما معانا شنط|ما معنا شنط|مافي شنط|لا يوجد شنط|no bags/.test(t);
      if ((k !== 'bags' && v < 1) || (!writtenOne && !zeroBags && !new RegExp('(^|[^0-9])' + v + '([^0-9]|$)').test(digits(e)))) return false;
    } else if (k === 'gateway') {
      if (v !== 'offline_payment' || !/كاش|نقد|cash|عند السائق|للسائق/.test(t)) return false;
    } else if (k === 'package') {
      const p = packageName(e, rows) || packageName(message, rows);
      if (v !== p) return false;
    } else if (/car_type$/.test(k)) {
      const veh = vehicle(e, rows) || vehicle(message, rows);
      if (v !== veh) return false;
    } else if (k === 'trip_type') {
      const negatedReturn = /بدون عوده|مش ذهاب وعوده|مو ذهاب وعوده|ذهاب فقط|اتجاه واحد|ذهاب بس/.test(t);
      if (v === 'roundTrip' && (negatedReturn || !/ذهاب وعوده|رايح جاي|رايح راجع|round trip|رجوع|عوده/.test(t))) return false;
      if (v === 'onewayTrip' && !negatedReturn && /ذهاب وعوده|رايح جاي|round trip/.test(t)) return false;
      if (v === 'multiStop' && !/محطات|متعدد|multi stop|رحلتين|ثلاث رحلات|وبعدين|ثم /.test(t)) return false;
    } else if (/date$/.test(k)) {
      const allDates = [...datesIn(e, now), ...datesIn(message, now)];
      if (!allDates.includes(v)) return false;
      if (weekdayConflict(e, v)) {
        s.conflicts = [...s.conflicts.filter(x => x.field !== k), { field: k, code: 'DATE_WEEKDAY_CONFLICT', date: v }];
        delete s.fields[k]; delete s.provenance[k]; s.pricing = null; s.approval = null;
        return false;
      }
      s.conflicts = s.conflicts.filter(x => x.field !== k);
    } else if (/time$/.test(k)) {
      const allTimes = [...timesIn(e), ...timesIn(message)];
      if (!allTimes.includes(v)) return false;
    } else if (k === 'passenger.phone') {
      const compact = digits(e + ' ' + message).replace(/[\s()+.-]/g, '');
      v = digits(v).replace(/[\s().-]/g, '');
      if (!/^\+?\d{8,15}$/.test(v) || !compact.includes(v.replace(/^\+/, ''))) return false;
    } else if (/^(pickup_manually|drop_off_manually)$|\.(pickup_manually|drop_off_manually)$/.test(k)) {
      const ep = endpoint(v);
      if (!ep || (!hasEndpointInText(e, ep) && !hasEndpointInText(message, ep))) return false;
    } else if (k === 'passenger.full_name') {
      const vn = norm(v);
      if (!vn || (!t.includes(vn) && !msgNorm.includes(vn))) return false;
    } else if (!t.includes(norm(v))) return false;
    put(s, k, v, e, id);
    return true;
  }

  function canonicalPlaceLabel(ep, rawPart = '') {
    const map = {
      'jeddah:airport': 'مطار الملك عبدالعزيز - جدة',
      'jeddah:city': 'جدة',
      'makkah:city': 'مكة المكرمة',
      'makkah:station': 'محطة قطار مكة',
      'makkah:visit': 'مكة المكرمة - زيارات',
      'madinah:airport': 'مطار الأمير محمد بن عبدالعزيز - المدينة',
      'madinah:city': 'المدينة المنورة',
      'madinah:station': 'محطة قطار المدينة',
      'madinah:visit': 'المدينة المنورة - زيارات',
      'taif:city': 'الطائف'
    };
    return map[ep] || rawPart.trim();
  }

  function extractRouteEndpoints(text) {
    const raw = String(text ?? '');
    const t = stripGenericCityScope(norm(raw));
    const hasVisit = /زيار|ziyarat|visit/.test(t);

    // Explicit "الاستلام من X والتوصيل إلى Y"
    const explicitRe = /(?:الاستلام|الانطلاق|التحرك)\s+(?:من\s+)?(.+?)\s+(?:و?\s*(?:التوصيل|الوصول|الوجهة|الوجهه|الذهاب)\s+(?:إلى|الى|لـ|ل)?\s*)(.+?)(?=$|[،,.]|\s+(?:يوم|بتاريخ|الساعه|ساعه|احنا|إحنا|نحن|حنا|عدد|معانا|معنا|بسياره|سياره|عربيه|\d+\s*(?:ركاب|اشخاص|انفار|أنفار|شنط)))/iu;
    const em = explicitRe.exec(raw);
    if (em) {
      let a = endpoint(em[1]), b = endpoint(em[2]);
      if (a && !b && /فندق|hotel/i.test(em[2])) b = a.split(':')[0] + ':city';
      if (a && b && a !== b) {
        if (hasVisit && !a.endsWith(':visit') && !b.endsWith(':visit') && (a.startsWith('madinah') || b.startsWith('madinah'))) {
          if (b.startsWith('madinah')) b = 'madinah:visit'; else a = 'madinah:visit';
        }
        return [{ fromEp: a, toEp: b, fromLabel: canonicalPlaceLabel(a, em[1]), toLabel: canonicalPlaceLabel(b, em[2]), rawText: em[0] }];
      }
    }

    const legs = [];
    const placeToken = `(?:مطار\\s+(?:الملك\\s+عبد\\s*العزيز|الامير\\s+محمد|الأمير\\s+محمد|جدة|جده|المدينة|المدينه)|محط[ةه]\\s+قطار\\s+(?:مكة|مكه|المدينة|المدينه)|(?:الفندق|فندق)(?:\\s+(?:في\\s+|بـ?\\s*)?(?:مكة|مكه|المدينة|المدينه|جدة|جده))?|مكة(?:\\s+المكرمة)?|مكه(?:\\s+المكرمه)?|المدينة(?:\\s+المنورة)?|المدينه(?:\\s+المنوره)?|مدينه(?:\\s+المنوره)?|مدينة(?:\\s+المنورة)?|جدة|جده|الطائف|الطايف|طائف|طايف)(?:\\s+(?:في|بـ|ب|-)?\\s*(?:مكة|مكه|المدينة|المدينه|جدة|جده|الطائف|الطايف|داخل المدينة|داخل المدينه|زيارات))?`;
    const clauseRe = new RegExp(`من\\s+(${placeToken})\\s*(?:(?:إلى|الى|لـ|ل)\\s*|(?=(?:[لب]|لل)${placeToken}))((?:[لب]|لل)?${placeToken})`, 'giu');
    for (const m of raw.matchAll(clauseRe)) {
      let a = endpoint(m[1]), b = endpoint(m[2]);
      if (a && !b && /فندق|hotel/i.test(m[2])) b = a.split(':')[0] + ':city';
      if (a && b && a !== b) {
        if (hasVisit && !a.endsWith(':visit') && !b.endsWith(':visit') && (a.startsWith('madinah') || b.startsWith('madinah')) && legs.length === 0) {
          if (b.startsWith('madinah')) b = 'madinah:visit'; else a = 'madinah:visit';
        }
        legs.push({ fromEp: a, toEp: b, fromLabel: canonicalPlaceLabel(a, m[1]), toLabel: canonicalPlaceLabel(b, m[2]), index: m.index, rawText: m[0] });
      }
    }
    return legs;
  }

  const wordCounts = {
    واحد: 1, واحده: 1, وحده: 1,
    اثنين: 2, اتنين: 2, ثنتين: 2,
    ثلاث: 3, ثلاثه: 3, تلات: 3, تلاته: 3,
    اربع: 4, اربعه: 4,
    خمس: 5, خمسه: 5,
    ست: 6, سته: 6,
    سبع: 7, سبعه: 7,
    ثمان: 8, ثمانيه: 8, تمان: 8, تمانيه: 8,
    تسع: 9, تسعه: 9,
    عشر: 10, عشره: 10
  };

  function extractCount(text, kind) {
    const raw = digits(text);
    const seg = /بدل|instead of/i.test(raw) ? raw.split(/بدل|instead of/i)[0] : raw;
    const st = norm(seg);
    if (kind === 'bags') {
      if (/بدون شنط|ما معانا شنط|ما معنا شنط|مافي شنط|ما في شنط|لا يوجد شنط|ولا شنطه|صفر شنط|no bags|without bags/.test(st)) return { val: 0, ev: seg };
      if (/شنطتين|حقيبتين/.test(st)) return { val: 2, ev: seg };
      if (/شنطه واحده|حقيبه واحده/.test(st)) return { val: 1, ev: seg };
      const bm = /(\d{1,3})\s*(?:شنط(?:ه|ات)?|حقائب|حقيب(?:ه)?|bags?|suitcases?|luggage)/iu.exec(st);
      if (bm) return { val: Number(bm[1]), ev: bm[0] };
      for (const [w, n] of Object.entries(wordCounts)) {
        if (new RegExp(`(?:^| )${w}\\s+(?:شنط|حقائب|شنطه|حقيبه)(?: |$)`, 'u').test(st)) return { val: n, ev: seg };
      }
    } else if (kind === 'adults') {
      if (/شخصين|راكبين|فردين|نفرين/.test(st)) return { val: 2, ev: seg };
      if (/شخص واحد|راكب واحد|فرد واحد|لوحدي|لحالي/.test(st)) return { val: 1, ev: seg };
      const am = /(\d{1,3})\s*(?:ركاب|راكب|افراد|فرد|اشخاص|شخص|بالغين|بالغ|نفر|انفار|adults?|passengers?|people|persons?|pax)/iu.exec(st);
      if (am) return { val: Number(am[1]), ev: am[0] };
      for (const [w, n] of Object.entries(wordCounts)) {
        if (new RegExp(`(?:^| )${w}\\s+(?:ركاب|اشخاص|افراد|بالغين|نفر|انفار)(?: |$)`, 'u').test(st)) return { val: n, ev: seg };
      }
    } else if (kind === 'number') {
      if (/سيارتين|عربيتين/.test(st)) return { val: 2, ev: seg };
      if (/ثلاث سيارات|تلات سيارات|ثلاث عربيات|تلات عربيات/.test(st)) return { val: 3, ev: seg };
      if (/سياره واحده|عربيه واحده/.test(st)) return { val: 1, ev: seg };
      const nm = /(\d{1,2})\s*(?:سيارات|سياره|عربيات|عربيه|مركبات|cars?|vehicles?)/iu.exec(st);
      if (nm && Number(nm[1]) > 0) return { val: Number(nm[1]), ev: nm[0] };
    }
    return null;
  }

  function consume(s, message, id, rows, now, updates = []) {
    s = clone(s);
    const original = String(message ?? ''), t = norm(original);
    if (!t) return s;

    // 1. New booking reset check
    if ((newRequest(original) || (isFreshGreetingBooking(original) && Object.keys(s.fields).length > 0)) && id > s.boundary_id) {
      s = state(s.chat_id, s.instance_id);
      s.boundary_id = id;
    } else if ((s.phase === 'APPROVED' || s.phase === 'CANCELLED') && id > s.boundary_id &&
               /(?:محتاج|ابغي|ابي|اريد|عايز|عاوز|احجز|حجز|بكم|من\s+\S+)/.test(t) &&
               !/^(?:نعم|ايوه|ايوا|ايه|اي|اه|تمام|مضبوط|صحيح|اعتمد|اعتمد الحجز|احجز|موافق|yes|ok|confirm)/.test(t)) {
      s = state(s.chat_id, s.instance_id);
      s.boundary_id = id;
    }

    const previousType = s.fields.trip_type;
    // 2. Apply validated AI updates
    if (Array.isArray(updates)) {
      for (const u of updates.slice(0, 60)) acceptUpdate(s, u, original, id, rows, now);
    }

    // 3. Deterministic extraction of counts
    const ad = extractCount(original, 'adults');
    if (ad) put(s, 'adults', ad.val, ad.ev, id);
    const bg = extractCount(original, 'bags');
    if (bg) put(s, 'bags', bg.val, bg.ev, id);
    const num = extractCount(original, 'number');
    if (num) put(s, 'number', num.val, num.ev, id);

    // 4. Deterministic extraction of trip_type
    const negatedReturn = /بدون عوده|مش ذهاب وعوده|مو ذهاب وعوده|لا ذهاب فقط|لأ ذهاب فقط|ذهاب فقط|اتجاه واحد|ذهاب بس|مشوار واحد|توصيل فقط|one\s*way/.test(t);
    const routeLegs = extractRouteEndpoints(original);
    const isMultiLegMsg = routeLegs.length >= 2 && !(routeLegs.length === 2 && routeLegs[0].fromEp === routeLegs[1].toEp && routeLegs[0].toEp === routeLegs[1].fromEp && !/متعدد|محطات|المحطه الثانيه|وبعدين|ثم/.test(t));

    if (/متعدد المحطات|اكثر من محطه|اكتر من محطه|multi\s*stop|عدة محطات/.test(t) || isMultiLegMsg) {
      put(s, 'trip_type', 'multiStop', original, id);
    } else if (negatedReturn) {
      put(s, 'trip_type', 'onewayTrip', original, id);
    } else if (/ذهاب وعوده|ذهاب و عوده|رايح جاي|رايح راجع|round\s*trip|مع العوده|والعوده يوم|والرجوع يوم|تاريخ العوده|وقت العوده/.test(t)) {
      put(s, 'trip_type', 'roundTrip', original, id);
    }

    // 5. Route & Multi-stop legs extraction
    if (s.fields.trip_type === 'multiStop' && routeLegs.length >= 2) {
      const msgDates = datesIn(original, now);
      const msgTimes = timesIn(original);
      const msgVeh = vehicle(original, rows);
      routeLegs.slice(0, 9).forEach((leg, idx) => {
        put(s, `trips.${idx}.pickup_manually`, leg.fromLabel, leg.rawText, id);
        put(s, `trips.${idx}.drop_off_manually`, leg.toLabel, leg.rawText, id);
        if (msgDates[idx]) put(s, `trips.${idx}.trip_date`, msgDates[idx], original, id);
        if (msgTimes[idx]) put(s, `trips.${idx}.trip_time`, msgTimes[idx], original, id);
        if (msgVeh) put(s, `trips.${idx}.car_type`, msgVeh, original, id);
        if (!s.fields[`trips.${idx}.number`]) put(s, `trips.${idx}.number`, num?.val || 1, original, id);
      });
    } else if (routeLegs.length >= 1) {
      const firstLeg = routeLegs[0];
      put(s, 'pickup_manually', firstLeg.fromLabel, firstLeg.rawText, id);
      put(s, 'drop_off_manually', firstLeg.toLabel, firstLeg.rawText, id);
      if (!s.fields.trip_type) put(s, 'trip_type', 'onewayTrip', original, id);
    } else {
      // Check for single endpoint amendment (e.g. changing destination or clarifying airport/city)
      const destAmend = /(?:الوجهة|الوجهه|التوصيل|نروح|رايحين|خليها|خلي التوصيل|خلي الوجهة|خلي الوجهه|غير الوجهة|غير الوجهه|تغيير الوجهة|تغيير الوجهه|نغير الوجهة|بدل\s+\S+\s+(?:خليها|تكون|الي|إلى|لـ|ل)?)\s*(?:إلى|الى|لـ|ل)?\s*([^،,.\n]+)/iu.exec(original);
      if (destAmend) {
        const cleanDest = destAmend[1].split(/\s+(?:بدل|عوض|مش|مو|بدلا)(?=\s|$)/i)[0].trim();
        const ep = endpoint(cleanDest);
        if (ep && ep !== endpoint(s.fields.pickup_manually)) {
          put(s, 'drop_off_manually', canonicalPlaceLabel(ep, cleanDest), destAmend[0], id);
        }
      }
      const pickupAmend = /(?:الاستلام|الانطلاق|التحرك|ياخذنا من)\s*(?:من)?\s*([^،,.\n]+)/iu.exec(original);
      if (pickupAmend && !/التوصيل|الوصول|الوجهه|الوجهة/.test(pickupAmend[1])) {
        const cleanPick = pickupAmend[1].split(/\s+(?:بدل|عوض|مش|مو|بدلا)(?=\s|$)/i)[0].trim();
        const ep = endpoint(cleanPick);
        if (ep && ep !== endpoint(s.fields.drop_off_manually)) {
          put(s, 'pickup_manually', canonicalPlaceLabel(ep, cleanPick), pickupAmend[0], id);
        }
      }
      if (/^(?:من\s+)?المطار$/.test(t) && s.fields.pickup_manually) {
        const curCity = endpoint(s.fields.pickup_manually).split(':')[0];
        if (curCity === 'jeddah' || curCity === 'madinah') {
          put(s, 'pickup_manually', canonicalPlaceLabel(curCity + ':airport', original), original, id);
        }
      }
    }

    // 6. Dates & Times extraction for onewayTrip / roundTrip
    const dateTargetText = /بدل|instead of/i.test(original) ? original.split(/بدل|instead of/i)[0] : original;
    const allDates = datesIn(dateTargetText, now);
    const allTimes = timesIn(dateTargetText);
    if (s.fields.trip_type !== 'multiStop') {
      if (allDates.length >= 2 && s.fields.trip_type === 'roundTrip') {
        if (!weekdayConflict(original, allDates[0])) put(s, 'start_date', allDates[0], original, id);
        if (!weekdayConflict(original, allDates[1])) put(s, 'end_date', allDates[1], original, id);
      } else if (allDates.length >= 1) {
        const d = allDates[0];
        const isReturnDate = /(?:تاريخ|موعد|يوم)\s+(?:العوده|الرجوع)|(?:العوده|الرجوع)\s+(?:يوم|بتاريخ)/.test(t) && !!s.fields.start_date;
        const targetField = isReturnDate ? 'end_date' : 'start_date';
        if (weekdayConflict(original, d)) {
          s.conflicts = [...s.conflicts.filter(x => x.field !== targetField), { field: targetField, code: 'DATE_WEEKDAY_CONFLICT', date: d }];
          delete s.fields[targetField]; delete s.provenance[targetField]; s.approval = null; s.pricing = null;
        } else {
          s.conflicts = s.conflicts.filter(x => x.field !== targetField);
          put(s, targetField, d, original, id);
        }
      }
      if (allTimes.length >= 2 && s.fields.trip_type === 'roundTrip') {
        put(s, 'arrival_time', allTimes[0], original, id);
        put(s, 'departure_time', allTimes[1], original, id);
      } else if (allTimes.length >= 1) {
        const isReturnTime = /(?:وقت|ساعه|الساعه)\s+(?:العوده|الرجوع)|(?:العوده|الرجوع).*?(?:الساعه|ساعه|\d{1,2}:\d{2})/.test(t) && !!s.fields.arrival_time;
        put(s, isReturnTime ? 'departure_time' : 'arrival_time', allTimes[0], original, id);
      }
    } else {
      for (let i = 0; i < 9; i++) {
        if (!s.fields[`trips.${i}.pickup_manually`]) break;
        if (!s.fields[`trips.${i}.trip_date`] && allDates[i]) put(s, `trips.${i}.trip_date`, allDates[i], original, id);
        if (!s.fields[`trips.${i}.trip_time`] && allTimes[i]) put(s, `trips.${i}.trip_time`, allTimes[i], original, id);
      }
    }

    if (s.conflicts.length === 1 && /^(اعتمد التاريخ|التاريخ صحيح|نفس التاريخ)$/.test(t)) {
      const c = s.conflicts[0];
      put(s, c.field, c.date, original, id);
      s.conflicts = [];
    }

    // 7. Vehicle & Package & Cheapest vehicle selection
    const directVeh = vehicle(original, rows);
    if (directVeh) {
      if (s.fields.trip_type === 'multiStop') {
        for (let i = 0; i < 9; i++) {
          if (s.fields[`trips.${i}.pickup_manually`]) put(s, `trips.${i}.car_type`, directVeh, original, id);
        }
      } else {
        put(s, 'car_type', directVeh, original, id);
      }
    } else if (/(?:ارخص|أرخص|اقل سعر|أقل سعر|cheapest)/.test(t) && /(?:احجز|اختار|ابغي|ابي|ابغى|اريد|عايز|عاوز|خليها|اعتمد|خذ|عطني|اعطني)/.test(t) &&
               s.fields.pickup_manually && s.fields.drop_off_manually) {
      const matching = rows.filter(r =>
        routeMatches(r, s.fields.pickup_manually, s.fields.drop_off_manually) &&
        (!s.fields.package || r.Package === s.fields.package) &&
        (!s.fields.adults || Number(r.Seats) >= s.fields.adults) &&
        (s.fields.bags == null || (!empty(r['Max Bags']) && Number(r['Max Bags']) >= s.fields.bags))
      ).sort((a, b) => Number(a['Price (SR)']) - Number(b['Price (SR)']));
      if (matching.length) put(s, 'car_type', matching[0].Vehicle, original, id);
    }

    const directPkg = packageName(original, rows);
    if (directPkg) put(s, 'package', directPkg, original, id);

    if (s.fields.package && s.fields.pickup_manually && s.fields.drop_off_manually && !directPkg) {
      const routeInPkg = rows.some(r => routeMatches(r, s.fields.pickup_manually, s.fields.drop_off_manually) && r.Package === s.fields.package);
      const routeInAny = rows.some(r => routeMatches(r, s.fields.pickup_manually, s.fields.drop_off_manually));
      if (!routeInPkg && routeInAny) {
        delete s.fields.package;
        delete s.provenance.package;
      }
    }

    // Default vehicle count (number = 1) when vehicle is selected and 1 vehicle fits passengers/bags
    if (s.fields.trip_type === 'multiStop') {
      for (let i = 0; i < 9; i++) {
        if (s.fields[`trips.${i}.car_type`] && !s.fields[`trips.${i}.number`]) {
          put(s, `trips.${i}.number`, 1, original, id);
        }
      }
    } else if (s.fields.car_type && !s.fields.number) {
      const vehRow = rows.find(r => r.Vehicle === s.fields.car_type);
      const fitsOne = !vehRow || ((!s.fields.adults || Number(vehRow.Seats) >= s.fields.adults) && (s.fields.bags == null || empty(vehRow['Max Bags']) || Number(vehRow['Max Bags']) >= s.fields.bags));
      if (fitsOne) put(s, 'number', 1, original, id);
    }

    // 8. Phone, Name, Payment gateway
    const numeric = digits(original);
    const phoneMatch = /(?:^|[\s,،;؛:])(?:(?:رقم\s*)?(?:الجوال|الموبايل|الهاتف|التليفون|التواصل)|رقمي|جوالي|موبايلي|phone|mobile)?\s*[:：=-]?\s*(\+?(?:966|20|971|965|973|974|968)?0?[15]\d{7,10})(?=$|[\s,،.;؛!؟])/u.exec(numeric);
    if (phoneMatch) {
      put(s, 'passenger.phone', phoneMatch[1].replace(/[\s().-]/g, ''), phoneMatch[0], id);
    } else if (/^(?:\+?[0-9][0-9 ().-]{7,18})$/.test(numeric.trim())) {
      put(s, 'passenger.phone', numeric.trim().replace(/[\s().-]/g, ''), original, id);
    }

    const nameMatch = /(?:الاسم الكامل|اسم الراكب|الاسم|اسمي|باسم|حجز باسم|my name is|name is)\s*[:：=-]?\s*([\p{L}]{2,}(?:\s+[\p{L}]{2,}){1,3})/iu.exec(original);
    if (nameMatch) {
      const cleanName = nameMatch[1].replace(/\s+(?:ورقمي|ورقم|وجوالي|والجوال|والدفع|كاش|نقد|نقدي|يوم|الساعه|ساعه).*$/iu, '').trim();
      if (cleanName && cleanName.split(/\s+/).length >= 2 && !/^(?:الراكب|الكريم|العميل|غير مذكور)$/.test(norm(cleanName))) {
        put(s, 'passenger.full_name', cleanName, nameMatch[0], id);
      }
    }

    if (/(?:الدفع|دفع|طريقة الدفع|payment).*(?:كاش|نقد|cash)|(?:^|[\s،,])(كاش|نقدي|نقدا|نقد|cash)(?: للسائق| عند السائق| عند الوصول)?(?:$|[\s،.!؟])/.test(t)) {
      put(s, 'gateway', 'offline_payment', original, id);
    }

    // Cleanup incompatible fields if trip_type changed
    if (s.fields.trip_type !== previousType) {
      for (const k of Object.keys(s.fields)) {
        if ((s.fields.trip_type !== 'multiStop' && k.startsWith('trips.')) ||
            (s.fields.trip_type === 'multiStop' && /^(pickup_manually|drop_off_manually|start_date|arrival_time|end_date|departure_time)$/.test(k)) ||
            (s.fields.trip_type === 'onewayTrip' && /^(end_date|departure_time)$/.test(k))) {
          delete s.fields[k];
          delete s.provenance[k];
        }
      }
    }

    // 9. Explicit cancellation
    if (/^(?:لا|الغاء|الغي|الغ الحجز|الغاء الحجز|كنسل|لا اوافق|بطلت|ما ابغى احجز|مش عايز احجز|cancel|رفض)$/.test(t) ||
        /(?:الغي|الغاء|كنسل)\s+(?:الحجز|الطلب|الرحله|المشوار)/.test(t)) {
      s.phase = 'CANCELLED';
      s.approval = null;
      s.pricing = null;
    }

    s.last_receipt_id = Math.max(s.last_receipt_id, id);
    return s;
  }

  function restore(rows, chat, instance, currentId, now) {
    let s = state(chat, instance);
    const sorted = rows.filter(r => r.chat_id === chat && r.provider_instance === instance && r.provider === 'evolution' && Number(r.id) < currentId).sort((a, b) => Number(a.id) - Number(b.id));
    for (const r of sorted) {
      if (r.role === 'user' && (newRequest(r.content) || (Object.keys(s.fields).length > 0 && isFreshGreetingBooking(r.content)))) {
        s = state(chat, instance);
        s.boundary_id = Number(r.id);
      }
      if (r.role !== 'assistant' || r.delivery_state !== 'provider_accepted' || !r.provider_message_id) continue;
      let p;
      try { p = JSON.parse(r.booking_proposal_json); } catch { continue; }
      if (p?.contract === 'alsaeh-test-approval-ack-v1') {
        s.phase = 'APPROVED';
        continue;
      }
      const c = p?.conversation_state;
      if (c?.contract !== 'alsaeh-conversation-state-v1' || c.chat_id !== chat || c.instance_id !== instance || !c.fields || !c.provenance || !Number.isSafeInteger(c.last_receipt_id) || c.last_receipt_id >= Number(r.id) || c.last_receipt_id < s.boundary_id) continue;
      if (Object.keys(c.fields).some(k => !fieldAllowed(k) || !c.provenance[k] || c.provenance[k].receipt_id > c.last_receipt_id)) continue;
      s = clone(c);
      if (p.test_approval?.status === 'approved_in_test_mode') {
        s.phase = 'APPROVED';
        s.approval = clone(p.test_approval);
      }
    }
    return s;
  }

  function legsFor(s) {
    const f = s.fields, p = Object.fromEntries(Object.entries(f).filter(([k]) => !k.includes('.') && !['package', 'bags'].includes(k)));
    p.passenger = { full_name: f['passenger.full_name'], phone: f['passenger.phone'] };
    if (Number.isSafeInteger(f.bags)) p.customer_notes = 'عدد الحقائب: ' + f.bags;
    if (f.trip_type === 'multiStop') {
      p.trips = [];
      for (let i = 0; i < 10; i++) {
        const a = Object.fromEntries(Object.entries(f).filter(([k]) => k.startsWith('trips.' + i + '.')).map(([k, v]) => [k.split('.').at(-1), v]));
        if (Object.keys(a).length) {
          if (!a.car_type && f.car_type) a.car_type = f.car_type;
          if (!a.number && (f.number || a.car_type)) a.number = f.number || 1;
          p.trips.push(a);
        }
      }
      delete p.car_type;
      delete p.number;
    }
    return p;
  }

  function pricing(s, rows, now, fetched) {
    const f = s.fields, payload = legsFor(s), leg = (p, dateKey = 'start_date', timeKey = 'arrival_time') => ({ from: p.pickup_manually, to: p.drop_off_manually, vehicle: p.car_type, count: p.number, date: p[dateKey], time: p[timeKey] });
    if (!rows.length || rows.some(r => r.error) || !Number.isFinite(Date.parse(fetched)) || now - Date.parse(fetched) > 60000 || Date.parse(fetched) > now) return { code: 'PRICE_UNAVAILABLE' };
    const legs = f.trip_type === 'multiStop' ? (payload.trips ?? []).map(p => leg(p, 'trip_date', 'trip_time')) : [leg(payload)];
    if (f.trip_type === 'roundTrip') legs.push({ ...legs[0], from: payload.drop_off_manually, to: payload.pickup_manually, date: payload.end_date, time: payload.departure_time });
    if (!legs.length || legs.some(l => !l.from || !l.to)) return { code: 'ROUTE_REQUIRED' };

    let candidates = legs.map(l => rows.filter(r => routeMatches(r, l.from, l.to) && (!l.vehicle || r.Vehicle === l.vehicle) && (!f.package || r.Package === f.package)));
    if (candidates.some(c => !c.length)) {
      const routeOnly = legs.map(l => rows.filter(r => routeMatches(r, l.from, l.to)));
      if (routeOnly.some(c => !c.length)) return { code: 'ROUTE_UNAVAILABLE' };
      return { code: f.package ? 'PACKAGE_ROUTE_UNAVAILABLE' : 'PRICE_UNAVAILABLE' };
    }

    const commonOptions = candidates[0].filter(r => candidates.every(c => c.some(x => x.Package === r.Package && (f.trip_type === 'multiStop' || x.Vehicle === r.Vehicle))));
    let options = commonOptions;
    let perLegPackage = false;
    if (!options.length && f.trip_type === 'multiStop') {
      options = candidates[0];
      perLegPackage = true;
    }
    if (!options.length) return { code: 'PRICE_UNAVAILABLE' };
    if (legs.some(l => !l.vehicle)) return { code: 'OPTIONS', rows: options };

    const packages = [...new Set(options.map(r => r.Package))];
    if (!f.package && packages.length > 1) return { code: 'PACKAGE_REQUIRED', rows: options };
    const pkg = f.package ?? packages[0];

    candidates = candidates.map(c => {
      const byPkg = c.filter(r => r.Package === pkg);
      if (byPkg.length) return byPkg;
      return perLegPackage ? c : [];
    });
    if (candidates.some(c => c.length !== 1)) return { code: 'PRICE_AMBIGUOUS' };
    const refs = candidates.map(c => c[0]);
    if (refs.some(r => !Number.isFinite(Number(r['Price (SR)'])) || Number(r['Price (SR)']) <= 0)) return { code: 'PRICE_UNAVAILABLE' };

    const counts = legs.map(l => Number.isSafeInteger(l.count) && l.count >= 1 ? l.count : 1);
    legs.forEach((l, i) => { l.count = counts[i]; });
    if (f.trip_type === 'multiStop') payload.trips.forEach((l, i) => { l.number = counts[i]; });
    else payload.number = counts[0];

    const totals = refs.map((r, i) => Math.round(Number(r['Price (SR)']) * 100) * counts[i] / 100);
    let suitability = 'VERIFIED';
    for (let i = 0; i < refs.length; i++) {
      const r = refs[i], seats = Number(r.Seats), bags = r['Max Bags'];
      if (!Number.isSafeInteger(seats) || seats < 1) return { code: 'CAPACITY_UNVERIFIED' };
      if (f.adults && f.adults > seats * counts[i]) return { code: 'PASSENGER_CAPACITY', rows: rows.filter(x => routeMatches(x, legs[i].from, legs[i].to)) };
      if (f.bags != null && (empty(bags) || !Number.isSafeInteger(Number(bags)) || Number(bags) < 0)) suitability = 'LUGGAGE_UNVERIFIED';
      else if (f.bags != null && f.bags > Number(bags) * counts[i]) return { code: 'LUGGAGE_CAPACITY', rows: rows.filter(x => routeMatches(x, legs[i].from, legs[i].to)) };
    }
    if (f.trip_type === 'multiStop') payload.trips.forEach((l, i) => l.total = totals[i]);
    else if (f.trip_type === 'roundTrip') { payload.total_outbound = totals[0]; payload.total_return = totals[1]; }
    else payload.total = totals[0];

    return {
      code: 'PRICED',
      package: pkg,
      payload,
      totals,
      suitability,
      rows: refs,
      source: refs.map((r, i) => ({
        row_number: r.row_number,
        package: r.Package,
        route: r['Route (AR)'] || r['Route (EN)'],
        route_en: r['Route (EN)'],
        vehicle: r.Vehicle,
        seats: Number(r.Seats),
        max_bags: Number(r['Max Bags']),
        unit_price: Number(r['Price (SR)']),
        count: counts[i],
        total: totals[i]
      }))
    };
  }

  const labels = {
    package: 'الباقة',
    trip_type: 'نوع الرحلة',
    pickup_manually: 'نقطة الاستلام',
    drop_off_manually: 'الوجهة',
    start_date: 'تاريخ الرحلة',
    arrival_time: 'وقت التحرك',
    end_date: 'تاريخ العودة',
    departure_time: 'وقت العودة',
    adults: 'عدد الركاب',
    bags: 'عدد الشنط',
    number: 'عدد السيارات',
    car_type: 'نوع السيارة',
    'passenger.full_name': 'اسم الراكب الكريم',
    'passenger.phone': 'رقم الجوال',
    gateway: 'طريقة الدفع (مثل كاش عند السائق)'
  };

  function missing(s) {
    const f = s.fields;
    let required = ['trip_type', 'adults', 'bags', 'passenger.full_name', 'passenger.phone', 'gateway'];
    if (f.trip_type === 'multiStop') {
      const legCount = Math.max(2, legsFor(s).trips?.length ?? 0);
      for (let i = 0; i < legCount; i++) {
        required.push(...['pickup_manually', 'drop_off_manually', 'trip_date', 'trip_time', 'car_type', 'number'].map(k => 'trips.' + i + '.' + k));
      }
    } else {
      required.push('pickup_manually', 'drop_off_manually', 'start_date', 'arrival_time', 'car_type', 'number', ...(f.trip_type === 'roundTrip' ? ['end_date', 'departure_time'] : []));
    }
    return required.filter(k => empty(f[k]));
  }

  function pkgAr(pkg) {
    if (/Nusuk/i.test(pkg)) return 'باقة نسك';
    if (/Umrah/i.test(pkg)) return 'موسم العمرة';
    return pkg;
  }

  function reply(s, q, collect = true, userMessage = '') {
    const ut = norm(userMessage);
    if (/بالساعه|ساعات|ايجار بالساعه|حجز بالساعه|hourly/.test(ut)) {
      return 'حياك الله، الحجز بالساعة غير متوفر حاليًا، خدمتنا بنظام التوصيل بين المدن والمطارات (مثل مطار جدة ⇌ مكة أو مكة ⇌ المدينة). إذا عندك مسار محدد أبشر، من وين لوين رحلتك؟';
    }
    if (s.conflicts.length) {
      const c = s.conflicts[0];
      return 'التاريخ ' + c.date + ' يوافق يوم ' + weekdays[new Date(c.date + 'T12:00:00Z').getUTCDay()] + '، وهو مختلف عن اليوم اللي ذكرته. تحب نعتمد التاريخ ' + c.date + ' ولا أي يوم؟';
    }
    if (q.code === 'PASSENGER_CAPACITY' || q.code === 'LUGGAGE_CAPACITY') {
      const fitting = (q.rows || []).filter(r =>
        (!s.fields.adults || Number(r.Seats) >= s.fields.adults) &&
        (s.fields.bags == null || (!empty(r['Max Bags']) && Number(r['Max Bags']) >= s.fields.bags))
      ).sort((a, b) => Number(a['Price (SR)']) - Number(b['Price (SR)']));
      const reason = q.code === 'PASSENGER_CAPACITY'
        ? `السيارة المختارة (${vehicleAr[s.fields.car_type] || s.fields.car_type}) ما تكفي ${s.fields.adults} ركاب.`
        : `سعة الشنط في (${vehicleAr[s.fields.car_type] || s.fields.car_type}) أقل من ${s.fields.bags} شنط.`;
      if (fitting.length) {
        const best = fitting.slice(0, 3).map(r => `${vehicleAr[r.Vehicle] || r.Vehicle}: ${r['Price (SR)']} ريال (${r.Seats} ركاب، حتى ${r['Max Bags']} شنط)`).join('، أو ');
        return `${reason} أنسب خيار يكفيكم: ${best}. أي خيار تفضّل أو تحب ناخذ أكثر من سيارة؟`;
      }
      return `${reason} ما فيه سيارة واحدة تكفي هذا العدد، تحب نحجز لك سيارتين؟`;
    }
    if (q.code === 'PACKAGE_REQUIRED' && Array.isArray(q.rows) && q.rows.length) {
      const opts = q.rows.map(r => `${pkgAr(r.Package)}: ${r['Price (SR)']} ريال`).join(' | ');
      return `هذا المسار متوفر على باقتين لسيارة ${vehicleAr[s.fields.car_type] || s.fields.car_type} (${opts}). أي باقة تفضّل نعتمدها؟`;
    }
    const messages = {
      ROUTE_REQUIRED: 'حياك الله، من وين الاستلام ووين الوجهة؟ (اذكر المدينة وهل الموقع مطار أو فندق داخل المدينة).',
      ROUTE_UNAVAILABLE: 'المسار المطلوب غير مدرج في قائمة الأسعار المعتمدة حاليًا. تحب أتحقق لك من مسار ثاني أو أحول طلبك لخدمة العملاء؟',
      PACKAGE_ROUTE_UNAVAILABLE: 'الباقة المختارة ما تشمل هذا المسار والسيارة. تحب نعتمد الباقة المتاحة للمسار؟',
      PACKAGE_REQUIRED: 'المسار متوفر في باقة موسم العمرة وباقة نسك. أي باقة تفضّل؟',
      PRICE_AMBIGUOUS: 'يوجد أكثر من خيار سعر لنفس المسار؛ أي باقة أو سيارة تفضّل؟',
      PRICE_UNAVAILABLE: 'أعتذر منك، تعذّر التحقق من السعر المعتمد حاليًا. ممكن توضح المسار والسيارة المطلوبة؟',
      VEHICLE_COUNT_REQUIRED: 'كم سيارة تحتاج للرحلة؟',
      CAPACITY_UNVERIFIED: 'سعة السيارة تحتاج تأكيد قبل اعتمادها. أي سيارة ثانية تفضّل؟'
    };
    if (q.code === 'OPTIONS') {
      let options = q.rows.filter(r =>
        (!s.fields.adults || Number(r.Seats) >= s.fields.adults) &&
        (s.fields.bags == null || (!empty(r['Max Bags']) && Number(r['Max Bags']) >= s.fields.bags))
      ).sort((a, b) => Number(a['Price (SR)']) - Number(b['Price (SR)']));
      if (!options.length) {
        return 'ما فيه سيارة واحدة تتسع لـ ' + (s.fields.adults || '') + ' ركاب و' + (s.fields.bags || '') + ' شنط. تحب نرتب لك سيارتين أو باص كوستر/كبير؟';
      }
      const smallGroup = (s.fields.adults || 1) <= 11 && (s.fields.bags || 0) <= 10 && !/باص|كوستر|حافله|كل السيارات|جميع السيارات/.test(ut);
      if (smallGroup) {
        const standard = options.filter(r => !['Bus', 'Coaster'].includes(r.Vehicle));
        if (standard.length) options = standard;
      }
      const routeTitle = q.rows[0]?.['Route (AR)'] || (s.fields.pickup_manually + ' ⇌ ' + s.fields.drop_off_manually);
      const pkgTitle = pkgAr(q.rows[0]?.Package || '');
      const paxNote = s.fields.adults ? ` لـ ${s.fields.adults} ركاب` + (s.fields.bags != null ? ` و${s.fields.bags} شنط` : '') : '';
      const list = options.slice(0, 4).map(r =>
        `- ${vehicleAr[r.Vehicle] || r.Vehicle}: ${r['Price (SR)']} ريال (${r.Seats} ركاب، حتى ${r['Max Bags']} شنط)`
      ).join('\n');
      return `للرحلة (${routeTitle} - ${pkgTitle})${paxNote}، السيارات المناسبة وسعر الاتجاه الواحد:\n${list}\nأي سيارة تفضّل نعتمدها لك؟`;
    }
    if (q.code !== 'PRICED') return messages[q.code] ?? messages.PRICE_UNAVAILABLE;

    const totalSum = q.totals.reduce((a, b) => a + b, 0);
    const first = q.source[0];
    const tripDesc = q.source.length === 1
      ? `${vehicleAr[first.vehicle] || first.vehicle} على مسار (${first.route} - ${pkgAr(q.package)}) بسعر ${totalSum} ريال`
      : q.source.map((r, i) => `المرحلة ${i + 1} (${r.route} - ${vehicleAr[r.vehicle] || r.vehicle}): ${r.total} ريال`).join('، ') + ` — الإجمالي: ${totalSum} ريال`;

    if (/غالي|كثير|خصم|تخفيض|ارخص|أرخص/.test(ut)) {
      const m = missing(s);
      const nextQ = m.length ? 'لو مناسب لك نكمل، ممكن ' + m.slice(0, 2).map(k => labels[k] || 'تفاصيل الرحلة').join(' و') + '؟' : 'تحب نعتمد هذا الخيار؟';
      return `أسعارنا رسمية وثابتة شاملة التوصيل الخاص (${tripDesc}). ${nextQ}`;
    }

    const m = missing(s);
    if (collect && m.length) {
      const ask = m.slice(0, 2).map(k => {
        const leg = /^trips\.(\d+)\.(.*)$/.exec(k);
        return labels[k] ?? (leg ? ((labels[leg[2]] ?? ({ trip_date: 'تاريخ الرحلة', trip_time: 'وقت التحرك' }[leg[2]]) ?? 'تفاصيل الرحلة') + ' للمحطة ' + (+leg[1] + 1)) : 'تفاصيل الرحلة');
      }).join(' و');
      return `ممتاز، السعر المعتمد لـ ${tripDesc}. عشان أجهّز لك ملخص الحجز، ممكن تزودني بـ ${ask}؟`;
    }
    return `السعر المعتمد لـ ${tripDesc}.`;
  }

  return { norm, digits, vehicle, packageName, endpoint, routeMatches, datesIn, dateIn, timesIn, timeIn, weekdayConflict, newRequest, isFreshGreetingBooking, state, consume, restore, pricing, missing, reply, legsFor, acceptUpdate, weekdays };
})();

const item = $json;
const chatId = $('WhatsApp Event').first().json.message?.chat?.id;
if (typeof chatId !== 'string' || !chatId.startsWith('wa|')) throw Error('WHATSAPP_CONTEXT_CHAT_REQUIRED');

let carPricesText = String(item.carPricesText ?? '').trim();
if (!carPricesText) {
  carPricesText = 'تعذر عرض قائمة الأسعار حاليًا. اعتذر من العميل بلطف، وادعه يسأل عن مسار محدد، ولا تخترع أي سعر.';
}

const erp_price_packages = [...new Set($('Get Car Prices').all().map(i => i.json?.Package).filter(p => typeof p === 'string' && p.trim()))];

const event = $('WhatsApp Event').first().json;
const receipt = $('Verified WhatsApp Receipt').first().json;
const config = $('WhatsApp Configuration').first().json;
const rateRows = $('Get Car Prices').all().map(x => x.json).filter(r => r && typeof r === 'object' && !('error' in r));
const allHistory = $('Get Chat History').all().map(x => x.json).filter(r => r.chat_id === chatId && r.provider === 'evolution' && r.provider_instance === config.INSTANCE_NAME && Number(r.id) < Number(receipt.id));
const leads = $('Get Current Lead For Booking Snapshot').all().map(x => x.json).filter(x => x.id != null);
if (leads.length > 1 || leads.some(x => x.chat_id !== chatId)) throw Error('BOOKING_STATE_LEAD_CONFLICT');
const bookedAt = Date.parse(leads[0]?.booked_at ?? '');
let stateRows = allHistory.filter(r => !Number.isFinite(bookedAt) || Date.parse(r.createdAt) > bookedAt);

let boundary = 0, closed = false, lastUserAt = 0, hasDraftFields = false;
for (const row of stateRows.slice().sort((a, b) => Number(a.id) - Number(b.id))) {
  if (row.role === 'assistant' && row.delivery_state === 'provider_accepted') {
    try {
      const p = JSON.parse(row.booking_proposal_json);
      if (p?.test_approval?.status === 'approved_in_test_mode' || p?.contract === 'alsaeh-test-approval-ack-v1' || p?.conversation_state?.phase === 'CANCELLED') closed = true;
      if (p?.conversation_state?.fields && Object.keys(p.conversation_state.fields).length > 0) hasDraftFields = true;
    } catch {}
  }
  if (row.role === 'user') {
    const rowAt = Date.parse(row.createdAt) || 0;
    const gapExpired = lastUserAt > 0 && rowAt > lastUserAt && (rowAt - lastUserAt) > 30 * 60 * 1000 && hasDraftFields && Conversation.isFreshGreetingBooking(row.content);
    if (Conversation.newRequest(row.content) ||
        (closed && /(محتاج|ابغي|ابي|اريد|عايز|عاوز|احجز|حجز|بكم).*(عربيه|سياره|نقل|من |رحله)/.test(Conversation.norm(row.content))) ||
        (hasDraftFields && Conversation.isFreshGreetingBooking(row.content)) ||
        gapExpired) {
      boundary = Number(row.id);
      closed = false;
      hasDraftFields = false;
    }
    if (rowAt) lastUserAt = rowAt;
  }
}

let userMessage = String(item.userMessage ?? item.text ?? item.message?.text ?? '');
if (Conversation.newRequest(userMessage) ||
    (closed && /(محتاج|ابغي|ابي|اريد|عايز|عاوز|احجز|حجز|بكم).*(عربيه|سياره|نقل|من |رحله)/.test(Conversation.norm(userMessage))) ||
    (hasDraftFields && Conversation.isFreshGreetingBooking(userMessage))) {
  boundary = Number(receipt.id);
}

stateRows = stateRows.filter(r => Number(r.id) >= boundary);
let bookingState = Conversation.restore(stateRows, chatId, config.INSTANCE_NAME, Number(receipt.id), Date.now());
bookingState.boundary_id = Math.max(bookingState.boundary_id, boundary);
const customerEvidence = stateRows.filter(r => r.role === 'user' && r.message_type === 'text').map(r => ({ id: Number(r.id), content: r.content, created_at: r.createdAt }));
for (const row of customerEvidence.filter(r => r.id > bookingState.last_receipt_id)) {
  bookingState = Conversation.consume(bookingState, row.content, row.id, rateRows, Date.parse(row.created_at) || Date.now());
}
bookingState = Conversation.consume(bookingState, userMessage, Number(receipt.id), rateRows, Date.now());

// Build bounded chatHistoryText scoped to current booking only (last 6 messages)
const scopedHistoryLines = stateRows
  .slice()
  .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || Number(a.id) - Number(b.id))
  .filter(r => String(r.content ?? '').trim() !== '')
  .slice(-6)
  .map(r => (r.role === 'assistant' ? 'المساعد: ' : 'العميل: ') + JSON.stringify(String(r.content).replace(/\s*\[TICKET_FILE_ID:[A-Za-z0-9_\-]+\]/g, '').trim().slice(0, 350)));
const scopedChatHistoryText = scopedHistoryLines.length
  ? scopedHistoryLines.join('\n')
  : 'لا يوجد سياق سابق لهذا الطلب.';

// Build compact scopedCarPricesText (relevant routes first, saving ~70% pricing tokens)
function formatCompactRows(rowsToFormat) {
  const byPkg = {};
  for (const r of rowsToFormat) {
    const pkg = r.Package || 'عام';
    const route = r['Route (AR)'] || r['Route (EN)'] || '';
    if (!byPkg[pkg]) byPkg[pkg] = {};
    if (!byPkg[pkg][route]) byPkg[pkg][route] = [];
    byPkg[pkg][route].push(`${r.Vehicle}(${r.Seats}ركاب/${r['Max Bags']}شنط):${r['Price (SR)']}ريال`);
  }
  return Object.entries(byPkg).map(([pkg, routes]) =>
    pkg + ':\n' + Object.entries(routes).map(([rt, vehs]) => `- ${rt}: ${vehs.join('، ')}`).join('\n')
  ).join('\n');
}

let scopedCarPricesText = carPricesText;
if (rateRows.length) {
  const f = bookingState.fields || {};
  const matchedRows = [];
  const addMatching = (from, to) => {
    if (!from || !to) return;
    for (const r of rateRows) {
      if (Conversation.routeMatches(r, from, to) && !matchedRows.includes(r)) matchedRows.push(r);
    }
  };
  addMatching(f.pickup_manually, f.drop_off_manually);
  for (let i = 0; i < 9; i++) addMatching(f[`trips.${i}.pickup_manually`], f[`trips.${i}.drop_off_manually`]);
  if (matchedRows.length) {
    const allRoutesSummary = [...new Set(rateRows.map(r => r['Route (AR)'] || r['Route (EN)']))].join(' | ');
    scopedCarPricesText = formatCompactRows(matchedRows) + '\n(المسارات الأخرى المتوفرة في الشيت: ' + allRoutesSummary + ')';
  } else {
    scopedCarPricesText = formatCompactRows(rateRows);
  }
}

const compactStateJson = JSON.stringify({
  phase: bookingState.phase,
  fields: bookingState.fields,
  missing: Conversation.missing(bookingState),
  conflicts: bookingState.conflicts
});
const recentEvidenceJson = JSON.stringify(customerEvidence.slice(-4));

return [{
  json: {
    ...item,
    chatHistoryText: scopedChatHistoryText,
    scopedCarPricesText,
    compactStateJson,
    recentEvidenceJson,
    booking_conversation_state: bookingState,
    customer_evidence: customerEvidence,
    current_receipt_id: Number(receipt.id),
    current_input_type: event.inputType ?? item.inputType,
    erp_price_packages,
    carPricesText,
    userMessage: String(item.userMessage ?? item.text ?? item.message?.text ?? ''),
    chat_id: chatId,
    currentDateTime: new Date().toISOString(),
    timezone: 'Asia/Riyadh',
    timestamp: Date.now()
  }
}];
