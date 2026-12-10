import { readFile, readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseDocument } from "yaml";

const datePattern = /^(\d{4}-\d{2}-\d{2})\.(?:yaml|yml)$/;
const verdicts = new Set(["在库", "新点", "丢弃"]);

function text(value, name, file) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${file} · ${name} 必须是非空文字`);
  return value.trim();
}

function host(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export const normalize = (value) => value.normalize("NFKC").trim().toLowerCase();

function toUTC(date) {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function fromUTC(milliseconds) {
  return new Date(milliseconds).toISOString().slice(0, 10);
}

export function shiftDate(date, days) {
  return fromUTC(toUTC(date) + days * 86400000);
}

export function beijingToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

// 读 daily/*.yaml，按日期倒序返回。校验 date 与文件名一致、同日唯一、picked 3–5、verdict 取值域。
// 在库 slug 是否存在由 build.mjs 结合 points 校验（需要词条集合）。
export async function readLedger(dailyDir) {
  let entries;
  try {
    entries = await readdir(dailyDir, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") throw new Error("daily/ 目录不存在，请先提交至少一天真实台账");
    throw error;
  }

  const files = entries
    .filter((entry) => entry.isFile() && datePattern.test(entry.name))
    .map((entry) => join(dailyDir, entry.name))
    .sort();
  if (!files.length) throw new Error("daily/ 没有任何台账文件，请先提交至少一天真实台账");

  const byDate = new Map();
  const days = [];
  for (const file of files) {
    const name = basename(file);
    const fileNameDate = datePattern.exec(name)[1];
    const source = await readFile(file, "utf8");
    const document = parseDocument(source.replace(/^\uFEFF/, ""));
    if (document.errors.length) throw new Error(`${name} · YAML 解析失败：${document.errors[0].message}`);
    const data = document.toJS({ maxAliasCount: 0 });
    const date = text(data?.date, "date", name);
    if (date !== fileNameDate) throw new Error(`${name} · date 字段「${date}」与文件名日期「${fileNameDate}」不一致`);
    if (byDate.has(date)) throw new Error(`${name} · 日期 ${date} 与 ${byDate.get(date)} 重复，同一天只能有一份台账`);
    byDate.set(date, name);

    const picked = data?.picked;
    if (!Array.isArray(picked) || picked.length < 3 || picked.length > 5) {
      throw new Error(`${name} · picked 必须有 3–5 条，实际 ${Array.isArray(picked) ? picked.length : 0} 条`);
    }

    const items = picked.map((row, index) => {
      const label = `${name} · picked[${index}]`;
      const term = text(row?.term, "term", label);
      const verdict = text(row?.verdict, "verdict", label);
      if (!verdicts.has(verdict)) throw new Error(`${label} · verdict 只能是 在库 / 新点 / 丢弃`);
      const reason = text(row?.reason, "reason", label);
      const sourceUrl = text(row?.source, "source", label);
      const slug = verdict === "在库" ? text(row?.slug, "slug", label) : null;
      return { term, verdict, slug, reason, source: sourceUrl, sourceHost: host(sourceUrl) };
    });

    days.push({ date, file: name, items });
  }

  return days.sort((a, b) => b.date.localeCompare(a.date));
}

// 判定某条台账在当前词条库里的显示状态；首页与 /daily/ 共用，保证同源同标签。
export function display(item, pointsByTerm) {
  if (item.verdict === "丢弃") return { show: false, label: "丢弃", slug: null, collecting: false };
  if (item.verdict === "在库") return { show: true, label: "在库", slug: item.slug, collecting: false };
  // 新点：若其词名能在词条库里按 term 命中，视为「7 天内已入库」，同在库处理。
  const matched = pointsByTerm.get(normalize(item.term));
  if (matched) return { show: true, label: "在库", slug: matched, collecting: false };
  return { show: true, label: "新点", slug: null, collecting: true };
}

// 首页热词模块：只读最近 7 天（日期 >= 今天-6 且不晚于今天）台账，去重，最多 8 个，静止。
// 超 7 天未入库新点与丢弃词一律不进模块。
export function hotwords(days, today, pointsByTerm) {
  const cutoff = shiftDate(today, -6);
  const words = [];
  const seen = new Set();
  for (const day of days) {
    if (day.date < cutoff || day.date > today) continue;
    for (const item of day.items) {
      const state = display(item, pointsByTerm);
      if (!state.show) continue;
      const key = normalize(item.term);
      if (seen.has(key)) continue;
      seen.add(key);
      if (words.length >= 8) break;
      words.push({
        term: item.term,
        label: state.label,
        slug: state.slug,
        collecting: state.collecting,
        date: day.date,
      });
    }
    if (words.length >= 8) break;
  }
  return words;
}
