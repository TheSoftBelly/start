const datePattern = String.raw`(?:(\d{4})\s*[-./년]\s*)?(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)`;
const units = String.raw`([\d,]+)\s*(?:장|개|pcs\b|ea\b)`;
const won = String.raw`([\d,]+)\s*원`;
const dayMs = 86_400_000;
const aliasesByName = {
  "에센셜 헤비 티": ["반팔"], "집업 코치 재킷": ["바람막이"],
  "로고 인타르시아 니트": ["로고니트"], "에센셜 코튼 니트": ["면니트"],
  "노르딕 자카드 니트": ["눈꽃니트"], "오버핏 싱글 코트": ["싱글코트"],
  "헤비 플란넬 셔츠": ["체크남방"], "로고 스웻셔츠": ["로고맨투맨"],
  "웰론 숏 패딩": ["숏패딩"], "케이블 니트 베스트": ["조끼"],
  "울 블렌드 비니": ["울비니"], "울 블렌드 블루종": ["블루종"],
  "MA-1 점퍼": ["항공점퍼"], "플리스 집업 재킷": ["후리스"],
  "스웨이드 트러커 재킷": ["세무자켓"], "워크 초어 재킷": ["워크자켓"],
  "와이드 치노 팬츠": ["면바지"], "숄칼라 니트 풀오버": ["숄칼라"],
  "에센셜 스웻셔츠": ["맨투맨"], "와이드 카고 팬츠": ["건빵바지"],
  "나일론 투턱 카고 팬츠": ["건빵바지"], "발마칸 코트": ["맥코트"],
  "데님 트러커 재킷": ["청자켓"], "니트 폴로": ["카라니트"],
  "니트 후드 집업": ["니트후드"], "하프집업 니트": ["반집업"],
  "카펜터 데님 팬츠": ["카펜터"], "램스울 크루넥 니트": ["램스울 라운드"],
  "풀집업 니트 카디건": ["집업가디건"], "울 바시티 재킷": ["야구점퍼"],
  "오버핏 케이블 니트": ["꽈배기니트"], "로고 볼캡": ["야구모자"],
  "헤비웨이트 후디": ["후드티"], "울 블렌드 슬랙스": ["기지바지"],
  "그래픽 롱슬리브 티": ["그래픽긴팔"], "하이넥 보아 플리스": ["뽀글이"],
  "경량 다운 베스트": ["조끼"], "케이블 머플러": ["목도리"],
  "와이드 스웻 팬츠": ["추리닝"], "와플 니트 롱슬리브": ["와플"],
  "모헤어 터치 니트": ["모헤어"], "와이드 데님 팬츠": ["청바지"],
  "코듀로이 와이드 팬츠": ["골덴바지", "코듀로이팬츠"],
};

function singleValue(values) {
  const unique = new Set(values);
  return unique.size === 1 ? unique.values().next().value : undefined;
}

function numberAfter(text, labels, pattern) {
  const expressions = new RegExp(`(?:${labels})\\s*[:=]?\\s*${pattern}`, "giu");
  const values = Array.from(text.matchAll(expressions), (match) =>
    Number(match[1].replaceAll(",", "")));
  return singleValue(values.filter(Number.isSafeInteger));
}

function dateAfter(text, labels, reference) {
  const expressions = new RegExp(`(?:${labels})[ \\t]*[:,=]?[ \\t]*${datePattern}`, "giu");
  const values = [];
  for (const [, explicitYear, month, day] of text.matchAll(expressions)) {
    const year = new Date(reference).getUTCFullYear();
    const dates = (explicitYear ? [Number(explicitYear)] : [year - 1, year, year + 1])
      .map((y) => `${y}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`)
      .filter((iso) => Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso))
      .sort((a, b) => Math.abs(Date.parse(a) - reference) - Math.abs(Date.parse(b) - reference));
    if (dates.length) values.push(dates[0]);
  }
  return singleValue(values);
}

function option(text, form, key, labelAliases = {}) {
  const field = form?.fields.find((entry) => entry.key === key);
  return singleValue((field?.options ?? []).filter((value) => {
    const labels = [field.labels?.[value], ...(labelAliases[value] ?? [])];
    return labels.some((label) => label && text.toLowerCase().includes(label.toLowerCase()));
  }));
}

const compact = (s) => s.normalize("NFKC").toLowerCase().replace(/[\s·-]/g, "");

