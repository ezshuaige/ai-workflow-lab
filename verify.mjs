import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SITE_DIR = __dirname;
const DEFAULT_POSTS_DIR = path.join(__dirname, "content", "posts");
const DEFAULT_DIST_DIR = path.join(__dirname, "dist");
const DEFAULT_CONFIG_PATH = path.join(__dirname, "site.config.json");

const REQUIRED_FRONTMATTER_SCALARS = [
  "title",
  "description",
  "date",
  "category",
  "tldr",
];

const MAX_POST_TITLE_LEN = 75;
const MIN_POST_DESCRIPTION_LEN = 50;
const MAX_POST_DESCRIPTION_LEN = 170;

function displayPath(absPath) {
  const rel = path.relative(process.cwd(), absPath);
  if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
    return rel;
  }
  return absPath;
}

function stripQuotes(str) {
  const s = str.trim();
  if (
    s.length >= 2 &&
    ((s.startsWith('"') && s.endsWith('"')) ||
      (s.startsWith("'") && s.endsWith("'")))
  ) {
    return s.slice(1, -1);
  }
  return s;
}

function hasUnclosedQuote(str) {
  const s = str.trim();
  if (s.startsWith('"')) {
    return s.length < 2 || !s.endsWith('"');
  }
  if (s.startsWith("'")) {
    return s.length < 2 || !s.endsWith("'");
  }
  return false;
}

function isYamlBlockScalar(str) {
  return /^[|>][-+]?\d*$/.test(str.trim());
}

function decodeBasicXml(str) {
  return str
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'");
}

function listFilesRecursive(dir, filterFn) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && (!filterFn || filterFn(fullPath))) {
        results.push(fullPath);
      }
    }
  }
  results.sort();
  return results;
}

/**
 * Pure Node.js binary parser for EXIF / XMP / IPTC metadata in PNG and JPEG files.
 */
function inspectImageMetadata(absFilePath) {
  const buf = fs.readFileSync(absFilePath);
  const ext = path.extname(absFilePath).toLowerCase();
  const findings = [];

  if (ext === ".png") {
    const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIG)) {
      return ["无效 PNG 文件头"];
    }
    let offset = 8;
    while (offset + 12 <= buf.length) {
      const length = buf.readUInt32BE(offset);
      const type = buf.toString("ascii", offset + 4, offset + 8);
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd + 4 > buf.length) break;

      if (type === "eXIf") {
        findings.push("PNG eXIf chunk");
      } else if (type === "tEXt" || type === "zTXt" || type === "iTXt") {
        const nullIdx = buf.indexOf(0, dataStart);
        const keyword =
          nullIdx >= dataStart && nullIdx < dataEnd
            ? buf.toString("latin1", dataStart, nullIdx)
            : "";
        const kwLower = keyword.toLowerCase();
        if (
          kwLower.includes("exif") ||
          keyword === "XML:com.adobe.xmp" ||
          kwLower.includes("iptc")
        ) {
          findings.push(`PNG ${type} chunk (${keyword})`);
        }
      }

      offset = dataEnd + 4;
      if (type === "IEND") break;
    }
    return findings;
  }

  if (ext === ".jpg" || ext === ".jpeg") {
    if (buf.length < 2 || buf[0] !== 0xff || buf[1] !== 0xd8) {
      return ["无效 JPEG 文件头"];
    }
    const EXIF_HEADER = Buffer.from([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]); // Exif\0\0
    const XMP_HEADER = Buffer.from("http://ns.adobe.com/xap/1.0/\0", "ascii");
    const PHOTOSHOP_HEADER = Buffer.from("Photoshop 3.0\0", "ascii");

    let offset = 2;
    while (offset + 1 < buf.length) {
      if (buf[offset] !== 0xff) break;
      while (offset < buf.length && buf[offset] === 0xff) {
        offset++;
      }
      if (offset >= buf.length) break;
      const marker = buf[offset++];

      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (
        marker === 0xd8 ||
        marker === 0x01 ||
        (marker >= 0xd0 && marker <= 0xd7)
      ) {
        continue;
      }

      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buf.length) break;

      const payloadStart = offset + 2;
      const payloadEnd = offset + segLen;

      if (marker === 0xe1) {
        if (
          payloadStart + EXIF_HEADER.length <= payloadEnd &&
          buf
            .subarray(payloadStart, payloadStart + EXIF_HEADER.length)
            .equals(EXIF_HEADER)
        ) {
          findings.push("JPEG APP1 Exif");
        } else if (
          payloadStart + XMP_HEADER.length <= payloadEnd &&
          buf
            .subarray(payloadStart, payloadStart + XMP_HEADER.length)
            .equals(XMP_HEADER)
        ) {
          findings.push("JPEG APP1 XMP");
        }
      } else if (marker === 0xed) {
        if (
          payloadStart + PHOTOSHOP_HEADER.length <= payloadEnd &&
          buf
            .subarray(payloadStart, payloadStart + PHOTOSHOP_HEADER.length)
            .equals(PHOTOSHOP_HEADER)
        ) {
          findings.push("JPEG APP13 Photoshop/IPTC");
        }
      }

      offset = payloadEnd;
    }
    return findings;
  }

  return findings;
}

function splitRawTableCells(row) {
  return row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
}

