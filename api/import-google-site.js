// Import questions from a publicly published Google Sites page.
// The page must contain an HTML table with question, option_a..option_d and answer_index columns.
const ALLOWED_HOSTS = new Set(["sites.google.com", "sites.googleusercontent.com"]);

function clean(value) {
  return String(value || "")
    .replace(/<br\s*\/?\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}
function key(s) {
  return clean(s).toLowerCase().replace(/[\s\-]+/g, "_").replace(/[^a-z0-9_]/g, "");
}
function answerIndex(value) {
  const v = clean(value).toUpperCase();
  if (/^[A-D]$/.test(v)) return v.charCodeAt(0) - 65;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= 3 ? n : -1;
}
function parseTables(html) {
  const out = [];
  const tables = html.match(/<table\b[\s\S]*?<\/table>/gi) || [];
  for (const table of tables) {
    const rows = table.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
    if (rows.length < 2) continue;
    const cells = rows.map(row => (row.match(/<t[hd]\b[\s\S]*?<\/t[hd]>/gi) || [])
      .map(cell => clean(cell.replace(/^<t[hd][^>]*>/i, "").replace(/<\/t[hd]>$/i, ""))));
    if (!cells.length) continue;
    const headers = cells[0].map(key);
    const aliases = {
      question: ["question", "questions", "q", "question_text"],
      option_a: ["option_a", "a", "option_1", "option1"],
      option_b: ["option_b", "b", "option_2", "option2"],
      option_c: ["option_c", "c", "option_3", "option3"],
      option_d: ["option_d", "d", "option_4", "option4"],
      answer_index: ["answer_index", "answer", "correct_answer", "correct_option", "ans"],
      subject: ["subject", "section"],
      topic: ["topic", "chapter"],
      explanation: ["explanation", "solution", "note"]
    };
    const index = {};
    for (const [field, names] of Object.entries(aliases)) index[field] = headers.findIndex(h => names.includes(h));
    if (["question","option_a","option_b","option_c","option_d","answer_index"].some(k => index[k] < 0)) continue;
    for (const row of cells.slice(1)) {
      const get = k => row[index[k]] || "";
      const ans = answerIndex(get("answer_index"));
      const options = ["option_a","option_b","option_c","option_d"].map(get);
      const q = get("question");
      if (!q || options.some(x => !x) || ans < 0) continue;
      out.push({
        q, options, ans,
        section: get("subject") || "General Awareness",
        topic: get("topic") || get("subject") || "General",
        note: get("explanation") || "No explanation provided in the source page."
      });
    }
  }
  return out;
}
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const input = new URL(String(body.url || ""));
    if (input.protocol !== "https:" || !ALLOWED_HOSTS.has(input.hostname) || /\/edit\/?$/i.test(input.pathname)) {
      return res.status(400).json({ error: "Google Sites ka published/view link use karo. /edit link ya private page import nahi ho sakta." });
    }
    let current = input;
    let response;
    for (let i = 0; i < 5; i++) {
      if (!ALLOWED_HOSTS.has(current.hostname)) throw new Error("Google Sites redirected to an unsupported address.");
      response = await fetch(current.toString(), { redirect: "manual", headers: { "User-Agent": "JERVIS-Public-Page-Importer/1.0" } });
      if (![301,302,303,307,308].includes(response.status)) break;
      const location = response.headers.get("location");
      if (!location) break;
      current = new URL(location, current);
    }
    if (!response || !response.ok) throw new Error("Page fetch nahi ho paya. Check karo ki site published aur public-view access par hai.");
    const html = await response.text();
    if (html.length > 3_000_000) throw new Error("Page bahut badi hai. Sirf questions wali published page use karo.");
    const questions = parseTables(html);
    if (!questions.length) throw new Error("Published page mein supported question table nahi mila. Table headers: question, option_a, option_b, option_c, option_d, answer_index (0–3 ya A–D) rakho.");
    if (questions.length > 300) throw new Error("Ek import mein maximum 300 questions allowed hain.");
    return res.status(200).json({ questions, count: questions.length });
  } catch (error) {
    return res.status(400).json({ error: error.message || "Google Sites import failed." });
  }
};