function productIn(text, skus, from = "") {
  const upper = text.toUpperCase().replace(/\bSTR-([A-Z]{2}\d{3})\b/g, (_, key) =>
    singleValue(skus.filter(({ sku_id }) => sku_id.endsWith(key)))?.sku_id ?? `STR-${key}`);
  const codes = new Set(upper.match(/[A-Z0-9]+(?:[-_][A-Z0-9]+)*/g));
  const byCode = skus.filter(({ sku_id }) => codes.has(sku_id.toUpperCase()));
  if (byCode.length) return singleValue(byCode);
  const nameText = compact(text);
  const exactName = skus.filter(({ name }) => name && nameText.includes(compact(name)));
  if (exactName.length) return singleValue(exactName);
  const aliasMatches = skus.filter(({ name }) =>
    aliasesByName[name]?.some((alias) => nameText.startsWith(compact(alias))));
  if (aliasMatches.length <= 1) return aliasMatches[0];
  if (nameText.startsWith("조끼")) {
    if (/닝보|宁波|성화/.test(from)) return aliasMatches.find(({ category }) => category === "니트");
    if (/칭다오|青岛|운석/.test(from)) return aliasMatches.find(({ category }) => category === "아우터");
  }
  if (nameText.startsWith("건빵바지") && /칭다오|青岛|운석/.test(from)) {
    return aliasMatches.find(({ name }) => name === "나일론 투턱 카고 팬츠");
  }
  return undefined;
}

function packingRows(text) {
  const domestic = /번호,품명,색상,사이즈,박스/.test(text);
  const cartons = [];
  const numbered = new Map();
  let conflict = false;
  for (const line of text.split(/\r?\n/)) {
    const csv = line.match(/^\s*(\d+(?:-\d+)?),([^,]+),([^,]+),([^,]*),([^,]*)(?:,([^,]*))?/);
    const photo = line.match(/^\s*-\s*(?!합계)(.+?)[—–]\s*(\d+)\s*박스(?:\s*\(끝\s*박스\s*(\d+)장\))?/);
    const count = csv?.[domestic ? 5 : 4];
    if (count && /^\d+$/.test(count)) {
      const last = csv[domestic ? 6 : 5]?.match(/(\d+)\s*(?:pcs\s*in\s*last|장)/i)?.[1];
      const entry = [Number(count), last === undefined ? undefined : Number(last)];
      if (numbered.has(csv[1]) && String(numbered.get(csv[1])) !== String(entry)) conflict = true;
      numbered.set(csv[1], entry);
    } else if (photo) {
      cartons.push([Number(photo[2]), photo[3] === undefined ? undefined : Number(photo[3])]);
    }
  }
  if (conflict || (numbered.size && cartons.length)) return [];
  return numbered.size ? [...numbered.values()] : cartons;
}

function packingProduct(text, doc, skus) {
  const product = text.match(/(?:^|\n)(?:-\s*)?(?:品名|품명(?:\(사진 그대로\))?|Style No\.?|(?:협찬 )?상품(?:명)?)\s*:\s*([^\r\n]+)/i)?.[1]
    ?? text.match(/^1,([^,]+),[^,]+,[^,]+,\d+,/m)?.[1];
  if (product && compact(product) === "건빵바지" && /모아라/.test(doc.from)) {
    return skus.find(({ name }) => name === "와이드 카고 팬츠");
  }
  return productIn(product ?? text, skus, doc.from);
}

function packingQuantity(text, product) {
  const direct = numberAfter(text, "실적재\\s*수량|실제\\s*출고\\s*수량|패킹\\s*수량|입고\\s*수량|총\\s*수량|수량", units);
  const englishTotal = numberAfter(text, "total\\s*(?:qty|quantity|pieces|pcs)", String.raw`([\d,]+)\s*(?:pcs\b|ea\b)`);
  if (direct !== undefined || englishTotal !== undefined) {
    return singleValue([direct, englishTotal].filter((v) => v !== undefined));
  }
  const rows = packingRows(text);
  if (!rows.length) return undefined;
  const explicitPack = numberAfter(text, "박스당|PCS\\s*/\\s*CTN|pieces\\s*per\\s*carton", String.raw`(\d+)\s*(?:장|pcs|ea)?`);
  const perBox = explicitPack ?? (product.category === "아우터" ? 12 : 40);
  if (rows.some(([count, last]) => count < 1 || (last !== undefined && (last < 1 || last > perBox)))) return undefined;
  return rows.reduce((sum, [count, last]) => sum + (count - 1) * perBox + (last ?? perBox), 0);
}