function verifyPostSource(absFilePath, siteDir, errors, checkedImageRealPaths) {
  const raw = fs.readFileSync(absFilePath, "utf8");
  const lines = raw.split(/\r?\n/);
  const fileLabel = displayPath(absFilePath);

  const pushError = (line, rule, reason, suggestion) => {
    errors.push({ file: fileLabel, line, rule, reason, suggestion });
  };

  // 1. Frontmatter validation
  let fmEndIdx = -1;
  if (lines.length === 0 || lines[0].trim() !== "---") {
    pushError(
      1,
      "frontmatter-missing",
      '文件未以 "---" 开头，缺少有效的 Frontmatter 区块',
      '请在文件第 1 行添加 "---"，填写单行必填字段（title/description/date/category/tldr/faq），并以 "---" 结束'
    );
  } else {
    for (let i = 1; i < lines.length; i++) {
      if (lines[i].trim() === "---") {
        fmEndIdx = i;
        break;
      }
    }
    if (fmEndIdx === -1) {
      pushError(
        1,
        "frontmatter-unclosed",
        'Frontmatter 缺少结束分隔行 "---"',
        '请在 Frontmatter 字段末尾补充独立一行的 "---"'
      );
    }
  }

  if (fmEndIdx > 0) {
    const meta = {};
    const fieldLines = {};
    const erroredScalarFields = new Set();
    let inFaq = false;
    let currentFaq = null;

    for (let i = 1; i < fmEndIdx; i++) {
      const line = lines[i];
      const lineNo = i + 1;
      if (!line.trim()) continue;

      if (inFaq) {
        const qMatch = line.match(/^\s*-\s+q:\s*(.*)$/);
        if (qMatch) {
          const rawVal = qMatch[1].trim();
          currentFaq = { q: "", a: "", qLine: lineNo, aLine: null, qErrored: false, aErrored: false };
          meta.faq.push(currentFaq);
          if (isYamlBlockScalar(rawVal)) {
            currentFaq.qErrored = true;
            pushError(
              lineNo,
              "frontmatter-multiline",
              `faq 问题 "q" 使用了 YAML 多行折行标记 "${rawVal}"，build.mjs 解析器不支持多行折行`,
              '请将 q 写为单行双引号字符串，例如 - q: "Your question?"'
            );
          } else if (!rawVal) {
            currentFaq.qErrored = true;
            pushError(
              lineNo,
              "frontmatter-faq-empty",
              'faq 条目的 "q" 值为空（疑似漏填或折行到下一行）',
              '请在同一行填写非空单行问题，例如 - q: "Your question?"'
            );
          } else if (hasUnclosedQuote(rawVal)) {
            currentFaq.qErrored = true;
            pushError(
              lineNo,
              "frontmatter-multiline",
              'faq 条目的 "q" 引号未在同行闭合（疑似跨行折行）',
              '请将整句问题合并为单行并闭合引号'
            );
          } else {
            const stripped = stripQuotes(rawVal);
            if (!stripped) {
              currentFaq.qErrored = true;
              pushError(
                lineNo,
                "frontmatter-faq-empty",
                'faq 条目的 "q" 去除引号后为空字符串',
                '请填写具体问题文本，例如 - q: "Your question?"'
              );
            } else {
              currentFaq.q = stripped;
            }
          }
          continue;
        }

        const aMatch = line.match(/^\s+a:\s*(.*)$/);
        if (aMatch) {
          const rawVal = aMatch[1].trim();
          if (!currentFaq) {
            pushError(
              lineNo,
              "frontmatter-faq-order",
              'faq 的 "a:" 出现在 "- q:" 之前，无法归属任何问题',
              '请先写 "- q: \\"...\\""，再在下一行缩进写 "a: \\"...\\""'
            );
            continue;
          }
          currentFaq.aLine = lineNo;
          if (isYamlBlockScalar(rawVal)) {
            currentFaq.aErrored = true;
            pushError(
              lineNo,
              "frontmatter-multiline",
              `faq 回答 "a" 使用了 YAML 多行折行标记 "${rawVal}"，build.mjs 解析器不支持多行折行`,
              '请将 a 合并为单行双引号字符串，例如 a: "Single-line answer."'
            );
          } else if (!rawVal) {
            currentFaq.aErrored = true;
            pushError(
              lineNo,
              "frontmatter-faq-empty",
              'faq 条目的 "a" 值为空（疑似漏填或折行到下一行）',
              '请在同一行填写非空单行回答，例如 a: "Single-line answer."'
            );
          } else if (hasUnclosedQuote(rawVal)) {
            currentFaq.aErrored = true;
            pushError(
              lineNo,
              "frontmatter-multiline",
              'faq 条目的 "a" 引号未在同行闭合（疑似跨行折行）',
              '请将整段回答合并为单行并闭合引号'
            );
          } else {
            const stripped = stripQuotes(rawVal);
            if (!stripped) {
              currentFaq.aErrored = true;
              pushError(
                lineNo,
                "frontmatter-faq-empty",
                'faq 条目的 "a" 去除引号后为空字符串',
                '请填写具体回答文本，例如 a: "Single-line answer."'
              );
            } else {
              currentFaq.a = stripped;
            }
          }
          continue;
        }
      }

      const keyMatch = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
      if (keyMatch) {
        const key = keyMatch[1];
        const rawVal = keyMatch[2].trim();
        fieldLines[key] = lineNo;

        if (key === "faq") {
          inFaq = true;
          currentFaq = null;
          meta.faq = [];
          if (rawVal !== "") {
            pushError(
              lineNo,
              "frontmatter-faq-format",
              `faq 行尾出现了非空值 "${rawVal}"，build.mjs 仅支持 "faq:" 独占一行后接 "- q:" / "a:" 列表`,
              '请将 "faq:" 单独留空，并在下一行起按 "- q: \\"...\\"" 与 "  a: \\"...\\"" 格式书写'
            );
          }
        } else {
          inFaq = false;
          currentFaq = null;
          if (isYamlBlockScalar(rawVal)) {
            erroredScalarFields.add(key);
            pushError(
              lineNo,
              "frontmatter-multiline",
              `Frontmatter 字段 "${key}" 使用了 YAML 多行折行标记 "${rawVal}"，build.mjs 解析器不支持多行折行`,
              `请将 "${key}" 合并为单行双引号字符串，例如 ${key}: "..."`
            );
          } else if (!rawVal) {
            erroredScalarFields.add(key);
            pushError(
              lineNo,
              "frontmatter-empty",
              `Frontmatter 字段 "${key}" 值为空（可能漏填或折行到了下一行）`,
              `请在同一行填写非空单行值，例如 ${key}: "..."`
            );
          } else if (hasUnclosedQuote(rawVal)) {
            erroredScalarFields.add(key);
            pushError(
              lineNo,
              "frontmatter-multiline",
              `Frontmatter 字段 "${key}" 引号未在同行闭合（疑似跨行折行）`,
              `请将 "${key}" 的完整内容合并到同一行并闭合引号`
            );
          } else {
            const stripped = stripQuotes(rawVal);
            if (!stripped) {
              erroredScalarFields.add(key);
              pushError(
                lineNo,
                "frontmatter-empty",
                `Frontmatter 字段 "${key}" 去除引号后为空字符串`,
                `请填写有效的单行内容，例如 ${key}: "..."`
              );
            } else {
              meta[key] = stripped;
            }
          }
        }
        continue;
      }

      pushError(
        lineNo,
        "frontmatter-multiline",
        "Frontmatter 中出现多行续行或无法识别的语法，build.mjs 解析器会直接丢弃该行",
        "请将该行内容合并回上一字段的同一行，确保每个 Frontmatter 键值与 faq 问答均为单行"
      );
    }

    for (const reqKey of REQUIRED_FRONTMATTER_SCALARS) {
      if (!meta[reqKey] && !erroredScalarFields.has(reqKey)) {
        pushError(
          fieldLines[reqKey] || 1,
          "frontmatter-required",
          `Frontmatter 缺少必填字段 "${reqKey}"`,
          `请在 Frontmatter 区块中补充单行字段 ${reqKey}: "..."`
        );
      }
    }

    if (meta.title && meta.title.length > MAX_POST_TITLE_LEN) {
      pushError(
        fieldLines.title || 1,
        "frontmatter-title-length",
        `Frontmatter 字段 "title" 长度为 ${meta.title.length} 字符，超过上限 ${MAX_POST_TITLE_LEN} 字符（易触发搜索引擎标题截断或 Bing SEO 报错）`,
        `请将 title 精简至 55～65 字符以内（硬拦截上限 ${MAX_POST_TITLE_LEN} 字符）`
      );
    }
    if (
      meta.description &&
      (meta.description.length < MIN_POST_DESCRIPTION_LEN ||
        meta.description.length > MAX_POST_DESCRIPTION_LEN)
    ) {
      pushError(
        fieldLines.description || 1,
        "frontmatter-description-length",
        `Frontmatter 字段 "description" 长度为 ${meta.description.length} 字符，超出 ${MIN_POST_DESCRIPTION_LEN}～${MAX_POST_DESCRIPTION_LEN} 字符范围（易触发 Bing Meta Description 报错）`,
        `请将 description 控制在 140～160 字符（硬拦截范围 ${MIN_POST_DESCRIPTION_LEN}～${MAX_POST_DESCRIPTION_LEN} 字符）`
      );
    }

    if (meta.date && !/^\d{4}-\d{2}-\d{2}$/.test(meta.date)) {
      pushError(
        fieldLines.date || 1,
        "frontmatter-date",
        `Frontmatter 字段 "date" 值 "${meta.date}" 不符合 YYYY-MM-DD 格式`,
        '请将 date 改为标准 ISO 日期，例如 date: "2026-12-28"'
      );
    }
    if (meta.updated && !/^\d{4}-\d{2}-\d{2}$/.test(meta.updated)) {
      pushError(
        fieldLines.updated || 1,
        "frontmatter-date",
        `Frontmatter 字段 "updated" 值 "${meta.updated}" 不符合 YYYY-MM-DD 格式`,
        '请将 updated 改为标准 ISO 日期，例如 updated: "2026-12-28"'
      );
    }

    if (!Array.isArray(meta.faq) || meta.faq.length === 0) {
      pushError(
        fieldLines.faq || fmEndIdx + 1,
        "frontmatter-required",
        'Frontmatter 缺少必填字段 "faq" 或未包含任何问答条目',
        '请在 Frontmatter 中添加至少 1 组单行 faq（"faq:" 后换行写 "  - q: \\"...\\"" 与 "    a: \\"...\\""）'
      );
    } else {
      for (const item of meta.faq) {
        if (!item.q && !item.qErrored) {
          pushError(
            item.qLine,
            "frontmatter-faq-empty",
            'faq 条目缺少非空的 "q" 问题文本',
            '请补全该条目的单行 - q: "..."'
          );
        }
        if (!item.a && !item.aErrored) {
          pushError(
            item.aLine || item.qLine,
            "frontmatter-faq-empty",
            'faq 条目缺少非空的 "a" 回答文本',
            '请在该 "- q:" 下一行补全单行缩进字段 a: "..."'
          );
        }
      }
    }
  }

  // 2. Body validation
  const bodyStartIdx = fmEndIdx >= 0 ? fmEndIdx + 1 : 0;
  let inCodeBlock = false;
  let codeBlockStartLine = -1;
  let checkedTableUntilIdx = -1;

  for (let i = bodyStartIdx; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const lineNo = i + 1;

    if (trimmed.startsWith("```")) {
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeBlockStartLine = lineNo;
      } else {
        inCodeBlock = false;
        codeBlockStartLine = -1;
      }
      continue;
    }
    if (inCodeBlock) continue;
    if (!trimmed) continue;

    // 2a. Forbidden heading levels (# and ####+) and empty headings
    const headingMatch = trimmed.match(/^(#{1,6})(?:\s+(.*)|\s*)$/);
    if (headingMatch) {
      const hashes = headingMatch[1];
      const level = hashes.length;
      const titleText = (headingMatch[2] || "").trim();
      if (level === 1) {
        pushError(
          lineNo,
          "heading-level",
          '正文禁止使用一级标题 "#"（文章唯一 <h1> 由 Frontmatter title 自动生成）',
          '请将该标题降级为二级标题 "## "'
        );
      } else if (level >= 4) {
        pushError(
          lineNo,
          "heading-level",
          `正文禁止使用四级及以下标题 "${hashes}"（规范仅允许 ## 与 ###，避免解析与排版层级异常）`,
          '请改用 "### " 三级标题，或用加粗段落/扁平列表组织小节'
        );
      } else if (!titleText) {
        pushError(
          lineNo,
          "heading-empty",
          `标题行 "${hashes}" 缺少标题文本`,
          "请补充标题文字或删除该空标题行"
        );
      }
    }

    // 2b. Forbidden standalone --- horizontal rule
    if (/^---\s*$/.test(trimmed)) {
      pushError(
        lineNo,
        "horizontal-rule",
        '正文禁止使用单独的 "---" 分隔线（build.mjs 会将其错误渲染为普通段落 <p>---</p>）',
        '请删除该 "---" 行，改用 "## " 二级标题划分章节'
      );
    }

    // 2c. Forbidden nested / indented list items
    if (/^(?:\t| {2,})(?:[-*]|\d+\.)\s+/.test(line)) {
      pushError(
        lineNo,
        "nested-list",
        "正文检测到缩进嵌套列表（build.mjs 仅支持扁平列表，缩进子项会被拍平破坏层级）",
        "请取消行首缩进保持扁平列表，或改用 ### 小节与段落组织"
      );
    }

    // 2d. Markdown table cell pipe check
    if (
      i > checkedTableUntilIdx &&
      line.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const expectedCols = splitRawTableCells(lines[i + 1]).length;
      const tableRowIndices = [i];
      let r = i + 2;
      while (
        r < lines.length &&
        lines[r].trim() &&
        !lines[r].trim().startsWith("```") &&
        lines[r].includes("|")
      ) {
        tableRowIndices.push(r);
        r++;
      }
      checkedTableUntilIdx = r - 1;

      for (const rowIdx of tableRowIndices) {
        const rowLine = lines[rowIdx];
        const rowLineNo = rowIdx + 1;
        const inner = rowLine.trim().replace(/^\|/, "").replace(/\|$/, "");
        const hasEscapedPipe = /\\\|/.test(inner);
        const unescapedCells = inner.split(/(?<!\\)\|/);

        if (hasEscapedPipe) {
          pushError(
            rowLineNo,
            "table-pipe",
            'Markdown 表格单元格中出现转义竖线 "\\|"（build.mjs 按原始 "|" 分列，不支持转义竖线，会导致错列）',
            '请删除单元格内的 "\\|"，改用 "pipes"、"/" 或文字描述'
          );
        }

        if (unescapedCells.length !== expectedCols) {
          pushError(
            rowLineNo,
            "table-pipe",
            `Markdown 表格该行解析出 ${unescapedCells.length} 列，与分隔行定义的 ${expectedCols} 列不一致（单元格内疑似含未转义的原始竖线 "|"）`,
            '请移除单元格内多余的原始 "|"（改写为 "pipes"、"/" 或文字描述），并确保与表头列数一致'
          );
        } else {
          const hasOddBackticks = unescapedCells.some(
            (cell) => (cell.match(/`/g) || []).length % 2 !== 0
          );
          if (hasOddBackticks) {
            pushError(
              rowLineNo,
              "table-pipe",
              'Markdown 表格单元格内出现未成对的反引号（疑似行内代码中的原始 "|" 被按列拆分）',
              '请不要在表格单元格内写原始 "|"（包括反引号代码内），改用文字描述如 "pipes"'
            );
          }
        }
      }
    }

    // 2e. Image standalone, existence, and EXIF checks
    const lineWithoutInlineCode = trimmed.replace(/`[^`]*`/g, "");
    const standaloneValidImg = trimmed.match(
      /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+|\/[^\s)]+)\)$/
    );
    if (standaloneValidImg) {
      const imgSrc = standaloneValidImg[2].trim();
      if (imgSrc.startsWith("/")) {
        const cleanSrcPath = decodeURIComponent(imgSrc.split(/[?#]/)[0]);
        const absImgPath = path.join(siteDir, cleanSrcPath.slice(1));
        if (!fs.existsSync(absImgPath) || !fs.statSync(absImgPath).isFile()) {
          pushError(
            lineNo,
            "image-missing",
            `文章插图 "${imgSrc}" 在本地不存在（期望文件: ${displayPath(absImgPath)}）`,
            `请检查图片路径拼写，或将处理好的图片放到 ${displayPath(absImgPath)}`
          );
        } else {
          const realImgPath = fs.realpathSync(absImgPath);
          checkedImageRealPaths.add(realImgPath);
          if (/\.(png|jpe?g)$/i.test(absImgPath)) {
            const metaFindings = inspectImageMetadata(absImgPath);
            if (metaFindings.length > 0) {
              pushError(
                lineNo,
                "image-exif",
                `文章插图 "${imgSrc}" 检测到残留元数据（${metaFindings.join(", ")}）`,
                `请清除 ${displayPath(absImgPath)} 的 EXIF/XMP 元数据（如用 exiftool -all= 或脚本重编码导出）后再提交`
              );
            }
          }
        }
      }
    } else if (/!\[[^\]]*\]\([^)]+\)/.test(lineWithoutInlineCode)) {
      const standaloneAnyImg = trimmed.match(/^!\[([^\]]*)\]\(([^)\s]+)\)$/);
      if (standaloneAnyImg) {
        pushError(
          lineNo,
          "image-path",
          `文章插图路径 "${standaloneAnyImg[2]}" 必须以 "/" 或 "http(s)://" 开头，否则 build.mjs 不会渲染为 <figure>`,
          '请将图片路径改为以 "/" 开头的根相对路径，例如 ![图注](/assets/images/<slug>/<name>.png)'
        );
      } else {
        pushError(
          lineNo,
          "image-not-standalone",
          '文章插图未独立成行（build.mjs 仅将独立一行的 ![图注](/assets/...) 渲染为 <figure>，嵌在段落或列表中会错渲染为普通链接）',
          "请将 ![...](...) 拆出并单独占一行，上下各留空行"
        );
      }
    }
  }

  if (inCodeBlock) {
    pushError(
      codeBlockStartLine,
      "codeblock-unclosed",
      '围栏代码块 "```" 未闭合',
      '请在该代码块末尾补全闭合的 "```"'
    );
  }
}

export function verifySources({
  postsDir = DEFAULT_POSTS_DIR,
  siteDir = DEFAULT_SITE_DIR,
  assetsImagesDir = path.join(siteDir, "assets", "images"),
} = {}) {
  const errors = [];
  const checkedImageRealPaths = new Set();

  if (!fs.existsSync(postsDir)) {
    errors.push({
      file: displayPath(postsDir),
      line: null,
      rule: "posts-dir-missing",
      reason: "文章源码目录不存在",
      suggestion: "请确认 site/content/posts/ 目录路径是否正确",
    });
    return { ok: false, errors, stats: { postsChecked: 0, imagesChecked: 0 } };
  }

  const postFiles = fs
    .readdirSync(postsDir)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => path.join(postsDir, f));

  for (const postFile of postFiles) {
    verifyPostSource(postFile, siteDir, errors, checkedImageRealPaths);
  }

  // Also scan all PNG/JPG images under assets/images to ensure zero EXIF leaks
  const allRasterImages = listFilesRecursive(assetsImagesDir, (fp) =>
    /\.(png|jpe?g)$/i.test(fp)
  );
  for (const imgPath of allRasterImages) {
    const realImgPath = fs.realpathSync(imgPath);
    if (checkedImageRealPaths.has(realImgPath)) continue;
    checkedImageRealPaths.add(realImgPath);
    const metaFindings = inspectImageMetadata(imgPath);
    if (metaFindings.length > 0) {
      errors.push({
        file: displayPath(imgPath),
        line: null,
        rule: "image-exif",
        reason: `本地图片检测到残留元数据（${metaFindings.join(", ")}）`,
        suggestion: `请清除 ${displayPath(imgPath)} 的 EXIF/XMP 元数据后再提交`,
      });
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      postsChecked: postFiles.length,
      imagesChecked: checkedImageRealPaths.size,
    },
  };
}

function maskTagBodies(html, tagName) {
  const re = new RegExp(
    `(<${tagName}\\b[^>]*>)([\\s\\S]*?)(<\\/${tagName}>)`,
    "gi"
  );
  return html.replace(re, (_, open, body, close) => {
    const preservedNewlines = body.replace(/[^\n]/g, " ");
    return `${open}${preservedNewlines}${close}`;
  });
}

function lineNumberAt(str, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (str.charCodeAt(i) === 10) line++;
  }
  return line;
}

function resolveDistTarget(distDir, cleanPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(cleanPath);
  } catch {
    return null;
  }
  const normalized = path.posix.normalize(decoded);
  if (!normalized.startsWith("/")) return null;

  const rel = normalized.slice(1);
  const absBase = path.resolve(distDir);
  const candidate = path.resolve(absBase, rel);
  if (candidate !== absBase && !candidate.startsWith(absBase + path.sep)) {
    return null;
  }

  if (normalized === "/" || normalized.endsWith("/")) {
    const indexTarget = path.join(candidate, "index.html");
    return fs.existsSync(indexTarget) && fs.statSync(indexTarget).isFile()
      ? indexTarget
      : null;
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }
  const dirIndex = path.join(candidate, "index.html");
  if (fs.existsSync(dirIndex) && fs.statSync(dirIndex).isFile()) {
    return dirIndex;
  }
  return null;
}

