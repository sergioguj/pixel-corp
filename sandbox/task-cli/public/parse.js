'use strict';
/* Parser de tareas en lenguaje natural (español). Módulo compartido navegador + Node. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else root.TaskParse = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const B = String.raw`(?<![\p{L}\p{N}_])`; // inicio de palabra
  const E = String.raw`(?![\p{L}\p{N}_])`; // fin de palabra
  const DAYS = {
    domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6,
  };

  const pad = (n) => String(n).padStart(2, '0');
  const strip = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  function fmtDate(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function addDays(base, n) {
    return new Date(base.getFullYear(), base.getMonth(), base.getDate() + n);
  }

  function validDate(y, m, d) {
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
  }

  // Cada regla: regex + resolver(match, today) -> Date | null (null = no válido, no se consume)
  const DATE_RULES = [
    {
      re: new RegExp(String.raw`${B}(?:el\s+)?(\d{1,2})/(\d{1,2})/(\d{4})(?![\p{L}\p{N}_/])`, 'iu'),
      get: (m) => validDate(Number(m[3]), Number(m[2]), Number(m[1])),
    },
    {
      re: new RegExp(String.raw`${B}(?:el\s+)?(\d{1,2})/(\d{1,2})(?![\p{L}\p{N}_/])`, 'iu'),
      get: (m, today) => {
        const d = Number(m[1]);
        const mo = Number(m[2]);
        for (let y = today.getFullYear(); y <= today.getFullYear() + 8; y++) {
          const dt = validDate(y, mo, d);
          if (dt && dt >= today) return dt;
        }
        return null;
      },
    },
    { re: new RegExp(String.raw`${B}pasado\s+ma[ñn]ana${E}`, 'iu'), get: (m, t) => addDays(t, 2) },
    { re: new RegExp(String.raw`${B}ma[ñn]ana${E}`, 'iu'), get: (m, t) => addDays(t, 1) },
    { re: new RegExp(String.raw`${B}hoy${E}`, 'iu'), get: (m, t) => t },
    {
      re: new RegExp(String.raw`${B}en\s+(\d{1,3})\s+(d[ií]as?|semanas?)${E}`, 'iu'),
      get: (m, t) => {
        const n = Number(m[1]);
        return addDays(t, /^s/i.test(strip(m[2])) ? n * 7 : n);
      },
    },
    {
      re: new RegExp(String.raw`${B}(?:el\s+)?(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)${E}`, 'iu'),
      get: (m, t) => {
        const target = DAYS[strip(m[1])];
        const diff = (target - t.getDay() + 7) % 7 || 7;
        return addDays(t, diff);
      },
    },
  ];

  function extractDate(s, today) {
    let best = null;
    for (const rule of DATE_RULES) {
      const re = new RegExp(rule.re.source, 'giu');
      let m;
      while ((m = re.exec(s))) {
        const date = rule.get(m, today);
        if (!date) continue;
        if (!best || m.index < best.index || (m.index === best.index && m[0].length > best.len)) {
          best = { index: m.index, len: m[0].length, date };
        }
        break;
      }
    }
    if (!best) return { text: s, date: null };
    return { text: s.slice(0, best.index) + ' ' + s.slice(best.index + best.len), date: best.date };
  }

  function extractTime(s) {
    const reColon = new RegExp(String.raw`(?<![\p{L}\p{N}_:/])(?:a\s+las?\s+)?(\d{1,2}):(\d{2})(?![\p{L}\p{N}_:/])`, 'giu');
    const reHour = new RegExp(String.raw`(?<![\p{L}\p{N}_])a\s+las?\s+(\d{1,2})(?![\p{L}\p{N}_:/])`, 'giu');
    for (const [re, hasMin] of [[reColon, true], [reHour, false]]) {
      let m;
      while ((m = re.exec(s))) {
        const h = Number(m[1]);
        const min = hasMin ? Number(m[2]) : 0;
        if (h > 23 || min > 59) continue;
        return {
          text: s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length),
          time: `${pad(h)}:${pad(min)}`,
        };
      }
    }
    return { text: s, time: null };
  }

  function parseTask(input, now) {
    now = now instanceof Date ? now : new Date();
    let s = typeof input === 'string' ? input.normalize('NFC') : '';

    const tags = [];
    s = s.replace(/(?<![\p{L}\p{N}_#])#([\p{L}\p{N}_-]+)/gu, (all, tag) => {
      const t = tag.toLowerCase();
      if (!tags.includes(t)) tags.push(t);
      return ' ';
    });

    let priority = 'normal';
    let sawLow = false;
    s = s.replace(/(?<!\S)(!{2,}|!alta|!baja)(?![\p{L}\p{N}_])/giu, (all, p) => {
      if (/baja/i.test(p)) sawLow = true;
      else priority = 'high';
      return ' ';
    });
    if (sawLow && priority !== 'high') priority = 'low';

    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const d = extractDate(s, today);
    s = d.text;
    const t = extractTime(s);
    s = t.text;

    let dueAt = null;
    const date = d.date || (t.time ? today : null);
    if (date) dueAt = fmtDate(date) + (t.time ? `T${t.time}` : '');

    const title = s.replace(/\s+/g, ' ').replace(/^[\s,;:.-]+|[\s,;:-]+$/g, '').trim();
    return { title, dueAt, tags, priority };
  }

  return { parseTask };
});
