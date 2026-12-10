// tools/audit/audit-v3/bench-export.ts
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

// src/lib/export/zip.ts
var CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(u8) {
  let c = 4294967295;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ c >>> 8;
  return (c ^ 4294967295) >>> 0;
}
var utf8 = (s) => new TextEncoder().encode(s);
var FLAG_UTF8 = 2048;
function u16(v) {
  const b = new Uint8Array(2);
  b[0] = v & 255;
  b[1] = v >>> 8 & 255;
  return b;
}
function u32(v) {
  const b = new Uint8Array(4);
  b[0] = v & 255;
  b[1] = v >>> 8 & 255;
  b[2] = v >>> 16 & 255;
  b[3] = v >>> 24 & 255;
  return b;
}
function zipStore(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = utf8(f.name);
    const crc = crc32(f.data);
    chunks.push(
      u32(67324752),
      u16(20),
      u16(FLAG_UTF8),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(f.data.length),
      u32(f.data.length),
      u16(name.length),
      u16(0),
      name,
      f.data
    );
    central.push(
      u32(33639248),
      u16(20),
      u16(20),
      u16(FLAG_UTF8),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(f.data.length),
      u32(f.data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name
    );
    offset += 30 + name.length + f.data.length;
  }
  const cdLen = central.reduce((s, b) => s + b.length, 0);
  const eocd = [u32(101010256), u16(0), u16(0), u16(files.length), u16(files.length), u32(cdLen), u32(offset), u16(0)];
  const all = chunks.concat(central, eocd);
  const total = all.reduce((s, b) => s + b.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const b of all) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}

// src/lib/export/docx.ts
var XML_ESC = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
var W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
var run = (text, rpr = "") => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ""}<w:t xml:space="preserve">${XML_ESC(text)}</w:t></w:r>`;
var CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
var RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
var DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;
function stylesXml() {
  const font = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="\u5B8B\u4F53"/>';
  const p = (id, name, size, bold, extra = "") => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:pPr><w:spacing w:line="360" w:lineRule="auto"/>${extra}</w:pPr><w:rPr>${font}${bold ? "<w:b/>" : ""}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W_NS}"><w:docDefaults><w:rPrDefault><w:rPr>${font}<w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>${p("Title", "Title", 52, true, '<w:jc w:val="center"/>')}${p("Heading1", "heading 1", 32, true, "<w:keepNext/>")}${p("Body", "Body Text", 24, false, '<w:ind w:firstLine="480"/>')}</w:styles>`;
}
function documentXml(meta, chapters2) {
  const paras2 = [];
  paras2.push(
    `<w:p><w:pPr><w:pStyle w:val="Title"/><w:jc w:val="center"/></w:pPr>${run(meta.title || "\u672A\u547D\u540D\u4F5C\u54C1", '<w:b/><w:sz w:val="52"/><w:rFonts w:eastAsia="\u5B8B\u4F53"/>')}</w:p>`
  );
  if (meta.author?.trim()) {
    paras2.push(`<w:p><w:pPr><w:jc w:val="center"/></w:pPr>${run("\u4F5C\u8005\uFF1A" + meta.author, '<w:sz w:val="22"/>')}</w:p>`);
  }
  for (const c of chapters2) {
    const head = `\u7B2C ${c.num} \u7AE0${c.title ? "\u3000" + c.title : ""}`;
    paras2.push(
      `<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:pageBreakBefore/></w:pPr>${run(head, '<w:b/><w:sz w:val="32"/><w:rFonts w:eastAsia="\u5B8B\u4F53"/>')}</w:p>`
    );
    const list = String(c.text || "").replace(/\r\n/g, "\n").split(/\n+/).filter((x) => x.trim().length > 0);
    for (const s of list) paras2.push(`<w:p><w:pPr><w:pStyle w:val="Body"/></w:pPr>${run(s.trim())}</w:p>`);
  }
  if (!chapters2.length) {
    paras2.push(`<w:p><w:pPr><w:pStyle w:val="Body"/></w:pPr>${run("\uFF08\u8FD8\u6CA1\u6709\u6B63\u6587\uFF09")}</w:p>`);
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}"><w:body>${paras2.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1800" w:bottom="1440" w:left="1800" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}
function buildDocx(meta, chapters2) {
  const enc3 = new TextEncoder();
  return zipStore([
    { name: "[Content_Types].xml", data: enc3.encode(CT) },
    { name: "_rels/.rels", data: enc3.encode(RELS) },
    { name: "word/document.xml", data: enc3.encode(documentXml(meta, chapters2)) },
    { name: "word/styles.xml", data: enc3.encode(stylesXml()) },
    { name: "word/_rels/document.xml.rels", data: enc3.encode(DOC_RELS) }
  ]);
}