function isNonEmptyString(val) {
  return typeof val === "string" && val.trim().length > 0;
}

function validateArticleJsonLd(parsedBlocks, htmlFileLabel, errors) {
  const pushError = (line, rule, reason, suggestion) => {
    errors.push({ file: htmlFileLabel, line, rule, reason, suggestion });
  };

  const findByType = (typeName) =>
    parsedBlocks.find((b) => b.data && b.data["@type"] === typeName);

  // Article
  const articleBlock = findByType("Article");
  if (!articleBlock) {
    pushError(
      1,
      "jsonld-missing-type",
      '文章 HTML 缺少 "@type": "Article" JSON-LD 结构化数据',
      "请检查 site/build.mjs 的文章页 schemaList 生成逻辑"
    );
  } else {
    const d = articleBlock.data;
    const missingFields = [];
    if (!isNonEmptyString(d.headline)) missingFields.push("headline");
    if (!isNonEmptyString(d.description)) missingFields.push("description");
    if (!isNonEmptyString(d.datePublished)) missingFields.push("datePublished");
    if (!isNonEmptyString(d.dateModified)) missingFields.push("dateModified");
    if (!isNonEmptyString(d.mainEntityOfPage))
      missingFields.push("mainEntityOfPage");
    if (!isNonEmptyString(d.author?.name)) missingFields.push("author.name");
    if (!isNonEmptyString(d.publisher?.name))
      missingFields.push("publisher.name");
    const hasValidImage =
      isNonEmptyString(d.image) ||
      (Array.isArray(d.image) &&
        d.image.length > 0 &&
        d.image.every(isNonEmptyString));
    if (!hasValidImage) missingFields.push("image");

    if (missingFields.length > 0) {
      pushError(
        articleBlock.line,
        "jsonld-article-fields",
        `Article JSON-LD 关键字段为空或缺失: ${missingFields.join(", ")}`,
        "请检查对应文章 Frontmatter 与 site/site.config.json 配置后重新构建"
      );
    }
  }

  // BreadcrumbList
  const breadcrumbBlock = findByType("BreadcrumbList");
  if (!breadcrumbBlock) {
    pushError(
      1,
      "jsonld-missing-type",
      '文章 HTML 缺少 "@type": "BreadcrumbList" JSON-LD 结构化数据',
      "请检查 site/build.mjs 的文章页 breadcrumbSchema 生成逻辑"
    );
  } else {
    const items = breadcrumbBlock.data.itemListElement;
    const validItems =
      Array.isArray(items) &&
      items.length >= 2 &&
      items.every(
        (it) =>
          typeof it.position === "number" &&
          isNonEmptyString(it.name) &&
          isNonEmptyString(it.item)
      );
    if (!validItems) {
      pushError(
        breadcrumbBlock.line,
        "jsonld-breadcrumb-fields",
        "BreadcrumbList JSON-LD 的 itemListElement 为空或包含缺失 position/name/item 的条目",
        "请检查 site/build.mjs 的 breadcrumbSchema 生成逻辑与文章标题"
      );
    }
  }

  // FAQPage
  const faqBlock = findByType("FAQPage");
  if (!faqBlock) {
    pushError(
      1,
      "jsonld-missing-type",
      '文章 HTML 缺少 "@type": "FAQPage" JSON-LD 结构化数据',
      "请确认该文章 Frontmatter 包含非空 faq 列表并重新运行构建"
    );
  } else {
    const entities = faqBlock.data.mainEntity;
    const validFaq =
      Array.isArray(entities) &&
      entities.length >= 1 &&
      entities.every(
        (q) =>
          q["@type"] === "Question" &&
          isNonEmptyString(q.name) &&
          isNonEmptyString(q.acceptedAnswer?.text)
      );
    if (!validFaq) {
      pushError(
        faqBlock.line,
        "jsonld-faq-fields",
        "FAQPage JSON-LD 的 mainEntity 为空或存在空的 Question.name / acceptedAnswer.text",
        "请检查对应文章 Frontmatter 的 faq 问答字段并重新运行构建"
      );
    }
  }
}

