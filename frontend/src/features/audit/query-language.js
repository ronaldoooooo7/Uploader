// Boolean filter grammar and comparisons from the approved sample console.
export const queryLanguage = {
  matchCondition(rawVal, type, op, val1, val2) {
    if (op === "exists" || op === "not_exists") {
      const present =
        rawVal === null || rawVal === undefined
          ? false
          : Array.isArray(rawVal)
            ? rawVal.some((item) => String(item).trim() !== "")
            : String(rawVal).trim() !== "";
      return op === "exists" ? present : !present;
    }
    if (type === "number") {
      const num = Number(rawVal);
      const v1 = Number(val1);
      if (val1 === "" || Number.isNaN(v1)) return true;
      switch (op) {
        case "eq":
          return num === v1;
        case "neq":
          return num !== v1;
        case "gt":
          return num > v1;
        case "gte":
          return num >= v1;
        case "lt":
          return num < v1;
        case "lte":
          return num <= v1;
        case "between": {
          const v2 = Number(val2);
          if (val2 === "" || Number.isNaN(v2)) return num >= v1;
          return num >= Math.min(v1, v2) && num <= Math.max(v1, v2);
        }
        default:
          return true;
      }
    }

    const rawPattern = String(val1 ?? "").trim();
    const q = rawPattern.toLowerCase();
    if (!q) return true;

    if (op === "regex") {
      let re;
      try {
        re = new RegExp(rawPattern, "i");
      } catch (_) {
        // Invalid regex is leniently ignored — never an error
        return true;
      }
      if (type === "list") {
        const arr = Array.isArray(rawVal) ? rawVal.map((x) => String(x)) : [];
        return arr.some((item) => re.test(item));
      }
      return re.test(String(rawVal ?? ""));
    }

    if (type === "multiselect") {
      const arr = Array.isArray(rawVal) ? rawVal.map((x) => String(x).toLowerCase()) : [];
      const selected = rawPattern
        .split(",")
        .map((x) => x.trim().toLowerCase())
        .filter(Boolean);
      if (!selected.length) return true;
      if (op === "none_of" || op === "not_contains" || op === "not_equals") {
        return !selected.some((sel) => arr.includes(sel));
      }
      return selected.some((sel) => arr.includes(sel));
    }

    if (type === "list") {
      const arr = Array.isArray(rawVal) ? rawVal.map((x) => String(x).toLowerCase()) : [];
      switch (op) {
        case "contains":
          return arr.some((item) => item.includes(q));
        case "not_contains":
          return !arr.some((item) => item.includes(q));
        case "equals":
          return arr.some((item) => item === q);
        case "not_equals":
          return !arr.some((item) => item === q);
        case "starts_with":
          return arr.some((item) => item.startsWith(q));
        case "ends_with":
          return arr.some((item) => item.endsWith(q));
        default:
          return true;
      }
    }

    const s = String(rawVal ?? "").toLowerCase();
    switch (op) {
      case "contains":
        return s.includes(q);
      case "not_contains":
        return !s.includes(q);
      case "equals":
        return s === q;
      case "not_equals":
        return s !== q;
      case "starts_with":
        return s.startsWith(q);
      case "ends_with":
        return s.endsWith(q);
      default:
        return true;
    }
  },

  // Recursive-descent parser for manually edited boolean queries
  // Supports: ( ... ), AND, OR, NOT, =, !=, >=, <=, >, <, contains, not contains, starts_with, ends_with, between X and Y
  resolveColumnKey(rawName, colMetaMap) {
    const norm = String(rawName || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "_");
    if (Object.hasOwn(colMetaMap, norm)) return norm;
    const aliases = {
      target: colMetaMap.domain ? "domain" : "target",
      domain: colMetaMap.domain ? "domain" : "target",
      records: "record_count",
      count: "record_count",
      tech: "technologies",
      technology: "technologies",
      subdomain: "subdomains",
      country: "nationality",
      lang: "language",
      audit_status: "status",
    };
    const mapped = aliases[norm];
    if (mapped && Object.hasOwn(colMetaMap, mapped)) return mapped;
    // Match by label
    for (const [k, meta] of Object.entries(colMetaMap)) {
      if (meta.label.toLowerCase() === norm.replace(/_/g, " ")) return k;
    }
    return null;
  },

  tokenizeManualQuery(input) {
    const tokens = [];
    let i = 0;
    const len = input.length;
    while (i < len) {
      if (/\s/.test(input[i])) {
        i++;
        continue;
      }
      if (input[i] === "(") {
        tokens.push({ type: "LPAREN", value: "(" });
        i++;
        continue;
      }
      if (input[i] === ")") {
        tokens.push({ type: "RPAREN", value: ")" });
        i++;
        continue;
      }
      if (input.slice(i, i + 2) === "!*") {
        tokens.push({ type: "WORD", value: "!*" });
        i += 2;
        continue;
      }
      const two = input.slice(i, i + 2);
      if ([">=", "<=", "!=", "=="].includes(two)) {
        tokens.push({ type: "OP", value: two });
        i += 2;
        continue;
      }
      if (["=", ">", "<"].includes(input[i])) {
        tokens.push({ type: "OP", value: input[i] });
        i++;
        continue;
      }
      if (input[i] === '"' || input[i] === "'") {
        const quote = input[i++];
        let val = "";
        while (i < len && input[i] !== quote) {
          if (input[i] === "\\" && i + 1 < len) {
            val += input[i + 1];
            i += 2;
          } else {
            val += input[i++];
          }
        }
        if (i >= len) throw new Error(`Unclosed string literal starting with ${quote}`);
        i++; // closing quote
        tokens.push({ type: "STRING", value: val });
        continue;
      }
      let word = "";
      while (i < len && !/[\s()=<>!"']/.test(input[i])) {
        word += input[i++];
      }
      if (!word) throw new Error("Unexpected character at position " + (i + 1));
      tokens.push({ type: "WORD", value: word });
    }
    return tokens;
  },

  parseManualQuery(queryStr, colMetaMap) {
    const trimmed = String(queryStr || "").trim();
    if (!trimmed) return { ok: true, ast: null };
    try {
      const tokens = this.tokenizeManualQuery(trimmed);
      let pos = 0;
      const peek = () => tokens[pos];
      const next = () => tokens[pos++];

      const parseOr = () => {
        let left = parseAnd();
        while (peek() && peek().type === "WORD" && peek().value.toUpperCase() === "OR") {
          next();
          const right = parseAnd();
          left = { type: "OR", left, right };
        }
        return left;
      };

      const parseAnd = () => {
        let left = parseNot();
        while (peek() && peek().type === "WORD" && peek().value.toUpperCase() === "AND") {
          next();
          const right = parseNot();
          left = { type: "AND", left, right };
        }
        return left;
      };

      const parseNot = () => {
        if (peek() && peek().type === "WORD" && peek().value.toUpperCase() === "NOT") {
          next();
          return { type: "NOT", expr: parseNot() };
        }
        return parsePrimary();
      };

      const parsePrimary = () => {
        const t = peek();
        if (!t) throw new Error("Unexpected end of query.");
        if (t.type === "LPAREN") {
          next();
          const inner = parseOr();
          if (!peek() || peek().type !== "RPAREN") throw new Error("Missing closing parenthesis ')'");
          next();
          return inner;
        }
        return parseCondition();
      };

      const parseCondition = () => {
        const colTok = next();
        if (!colTok || (colTok.type !== "WORD" && colTok.type !== "STRING")) {
          throw new Error(`Expected column name near '${colTok ? colTok.value : "end"}'`);
        }
        // Kibana-style shorthand: "business: *" / "business: !*".
        const colon = colTok.value.endsWith(":");
        const colName = colon ? colTok.value.slice(0, -1) : colTok.value;
        const colKey = this.resolveColumnKey(colName, colMetaMap);
        if (!colKey) {
          const validCols = Object.keys(colMetaMap).join(", ");
          throw new Error(`Unknown column '${colName}'. Available: ${validCols}`);
        }

        let opTok = null;
        let valTok;
        let opRaw;
        if (colon) {
          valTok = next();
          if (!valTok || valTok.type === "LPAREN" || valTok.type === "RPAREN") {
            throw new Error(`Expected value after '${colName}:'`);
          }
          opRaw = valTok.value === "*" ? "exists" : valTok.value === "!*" ? "not_exists" : "equals";
        } else {
          opTok = next();
          if (!opTok) throw new Error(`Expected operator after '${colName}'`);
          opRaw = opTok.value.toLowerCase();

          // Multi-word operators: "not contains", "starts with", "ends with", "not equals", "is empty", "is not empty"
          if (opRaw === "not" && peek() && peek().type === "WORD") {
            opRaw = "not_" + next().value.toLowerCase();
          } else if (
            opRaw === "is" &&
            peek() &&
            peek().type === "WORD" &&
            peek().value.toLowerCase() === "not"
          ) {
            next();
            opRaw = "not_equals";
            if (peek() && peek().value.toLowerCase() === "empty") {
              next();
              opRaw = "exists";
            }
          } else if (opRaw === "is" && peek() && peek().value.toLowerCase() === "empty") {
            next();
            opRaw = "not_exists";
          } else if (
            (opRaw === "starts" || opRaw === "ends") &&
            peek() &&
            peek().type === "WORD" &&
            peek().value.toLowerCase() === "with"
          ) {
            next();
            opRaw = opRaw + "_with";
          }
        }

        const opMap = {
          "=": "equals",
          "==": "equals",
          equals: "equals",
          is: "equals",
          eq: "eq",
          "!=": "not_equals",
          not_equals: "not_equals",
          neq: "neq",
          ">": "gt",
          ">=": "gte",
          "<": "lt",
          "<=": "lte",
          contains: "contains",
          "~": "contains",
          not_contains: "not_contains",
          "!contains": "not_contains",
          starts_with: "starts_with",
          startswith: "starts_with",
          ends_with: "ends_with",
          endswith: "ends_with",
          regex: "regex",
          matches: "regex",
          matches_regex: "regex",
          "=~": "regex",
          any_of: "any_of",
          in: "any_of",
          none_of: "none_of",
          not_in: "none_of",
          between: "between",
          exists: "exists",
          not_exists: "not_exists",
          empty: "not_exists",
          not_empty: "exists",
        };
        let normalizedOp = opMap[opRaw];
        if (!normalizedOp) throw new Error(`Unsupported operator '${opTok.value}'`);

        const meta = colMetaMap[colKey];
        if (meta.type === "number") {
          if (normalizedOp === "equals") normalizedOp = "eq";
          if (normalizedOp === "not_equals") normalizedOp = "neq";
        }

        if (!colon && normalizedOp !== "exists" && normalizedOp !== "not_exists") {
          valTok = next();
          if (!valTok || valTok.type === "LPAREN" || valTok.type === "RPAREN") {
            throw new Error(`Expected value after '${colName} ${opTok.value}'`);
          }
        } else if (!colon && peek() && !["AND", "OR", "NOT"].includes(String(peek().value).toUpperCase())) {
          valTok = next(); // the rule builder emits a redundant "*" value
        }
        if (!valTok) {
          if (normalizedOp === "exists" || normalizedOp === "not_exists") {
            valTok = { value: "*" }; // "business is empty" has no value token
          } else {
            throw new Error(`Expected value after '${colName} ${opTok ? opTok.value : ":"}'`);
          }
        } else if (
          (normalizedOp === "exists" || normalizedOp === "not_exists") &&
          !colon &&
          ["AND", "OR", "NOT"].includes(String(valTok.value).toUpperCase())
        ) {
          throw new Error(`Unexpected token '${valTok.value}'`);
        }
        let value2 = "";
        if (normalizedOp === "between") {
          if (
            peek() &&
            (peek().value.toLowerCase() === "and" || peek().value === ".." || peek().value === "to")
          ) {
            next();
          }
          const val2Tok = next();
          if (!val2Tok) throw new Error("Expected second value for 'between'");
          value2 = val2Tok.value;
        }
        return { type: "COND", column: colKey, operator: normalizedOp, value: valTok.value, value2 };
      };

      const ast = parseOr();
      if (pos < tokens.length) {
        throw new Error(`Unexpected token '${tokens[pos].value}'`);
      }
      return { ok: true, ast };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  },

  evaluateManualAst(row, node, colMetaMap) {
    if (!node) return true;
    switch (node.type) {
      case "AND":
        return (
          this.evaluateManualAst(row, node.left, colMetaMap) &&
          this.evaluateManualAst(row, node.right, colMetaMap)
        );
      case "OR":
        return (
          this.evaluateManualAst(row, node.left, colMetaMap) ||
          this.evaluateManualAst(row, node.right, colMetaMap)
        );
      case "NOT":
        return !this.evaluateManualAst(row, node.expr, colMetaMap);
      case "COND": {
        const meta = colMetaMap[node.column];
        if (!meta) return true;
        return this.matchCondition(meta.getValue(row), meta.type, node.operator, node.value, node.value2);
      }
      default:
        return true;
    }
  },

  // Evaluates rules with AND having higher precedence than OR, plus arbitrary NOT per rule
  evaluateAdvancedQuery(row, rules, colMetaMap) {
    const activeRules = (rules || []).filter(
      (r) => ["exists", "not_exists"].includes(r.operation) || String(r.value ?? "").trim() !== "",
    );
    if (!activeRules.length) return true;

    // Split into OR-groups of AND-ed conditions
    const orGroups = [];
    let currentGroup = [];
    activeRules.forEach((rule, idx) => {
      if (idx > 0 && rule.combinator === "OR") {
        orGroups.push(currentGroup);
        currentGroup = [rule];
      } else {
        currentGroup.push(rule);
      }
    });
    if (currentGroup.length) orGroups.push(currentGroup);

    return orGroups.some((group) =>
      group.every((rule) => {
        const meta = colMetaMap[rule.column];
        if (!meta) return true;
        const rawVal = meta.getValue(row);
        const matched = this.matchCondition(rawVal, meta.type, rule.operator, rule.value, rule.value2);
        return rule.negated ? !matched : matched;
      }),
    );
  },
};