// src/lib/export/epub.ts
var enc = new TextEncoder();
var esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
var xhtml = (title, body) => '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="zh-CN" lang="zh-CN">\n<head><meta charset="utf-8"/><title>' + esc(title) + '</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n' + body + "\n</body>\n</html>";
var paras = (text) => String(text || "").replace(/\r\n/g, "\n").split("\n").map((line) => line.trim()).filter(Boolean).map((line) => "<p>" + esc(line) + "</p>").join("\n");
function buildEpub(meta, chapters2) {
  return zipStore(pack(meta, chapters2));
}
function verifyEpub(bytes) {
  if (!bytes || bytes.length < 38) return "\u6587\u4EF6\u8FC7\u77ED\uFF0C\u8FDE ZIP \u5934\u90FD\u4E0D\u5B8C\u6574";
  const u162 = (o) => (bytes[o] | bytes[o + 1] << 8) >>> 0;
  const u322 = (o) => (bytes[o] | bytes[o + 1] << 8 | bytes[o + 2] << 16 | bytes[o + 3] << 24) >>> 0;
  if (u322(0) !== 67324752) return "\u9996\u6761\u4E0D\u662F ZIP \u672C\u5730\u6587\u4EF6\u5934";
  if (u162(8) !== 0) return "mimetype \u88AB\u538B\u7F29\u4E86\uFF08EPUB \u89C4\u8303\u8981\u6C42 store\uFF09";
  const nameLen = u162(26);
  const extraLen = u162(28);
  const nameEnd = 30 + nameLen;
  if (nameEnd > bytes.length) return "ZIP \u5934\u91CC\u7684\u6587\u4EF6\u540D\u8D8A\u754C";
  const name = new TextDecoder().decode(bytes.slice(30, nameEnd));
  if (name !== "mimetype") return "\u9996\u6761\u6761\u76EE\u4E0D\u662F mimetype\uFF08\u5B9E\u9645\u662F " + name + "\uFF09";
  const dataStart = nameEnd + extraLen;
  const dataEnd = dataStart + u322(18);
  if (dataEnd > bytes.length) return "mimetype \u6570\u636E\u8D8A\u754C";
  const payload = new TextDecoder().decode(bytes.slice(dataStart, dataEnd));
  if (payload !== "application/epub+zip") return "mimetype \u5185\u5BB9\u4E0D\u5BF9\uFF1A" + payload;
  return null;
}
function pack(meta, chapters2) {
  const title = meta.title || "\u672A\u547D\u540D\u4F5C\u54C1";
  const author = meta.author || "\u4F5A\u540D";
  const d = /* @__PURE__ */ new Date();
  const stamp2 = d.toISOString().replace(/\.\d{3}Z$/, "Z");
  const uid = "urn:uuid:novel-forge-" + d.getTime();
  const chFiles = [];
  const items = [];
  const refs = [];
  const nav = [];
  chapters2.forEach((c, i) => {
    const no = "ch" + String(i + 1).padStart(3, "0");
    const head = "\u7B2C " + (Number(c.num) || i + 1) + " \u7AE0" + (c.title ? "\u3000" + c.title : "");
    const body = "<h1>" + esc(head) + "</h1>\n" + paras(c.text);
    chFiles.push({ name: "OEBPS/" + no + ".xhtml", data: enc.encode(xhtml(head, body)) });
    items.push('<item id="' + no + '" href="' + no + '.xhtml" media-type="application/xhtml+xml"/>');
    refs.push('<itemref idref="' + no + '"/>');
    nav.push('<li><a href="' + no + '.xhtml">' + esc(head) + "</a></li>");
  });
  const cover = xhtml(
    title,
    '<h1 class="book-title">' + esc(title) + '</h1>\n<p class="book-author">' + esc(author) + "</p>"
  );
  const navDoc = xhtml("\u76EE\u5F55", '<nav epub:type="toc" id="toc"><h1>\u76EE\u5F55</h1><ol>' + nav.join("\n") + "</ol></nav>").replace(
    '<html xmlns="http://www.w3.org/1999/xhtml"',
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"'
  );
  const css = 'body{font-family:"Noto Serif CJK SC","Source Han Serif SC",serif;line-height:1.8;margin:1.2em;color:#1a1a1a;}h1{font-size:1.25em;margin:1.2em 0 .8em;}p{margin:0 0 .9em;text-indent:2em;}.book-title{font-size:2em;text-align:center;margin-top:2em;}.book-author{text-align:center;text-indent:0;color:#555;}';
  const opf = '<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="zh-CN">\n<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n<dc:identifier id="bookid">' + uid + "</dc:identifier>\n<dc:title>" + esc(title) + "</dc:title>\n<dc:language>zh-CN</dc:language>\n<dc:creator>" + esc(author) + '</dc:creator>\n<meta property="dcterms:modified">' + stamp2 + '</meta>\n</metadata>\n<manifest>\n<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n<item id="css" href="style.css" media-type="text/css"/>\n<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>\n' + items.join("\n") + '\n</manifest>\n<spine>\n<itemref idref="cover"/>\n' + refs.join("\n") + "\n</spine>\n</package>";
  const container = '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>\n</container>';
  return [
    { name: "mimetype", data: enc.encode("application/epub+zip") },
    { name: "META-INF/container.xml", data: enc.encode(container) },
    { name: "OEBPS/content.opf", data: enc.encode(opf) },
    { name: "OEBPS/nav.xhtml", data: enc.encode(navDoc) },
    { name: "OEBPS/style.css", data: enc.encode(css) },
    { name: "OEBPS/cover.xhtml", data: enc.encode(cover) },
    ...chFiles
  ];
}