export function verifyDist({
  postsDir = DEFAULT_POSTS_DIR,
  distDir = DEFAULT_DIST_DIR,
  siteUrl,
  configPath = DEFAULT_CONFIG_PATH,
} = {}) {
  const errors = [];
  const resolvedSiteUrl = (
    siteUrl ||
    JSON.parse(fs.readFileSync(configPath, "utf8")).siteUrl
  ).replace(/\/+$/, "");

  if (!fs.existsSync(distDir)) {
    errors.push({
      file: displayPath(distDir),
      line: null,
      rule: "dist-missing",
      reason: "构建产物目录 dist/ 不存在",
      suggestion: "请先运行 node site/build.mjs 生成站点产物",
    });
    return {
      ok: false,
      errors,
      stats: {
        postsVerified: 0,
        htmlFilesScanned: 0,
        jsonLdParsed: 0,
        linksChecked: 0,
      },
    };
  }

  const sitemapPath = path.join(distDir, "sitemap.xml");
  const llmsPath = path.join(distDir, "llms.txt");

  let sitemapXml = "";
  const sitemapLocs = new Set();
  if (!fs.existsSync(sitemapPath)) {
    errors.push({
      file: displayPath(sitemapPath),
      line: null,
      rule: "sitemap-missing",
      reason: "dist/sitemap.xml 未生成",
      suggestion: "请检查 site/build.mjs 的 sitemap.xml 生成步骤并重新构建",
    });
  } else {
    sitemapXml = fs.readFileSync(sitemapPath, "utf8");
    const locRe = /<loc>([^<]+)<\/loc>/g;
    let m;
    while ((m = locRe.exec(sitemapXml)) !== null) {
      sitemapLocs.add(decodeBasicXml(m[1].trim()));
    }
  }

  let llmsTxt = "";
  if (!fs.existsSync(llmsPath)) {
    errors.push({
      file: displayPath(llmsPath),
      line: null,
      rule: "llms-missing",
      reason: "dist/llms.txt 未生成",
      suggestion: "请检查 site/build.mjs 的 llms.txt 生成步骤并重新构建",
    });
  } else {
    llmsTxt = fs.readFileSync(llmsPath, "utf8");
  }

  // 1. Check every post markdown has HTML, sitemap.xml entry, and llms.txt entry
  const postSlugs = fs.existsSync(postsDir)
    ? fs
        .readdirSync(postsDir)
        .filter((f) => f.endsWith(".md"))
        .sort()
        .map((f) => f.replace(/\.md$/, ""))
    : [];

  const postHtmlRealPaths = new Set();
  for (const slug of postSlugs) {
    const htmlPath = path.join(distDir, "posts", slug, "index.html");
    const expectedUrl = `${resolvedSiteUrl}/posts/${slug}/`;

    if (!fs.existsSync(htmlPath) || fs.statSync(htmlPath).size === 0) {
      errors.push({
        file: displayPath(htmlPath),
        line: null,
        rule: "dist-post-missing",
        reason: `文章 "${slug}.md" 未在 dist/ 生成对应 HTML 文件`,
        suggestion: "请运行 node site/build.mjs 并检查文章加载逻辑",
      });
    } else {
      postHtmlRealPaths.add(fs.realpathSync(htmlPath));
    }

    if (sitemapXml && !sitemapLocs.has(expectedUrl)) {
      errors.push({
        file: displayPath(sitemapPath),
        line: null,
        rule: "sitemap-missing-post",
        reason: `文章 URL "${expectedUrl}" 未出现在 dist/sitemap.xml 的 <loc> 中`,
        suggestion: "请检查 site/build.mjs 的 sitemapUrls 写入逻辑并重新构建",
      });
    }

    if (llmsTxt && !llmsTxt.includes(`(${expectedUrl})`)) {
      errors.push({
        file: displayPath(llmsPath),
        line: null,
        rule: "llms-missing-post",
        reason: `文章 URL "${expectedUrl}" 未出现在 dist/llms.txt 中`,
        suggestion: "请检查 site/build.mjs 的 llms.txt 生成逻辑并重新构建",
      });
    }
  }

  // 2 & 3. Scan every generated HTML for JSON-LD validity and internal link/image 404s
  const htmlFiles = listFilesRecursive(distDir, (fp) => fp.endsWith(".html"));
  let jsonLdParsed = 0;
  let linksChecked = 0;

  for (const htmlFile of htmlFiles) {
    const html = fs.readFileSync(htmlFile, "utf8");
    const htmlLabel = displayPath(htmlFile);
    const isPostPage = postHtmlRealPaths.has(fs.realpathSync(htmlFile));

    // 2. Extract and JSON.parse() all JSON-LD blocks
    const jsonLdRe =
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    const parsedBlocks = [];
    let jm;
    while ((jm = jsonLdRe.exec(html)) !== null) {
      const lineNo = lineNumberAt(html, jm.index);
      const rawJson = jm[1].trim();
      try {
        const data = JSON.parse(rawJson);
        jsonLdParsed++;
        parsedBlocks.push({ line: lineNo, data });
      } catch (err) {
        errors.push({
          file: htmlLabel,
          line: lineNo,
          rule: "jsonld-parse-error",
          reason: `JSON-LD 语法非法，JSON.parse() 报错: ${err.message}`,
          suggestion:
            "请检查对应文章 Frontmatter 特殊字符转义与 site/build.mjs 的 serializeJsonLd() 输出",
        });
      }
    }

    if (isPostPage) {
      validateArticleJsonLd(parsedBlocks, htmlLabel, errors);
    }

    // 3. Internal link & image 404 verification (mask script/style bodies while preserving line numbers)
    let masked = maskTagBodies(html, "script");
    masked = maskTagBodies(masked, "style");

    const pageIds = new Set();
    const idRe = /\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/gi;
    let idm;
    while ((idm = idRe.exec(masked)) !== null) {
      pageIds.add(idm[1] ?? idm[2]);
    }

    const attrRe = /\b(href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
    let am;
    while ((am = attrRe.exec(masked)) !== null) {
      const attr = am[1].toLowerCase();
      const rawVal = (am[2] ?? am[3] ?? "").trim();
      if (
        !rawVal ||
        rawVal.startsWith("mailto:") ||
        rawVal.startsWith("tel:") ||
        rawVal.startsWith("javascript:") ||
        rawVal.startsWith("data:")
      ) {
        continue;
      }

      const lineNo = lineNumberAt(masked, am.index);

      // Same-page anchor
      if (rawVal.startsWith("#")) {
        const anchorId = decodeURIComponent(rawVal.slice(1));
        linksChecked++;
        if (anchorId && !pageIds.has(anchorId)) {
          errors.push({
            file: htmlLabel,
            line: lineNo,
            rule: "broken-anchor",
            reason: `页内锚点链接 "${rawVal}" 在当前 HTML 中找不到对应 id="${anchorId}"`,
            suggestion: "请核对目录或正文中引用的标题锚点是否与实际标题 id 一致",
          });
        }
        continue;
      }

      // External URL vs same-origin URL
      if (/^https?:\/\//i.test(rawVal)) {
        if (
          rawVal === resolvedSiteUrl ||
          rawVal.startsWith(`${resolvedSiteUrl}/`)
        ) {
          const relFromRoot = rawVal.slice(resolvedSiteUrl.length) || "/";
          const cleanPath = relFromRoot.split("#")[0].split("?")[0] || "/";
          linksChecked++;
          if (!resolveDistTarget(distDir, cleanPath)) {
            errors.push({
              file: htmlLabel,
              line: lineNo,
              rule: attr === "src" ? "broken-asset" : "broken-link",
              reason: `同源站内路径 "${rawVal}" 在 dist/ 中找不到对应文件（404）`,
              suggestion: `请检查该 URL 对应的页面或资源是否已正确生成到 ${displayPath(distDir)}`,
            });
          }
        }
        continue;
      }

      if (rawVal.startsWith("//")) continue;

      // Root-relative internal URL (/...)
      if (rawVal.startsWith("/")) {
        const cleanPath = rawVal.split("#")[0].split("?")[0];
        linksChecked++;
        if (!resolveDistTarget(distDir, cleanPath)) {
          const isImage =
            attr === "src" || /\.(png|jpe?g|webp|gif|svg|ico)$/i.test(cleanPath);
          errors.push({
            file: htmlLabel,
            line: lineNo,
            rule: isImage ? "broken-image" : "broken-link",
            reason: `${isImage ? "图片/资源" : "站内链接"} "${rawVal}" 在 dist/ 中不存在（404）`,
            suggestion: isImage
              ? `请确认资源文件存在于 site${cleanPath} 并重新运行 node site/build.mjs`
              : `请核对站内链接 "${rawVal}" 拼写及末尾斜杠，确保目标路由已在 dist/ 生成`,
          });
        }
        continue;
      }

      // Relative path
      const cleanRel = rawVal.split("#")[0].split("?")[0];
      if (cleanRel) {
        linksChecked++;
        const resolved = path.resolve(path.dirname(htmlFile), cleanRel);
        const exists =
          (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) ||
          (fs.existsSync(path.join(resolved, "index.html")) &&
            fs.statSync(path.join(resolved, "index.html")).isFile());
        if (!exists) {
          errors.push({
            file: htmlLabel,
            line: lineNo,
            rule: attr === "src" ? "broken-image" : "broken-link",
            reason: `相对路径 "${rawVal}" 在 dist/ 中找不到目标文件（404）`,
            suggestion: `建议改用根相对路径（以 "/" 开头）并确保文件存在`,
          });
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    stats: {
      postsVerified: postSlugs.length,
      htmlFilesScanned: htmlFiles.length,
      jsonLdParsed,
      linksChecked,
    },
  };
}

export function formatErrors(errors) {
  return errors
    .map((e, idx) => {
      const loc = e.line ? `${e.file}:${e.line}` : e.file;
      return `${idx + 1}. [FAIL] ${loc} (${e.rule})\n   原因: ${e.reason}\n   建议: ${e.suggestion}`;
    })
    .join("\n");
}

export function verifyAll(options = {}) {
  const sourceResult = verifySources(options);
  const distResult = verifyDist(options);
  const errors = [...sourceResult.errors, ...distResult.errors];
  return {
    ok: errors.length === 0,
    errors,
    sourceResult,
    distResult,
  };
}

const isMain =
  process.argv[1] &&
  fs.realpathSync(process.argv[1]) ===
    fs.realpathSync(fileURLToPath(import.meta.url));

if (isMain) {
  const result = verifyAll();
  if (!result.ok) {
    console.error(
      `\n[VERIFY FAILED] 共发现 ${result.errors.length} 处违规项：\n`
    );
    console.error(formatErrors(result.errors));
    process.exit(1);
  }
  const s = result.sourceResult.stats;
  const d = result.distResult.stats;
  console.log(
    `[VERIFY PASSED] Sources: ${s.postsChecked} posts, ${s.imagesChecked} raster images (0 EXIF) | Dist: ${d.postsVerified} posts in HTML/sitemap.xml/llms.txt, ${d.htmlFilesScanned} HTML files, ${d.jsonLdParsed} JSON-LD blocks parsed, ${d.linksChecked} internal links/assets checked (0 broken).`
  );
}