function fulfillmentRecords(doc, text, skus, reference) {
  if (!/^상품번호,상품명,옵션명,입고예정수량/m.test(text)) return [];
  const date = dateAfter(text, "입고\\s*예정일", reference);
  if (!date) return [];
  const totals = new Map();
  const rows = new Set();
  for (const line of text.split(/\r?\n/)) {
    const fields = line.match(/^(\d+),([^,]+),([^,]+),([\d]+)$/);
    if (!fields) continue;
    const [, number, title, optionName, units] = fields;
    const product = productIn(title, skus);
    if (!product) return [];
    const identity = `${number}:${optionName}`;
    if (rows.has(identity)) return [];
    rows.add(identity);
    totals.set(product.sku_id, (totals.get(product.sku_id) ?? 0) + Number(units));
  }
  return Array.from(totals, ([sku_id, qty]) => ({ doc_id: doc.id, type: "inbound", sku_id, qty, date }));
}

function costPerUnit(text, rowPattern, countPattern) {
  const values = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(rowPattern);
    if (!match) continue;
    const amount = Number(match[1].replaceAll(",", "")) * (match[2] ? 10_000 : 1);
    const count = Number(line.match(countPattern)?.[1] ?? 1);
    if (count && Number.isSafeInteger(amount / count)) values.push(amount / count);
  }
  return singleValue(values);
}

function leadtimeRecords(doc, text, skus, baseBySku) {
  const results = new Map();
  for (const line of text.split(/\r?\n/)) {
    const body = line.replace(/^.*\(\d{1,2}:\d{2}\)\s*:\s*/, "").trim();
    const absolute = body.match(/(?:下单到出货要|(?:공장\s*납기|공장\s*리드타임|생산\s*(?:리드타임|기간)|공장\s*소요일|lead\s*time)\s*[:=]?\s*)(\d+)\s*(?:일|天|days?)/i);
    const extra = body.match(/(?:交期比平时多\s*(\d+)\s*天|평소보다\s*(\d+)\s*일\s*더|needs\s*(\d+)\s*more days than usual)/i);
    if ((!absolute && !extra) || /미확정|예전 기준|확인 중|tentative|可能/.test(body)) continue;
    const fixedProduct = productIn(body, skus, doc.from);
    if (!fixedProduct) continue;
    const { sku_id } = fixedProduct;
    const regular = baseBySku.get(sku_id)?.factory_leadtime_days;
    const duration = absolute ? Number(absolute[1]) : regular + Number(extra[1] ?? extra[2] ?? extra[3]);
    if (!Number.isSafeInteger(duration) || duration <= 0) continue;
    const values = results.get(sku_id) ?? [];
    values.push(duration);
    results.set(sku_id, values);
  }
  return Array.from(results, ([sku_id, values]) => ({
    doc_id: doc.id, type: "leadtime", sku_id, leadtime_days: singleValue(values),
  })).filter(({ leadtime_days }) => leadtime_days !== undefined);
}