// src/lib/export/build.ts
var enc2 = new TextEncoder();
var safe = (s) => s.replace(/[\\/:*?"<>|\r\n\t]/g, "_").replace(/\s+/g, " ").trim().slice(0, 60) || "\u672A\u547D\u540D\u4F5C\u54C1";
var stamp = () => {
  const d = /* @__PURE__ */ new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};
function pickChapters(chapters2) {
  return [...chapters2].filter((c) => c.content && c.content.trim().length > 0).sort((a, b) => a.index - b.index).map((c) => ({ num: c.index, title: c.title || "", text: c.content }));
}
function buildTxt(title, chapters2) {
  const lines = [title, ""];
  for (const c of chapters2) {
    lines.push(`\u7B2C ${c.num} \u7AE0${c.title ? "\u3000" + c.title : ""}`, "");
    lines.push(
      c.text.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join("\n\n")
    );
    lines.push("");
  }
  return "\uFEFF" + lines.join("\n");
}
function buildMd(title, chapters2) {
  const out = [`# ${title}`, ""];
  for (const c of chapters2) {
    out.push(`## \u7B2C ${c.num} \u7AE0${c.title ? "\u3000" + c.title : ""}`, "");
    out.push(
      c.text.replace(/\r\n/g, "\n").split(/\n+/).map((l) => l.trim()).filter(Boolean).join("\n\n"),
      ""
    );
  }
  return out.join("\n");
}
var escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
function buildHtml(title, chapters2) {
  const words = chapters2.reduce((n, c) => n + c.text.replace(/\s/g, "").length, 0);
  const toc = chapters2.map((c) => `      <li><a href="#ch-${c.num}">\u7B2C ${c.num} \u7AE0${c.title ? "\u3000" + escapeHtml(c.title) : ""}</a></li>`).join("\n");
  const body = chapters2.map((c) => {
    const paras2 = c.text.replace(/\r\n/g, "\n").split(/\n+/).map((l) => l.trim()).filter(Boolean).map((l) => `        <p>${escapeHtml(l)}</p>`).join("\n");
    return [
      `    <section id="ch-${c.num}">`,
      `      <h2>\u7B2C ${c.num} \u7AE0${c.title ? "\u3000" + escapeHtml(c.title) : ""}</h2>`,
      paras2,
      '      <p class="back"><a href="#toc">\u2191 \u76EE\u5F55</a></p>',
      "    </section>"
    ].join("\n");
  }).join("\n\n");
  const css = [
    ":root{color-scheme:light dark}",
    "*{box-sizing:border-box}",
    'body{margin:0;background:#faf8f4;color:#1f1d1a;font-family:"Songti SC","Noto Serif SC",Georgia,"Times New Roman",serif;line-height:1.95;-webkit-text-size-adjust:100%}',
    "main{max-width:38rem;margin:0 auto;padding:3rem 1.25rem 6rem}",
    "header{border-bottom:1px solid #e3ddd2;padding-bottom:1.5rem;margin-bottom:2rem}",
    "h1{font-size:clamp(1.5rem,5vw,1.9rem);margin:0 0 .5rem;letter-spacing:.02em}",
    ".meta{font-size:.8rem;color:#6b655c}",
    "nav ol{list-style:none;padding:0;margin:0}",
    "nav li{margin:.35rem 0}",
    "nav a{color:#0f6b62;text-decoration:none;font-size:.95rem}",
    "nav a:hover{text-decoration:underline}",
    "section{margin-top:3.5rem}",
    "h2{font-size:1.15rem;margin:0 0 1.25rem;padding-bottom:.5rem;border-bottom:1px solid #e3ddd2}",
    "p{margin:0 0 1rem;text-indent:2em;font-size:1.02rem}",
    "p.back{text-indent:0;text-align:right;font-size:.75rem;margin-top:2rem}",
    "p.back a{color:#6b655c;text-decoration:none}",
    "@media (prefers-color-scheme:dark){body{background:#14120e;color:#e8e2d5}header,h2{border-color:#312d26}.meta,p.back a{color:#a09889}nav a{color:#4cb8a8}}",
    "@media print{body{background:#fff;color:#000}nav{display:none}p.back{display:none}section{break-before:page}}"
  ].join("");
  return [
    "<!doctype html>",
    '<html lang="zh-CN">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    `<style>${css}</style>`,
    "</head>",
    "<body>",
    "<main>",
    "<header>",
    `<h1>${escapeHtml(title)}</h1>`,
    `<div class="meta">${chapters2.length} \u7AE0 \xB7 ${words.toLocaleString("zh-CN")} \u5B57</div>`,
    "</header>",
    '<nav id="toc">',
    "<ol>",
    toc,
    "</ol>",
    "</nav>",
    body,
    "</main>",
    "</body>",
    "</html>"
  ].join("\n");
}
function buildExport(project2, chapters2, format) {
  const picked = pickChapters(chapters2);
  if (!picked.length) throw new Error("\u8FD8\u6CA1\u6709\u6B63\u6587\u53EF\u5BFC\u51FA\uFF1A\u5148\u53BB \u2466 \u6B63\u6587\u5199\u4E00\u7AE0");
  const title = project2.title || "\u672A\u547D\u540D\u4F5C\u54C1";
  const meta = { title, author: "" };
  const base = `${safe(title)}-${stamp()}`;
  switch (format) {
    case "txt":
      return { name: base + ".txt", bytes: enc2.encode(buildTxt(title, picked)), mime: "text/plain;charset=utf-8" };
    case "md":
      return { name: base + ".md", bytes: enc2.encode(buildMd(title, picked)), mime: "text/markdown;charset=utf-8" };
    case "docx":
      return {
        name: base + ".docx",
        bytes: buildDocx(meta, picked),
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      };
    case "html":
      return { name: base + ".html", bytes: enc2.encode(buildHtml(title, picked)), mime: "text/html;charset=utf-8" };
    case "epub": {
      const bytes = buildEpub(meta, picked);
      const bad = verifyEpub(bytes);
      if (bad) throw new Error("EPUB \u81EA\u68C0\u6CA1\u8FC7\uFF1A" + bad);
      return { name: base + ".epub", bytes, mime: "application/epub+zip" };
    }
  }
}

// tools/audit/audit-v3/bench-export.ts
var raw = JSON.parse(readFileSync("tools/audit/audit-v3/fixtures/book-2000.json", "utf8"));
var project = raw.data.projects[0];
var chapters = raw.data.chapters;
var outDir = "tools/audit/audit-v3/exports";
mkdirSync(outDir, { recursive: true });
var rows = [];
for (const fmt of ["txt", "docx", "epub"]) {
  const t0 = Date.now();
  const file = buildExport(project, chapters, fmt);
  const ms = Date.now() - t0;
  const path = `${outDir}/book-2000.${fmt}`;
  writeFileSync(path, file.bytes);
  rows.push({ fmt, name: file.name, mime: file.mime, ms, bytes: file.bytes.length, path });
}
var docx = readFileSync(`${outDir}/book-2000.docx`);
var epub = readFileSync(`${outDir}/book-2000.epub`);
var txt = readFileSync(`${outDir}/book-2000.txt`, "utf8");
var hasPK = docx[0] === 80 && docx[1] === 75;
var docxText = docx.toString("latin1");
var hasContentTypes = docxText.includes("[Content_Types].xml");
var hasDocXml = docxText.includes("word/document.xml");
var epubText = epub.toString("latin1");
var epubHasMime = epubText.includes("application/epub+zip");
var epubHasOpf = epubText.includes(".opf");
var epubEntries = (epubText.match(/PK\x03\x04/g) || []).length;
var txtHeads = txt.split("\n").filter((l) => l.startsWith("\u7B2C ")).length;
var txHead = txt.slice(0, 200).replace(/\n/g, " | ");
console.log("@@JSON@@");
console.log(JSON.stringify({ rows, checks: { docxZipSig: hasPK, hasContentTypes, hasDocXml, epubHasMime, epubHasOpf, epubEntries, txtChapterHeads: txtHeads, txHead } }, null, 2));