function readDocument(doc, skus, forms, reference, baseBySku) {
  const text = `${doc.subject}\n${doc.body}`.normalize("NFKC");
  if (forms.has("inbound") && /입고\s*예정\s*확정/.test(doc.subject) && !/취소|미확정/.test(text)) {
    return fulfillmentRecords(doc, text, skus, reference);
  }
  const packing = /PACKING\s*LIST|패킹\s*리스트|들어올 날/.test(text);
  const product = packingProduct(text, doc, skus);
  const records = forms.has("leadtime") ? leadtimeRecords(doc, text, skus, baseBySku) : [];
  const add = (type, fields) => {
    const form = forms.get(type);
    if (form && form.fields.every(({ key }) => fields[key] !== undefined)) {
      records.push({ doc_id: doc.id, type, ...fields });
    }
  };

  if (product) {
    const { sku_id } = product;
    add("leadtime", {
      sku_id,
      leadtime_days: /취소|미확정|예전 기준/.test(text) ? undefined
        : numberAfter(text, "공장\\s*납기|생산\\s*(?:리드타임|기간)|공장\\s*소요일|lead\\s*time|交期", String.raw`(\d+)\s*(?:일|天|days?)`),
    });
    if (packing && !/취소|미확정|회신\s*없음/.test(text)) {
      add("inbound", {
        sku_id,
        qty: packingQuantity(text, product),
        date: dateAfter(text, "입고\\s*예정(?:일)?|입고일|들어올\\s*날", reference),
      });
    }
    if (/고객\s*상담|상담\s*티켓/.test(`${doc.from} ${doc.subject}`)) {
      const reason = text.match(/^사유코드:\s*(.+)$/m)?.[1] ?? text.match(/^\s*-\s*내용:\s*(.+)$/m)?.[1];
      if (reason) add("cs", { sku_id, issue: option(reason, forms.get("cs"), "issue") });
    }
    if (/협찬|착용|노출/.test(doc.subject) && !/취소|미확정/.test(text)) {
      const current = doc.body.split(/[-─]+\s*앞서 보낸 메일\s*[-─]+/)[0];
      add("exposure", {
        sku_id,
        date: dateAfter(current, "바뀐\\s*노출일|노출일|노출\\s*예정일|착용일|예정일|방송일|공개일|게시일", reference),
        kind: option(text.match(/^노출처\s*:\s*(.+)$/m)?.[1] ?? text, forms.get("exposure"), "kind"),
      });
    }
  }
  if (/판매 급증 알림/.test(doc.subject) && /검색어[^\n]*공항\s*패션|공항\s*착용/.test(doc.body)) {
    const match = doc.body.match(/(?:^|\n)([^\n]+?)\s*상품 페이지/);
    const alerted = match && productIn(match[1], skus);
    add("exposure", {
      sku_id: alerted?.sku_id,
      date: dateAfter(doc.body.replace(/유입이\s*/g, "기준일: "), "기준일", reference),
      kind: "airport",
    });
  }

  if (/정산/.test(doc.subject)) {
    add("settlement", {
      channel_id: option(`${doc.from}\n${text}`, forms.get("settlement"), "channel_id",
        { own: ["자사몰", "카페24"], kakao: ["카카오"], offline: ["직영 플래그십", "카드사 매입", "매장 카드"], wconcept: ["더블유컨셉"], smartstore: ["네이버페이"] }),
      month: singleValue(Array.from(text.matchAll(/(?:정산\s*(?:월|대상월)|달)\s*[:=]?\s*(\d{4})\s*[-./년]\s*(1[0-2]|0?[1-9])(?!\d)|(\d{4})\s*[-./년]\s*(1[0-2]|0?[1-9])\s*월?\s*정산/g),
        ([, y, m, y2, m2]) => `${y ?? y2}-${(m ?? m2).padStart(2, "0")}`)),
      amount: numberAfter(text, "정산\\s*(?:대상|예정)?\\s*금액|정산액|지급\\s*기준\\s*금액", won),
    });
  }

  if (!/견적|미확정|취소/.test(text)) {
    add("rate", {
      item: "inspection_crew_day",
      value: numberAfter(text, "검품\\s*(?:한\\s*조|1조)(?:의)?\\s*하루\\s*인건비", won)
        ?? costPerUnit(text, /검품 인건비,[^,]*,([\d,]+?)(만)?(?:원)?,[^,]+,[^,]+$/, /(\d+)조분/),
    });
    add("rate", {
      item: "reorder_meeting",
      value: numberAfter(text, "리오더\\s*회의\\s*(?:한\\s*번|1회)(?:의)?\\s*비용", won)
        ?? costPerUnit(text, /리오더 회의 [^,]*,([\d,]+?)(만)?(?:원)?,[^,]+,결재$/, /(\d+)회분/),
    });
  }
  return records;
}

function dailySales(sku) {
  return sku.sold_7d / Math.max(1, 7 - sku.stockout_days_7d);
}

function sellable(sku) {
  return Math.max(0, sku.on_hand - sku.reserved);
}

function chooseActions({ round, state, skus, defs, reference, records, fresh, memory }) {
  const approved = new Set((defs.actions ?? [])
    .filter(({ key }) => state.actions?.includes(key)).map(({ key }) => key));
  const actions = [];
  const previous = new Set(memory?.exposureOrders ?? []);
  const byProduct = new Map(skus.map((sku) => [sku.sku_id, sku]));
  const byDocument = new Map(fresh.map((doc) => [doc.id, doc]));
  const daysLeft = (state.season_days ?? 117) - round.day;

  if (approved.has("inspect_first")) {
    const candidates = skus.filter((sku) => sku.launched && !sku.recalled && !sku.overrides?.inspect_first
      && sku.in_inspection > 0 && sku.sold_7d > 0 && sellable(sku) < dailySales(sku) * 3
      && sku.price > sku.unit_cost);
    const potential = (sku) => Math.min(sku.in_inspection, dailySales(sku) * 5) * (sku.price - sku.unit_cost);
    for (const sku of candidates.sort((a, b) => potential(b) - potential(a) || a.sku_id.localeCompare(b.sku_id)).slice(0, 2)) {
      actions.push({
        type: "inspect_first", sku_id: sku.sku_id, value: true,
        reason: `판매 가능 ${sellable(sku)}장, 검품 대기 ${sku.in_inspection}장, 추정 일판매 ${Math.round(dailySales(sku))}장. 품절이 임박한 상품만 우선 검품.`,
      });
    }
  }

  const plannedOrders = new Set();
  if (approved.has("reorder_now")) {
    for (const record of records.filter(({ type }) => type === "exposure")) {
      const { doc_id, date, sku_id } = record;
      const doc = byDocument.get(doc_id);
      const key = `${sku_id}:${date}`;
      const sku = byProduct.get(sku_id);
      if (!sku?.scheduled || !sku.launched || sku.recalled || previous.has(key) || plannedOrders.has(sku_id)) continue;
      if (!/섭외\s*확정|일정\s*확정|확정\s*공문/.test(doc?.body ?? "")) continue;
      if (!/등급\s*[:：]\s*[SA]\b|로고\s*노출|무대\s*내내/.test(doc?.body ?? "")) continue;
      const demand = dailySales(sku);
      const notice = Math.ceil((Date.parse(date) - reference) / dayMs);
      const leadUpdate = records.find((row) => row.sku_id === sku_id && row.type === "leadtime");
      const transitDays = (leadUpdate?.leadtime_days ?? sku.factory_leadtime_days) + 7;
      if (!(demand > 0 && transitDays <= notice && notice <= daysLeft - 7)) continue;
      const arrival = reference + notice * dayMs;
      const arriving = (sku.on_order ?? []).filter(({ ship_date }) => Date.parse(ship_date) <= arrival)
        .reduce((sum, { qty }) => sum + qty, 0);
      const additionalDemand = Math.ceil(demand * 7);
      const residual = Math.max(0, sellable(sku) + sku.in_inspection + arriving - demand * notice);
      const short = Math.ceil(additionalDemand - residual);
      if (short < sku.moq || sku.moq <= 0 || sku.price <= sku.unit_cost * 2) continue;
      if ((sku.on_order ?? []).some(({ qty, ship_date }) => qty > 0 && Date.parse(ship_date) > arrival)) continue;
      const quantity = Math.min(3_000, short);
      if (quantity < sku.moq) continue;
      actions.push({
        type: "reorder_now", sku_id, value: quantity,
        reason: `${doc_id} 확정 노출 ${date}, ${notice}일 남음. 공장·운송·검품 ${transitDays}일, 노출일 추정 잔량 ${Math.round(residual)}장, 추가 수요 ${additionalDemand}장.`,
      });
      previous.add(key);
      plannedOrders.add(sku_id);
    }
  }

  if (approved.has("reorder_scale")) {
    const latestLead = new Map(records.filter(({ type }) => type === "leadtime")
      .map(({ sku_id, leadtime_days }) => [sku_id, leadtime_days]));
    for (const [id, lead] of latestLead) {
      const sku = byProduct.get(id);
      if (!sku?.launched || sku.recalled || plannedOrders.has(id) || sku.overrides?.reorder_scale != null) continue;
      if (lead + 7 <= daysLeft) continue;
      actions.push({
        type: "reorder_scale", sku_id: id, value: 0,
        reason: `새 공장 납기 ${lead}일과 입고·검품 여유 7일이 남은 시즌 ${daysLeft}일을 넘어 정기 추가 발주를 보류.`,
      });
    }
  }

  return { actions, memory: { exposureOrders: [...previous] } };
}

export function planOperations({ round, state, skus, base = [], inbox, fresh, defs, memory }) {
  const forms = new Map(inbox.forms.map((form) => [form.type, form]));
  const start = state.year?.start ?? inbox.year?.start ?? "";
  const reference = Date.parse(start) + (round?.day ?? 0) * dayMs;
  const baseBySku = new Map(base.map((sku) => [sku.sku_id, sku]));
  const records = fresh.flatMap((doc) => readDocument(doc, skus, forms, reference, baseBySku));
  const filed = new Set(records.map(({ doc_id }) => doc_id));
  const handoffs = [];
  for (const doc of fresh) {
    if (filed.has(doc.id) || !forms.has("inbound") || handoffs.length >= 20) continue;
    if (!/PACKING\s*LIST|패킹\s*리스트|입고\s*예정\s*확정/i.test(doc.subject)) continue;
    if (/취소|미확정|회신\s*없음/.test(doc.subject + doc.body)) continue;
    const date = dateAfter(doc.body, "입고\\s*예정(?:일)?|들어올\\s*날", reference);
    if (!date) continue;
    const product = packingProduct(doc.body, doc, skus);
    const partial = { type: "inbound", date };
    if (product) partial.sku_id = product.sku_id;
    handoffs.push({
      doc_id: doc.id, owner: "logistics", records: [partial],
      note: "입고 예정일 확인. 상품 또는 수량을 원본 오더와 대조해 주세요.",
    });
  }
  return { records, levers: {}, handoffs, ...chooseActions({ round, state, skus, defs, reference, records, fresh, memory }) };
}
