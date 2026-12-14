/**
 * 跳过源码中的空白和注释，返回下一个有效字符下标。
 *
 * 这里只处理箭头函数声明头部常见的空白、块注释和行注释，
 * 供后续的轻量源码扫描使用，不尝试实现完整的 JavaScript 词法分析。
 */
const skipWhitespaceAndComments = (source: string, start: number): number => {
  let index = start;

  // 连续跳过空白和相邻注释，遇到第一个语法字符就交回外层扫描器。
  while (index < source.length) {
    const code = source.charCodeAt(index);
    const nextCode = source.charCodeAt(index + 1);

    // ASCII 空白快路径，与 /\s/ 的 ASCII 子集一致；高位码元再走正则覆盖 Unicode 空白。
    if (code === 0x20 || (code >= 0x09 && code <= 0x0d)) {
      index += 1;
      continue;
    }
    if (code > 0x7f && /\s/.test(source[index] as string)) {
      index += 1;
      continue;
    }

    // 块注释中的括号、引号等都不参与源码结构，只查找闭合标记。
    if (code === 0x2f && nextCode === 0x2a) {
      index += 2;

      while (index < source.length && !(source[index] === "*" && source[index + 1] === "/")) {
        index += 1;
      }

      if (index >= source.length) {
        return index;
      }

      index += 2;
      continue;
    }

    // 行注释跳到下一个换行，再由外层循环继续处理空白或其他注释。
    if (code === 0x2f && nextCode === 0x2f) {
      index += 2;

      while (index < source.length) {
        const lineCode = source.charCodeAt(index);
        // U+2028/U+2029 是单个码元的行终止符，其余换行只可能是 ASCII。
        if (lineCode === 0x0a || lineCode === 0x0d || lineCode === 0x2028 || lineCode === 0x2029) {
          break;
        }
        index += 1;
      }

      continue;
    }

    break;
  }

  return index;
};

/**
 * 判断完整 Unicode 码点是否可以开始 JavaScript 标识符；$ 和 _ 是额外允许的字符。
 */
const isIdentifierStart = (char: string): boolean => /^[$_\p{ID_Start}]$/u.test(char);

/**
 * 判断完整 Unicode 码点是否可继续标识符，同时允许连接控制字符 ZWNJ 和 ZWJ。
 */
const isIdentifierPart = (char: string): boolean =>
  char === "\u200c" || char === "\u200d" || /^[$_\p{ID_Continue}]$/u.test(char);

/**
 * 读取一个标识符并返回其后的 UTF-16 下标；起始处没有标识符时返回 undefined。
 * 逐码点前进以支持补充平面字符，同时解析源码中的 Unicode 转义，不执行任何源码。
 */
const readIdentifierEnd = (source: string, start: number): number | undefined => {
  /** 当前 UTF-16 下标，与源文本的 slice 和后续词法扫描保持相同坐标。 */
  let index = start;
  /** 首字符不能使用数字或仅允许继续标识符的连接字符。 */
  let first = true;

  while (index < source.length) {
    const code = source.charCodeAt(index);

    // ASCII 字母、数字、$、_ 快路径：跳过逐码点 fromCodePoint 与正则调用；
    // 转义反斜杠与其余码元交回完整逻辑处理。
    if (code <= 0x7f) {
      const asciiIdentifier =
        (code >= 0x41 && code <= 0x5a) ||
        (code >= 0x61 && code <= 0x7a) ||
        code === 0x24 ||
        code === 0x5f ||
        (!first && code >= 0x30 && code <= 0x39);
      if (!asciiIdentifier && code !== 0x5c) break;
      if (asciiIdentifier) {
        first = false;
        index += 1;
        continue;
      }
    }

    const codePoint = source.codePointAt(index) as number;
    let character = String.fromCodePoint(codePoint);
    let end = index + character.length;

    // Function.prototype.toString 保留原始转义；将 Unicode 转义解释成字符再做标识符校验。
    if (character === "\\") {
      if (source[index + 1] !== "u") break;
      if (source[index + 2] === "{") {
        const close = source.indexOf("}", index + 3);
        if (close < 0) break;
        const digits = source.slice(index + 3, close);
        // 花括号转义允许任意数量的前导零，限制的是最终码点而非十六进制位数。
        if (!/^[\da-f]+$/iu.test(digits)) break;
        const escapedPoint = Number.parseInt(digits, 16);
        if (escapedPoint > 0x10ffff) break;
        character = String.fromCodePoint(escapedPoint);
        end = close + 1;
      } else {
        const digits = source.slice(index + 2, index + 6);
        if (!/^[\da-f]{4}$/iu.test(digits)) break;
        character = String.fromCharCode(Number.parseInt(digits, 16));
        end = index + 6;
      }
    }

    // 只消耗当前标识符；参数后的空白、注释和 => 留给调用方判别。
    if (!(first ? isIdentifierStart(character) : isIdentifierPart(character))) break;
    first = false;
    index = end;
  }

  return first ? undefined : index;
};

/**
 * 跳过单引号或双引号字符串，转义字符不会结束当前字面量。
 */
const skipQuotedLiteral = (source: string, start: number): number => {
  const quote = source[start];
  let index = start + 1;

  while (index < source.length) {
    // 转义后的引号和括号仍属于字符串内容，必须与反斜杠一起略过。
    if (source[index] === "\\") {
      index += 2;
      continue;
    }
    // 只有未被转义的同类引号才结束该字面量。
    if (source[index] === quote) {
      return index + 1;
    }
    index += 1;
  }

  return index;
};

/** 参数默认值中允许开始正则字面量的常见标点与关键字。 */
const regexpPrefixes = new Set([
  ..."=([{,:;!&|?~*%^<>+-/",
  "...",
  "return",
  "throw",
  "case",
  "delete",
  "void",
  "typeof",
  "in",
  "instanceof",
  "of",
  "else",
  "do",
  "new",
]);

/** 判断前驱词法单元之后出现的 `/` 是否应按正则字面量起点尝试扫描。 */
const canStartRegexpAfter = (
  previousToken: string,
  allowAwait: boolean,
  allowYield: boolean,
): boolean =>
  regexpPrefixes.has(previousToken) ||
  (allowAwait && previousToken === "await") ||
  (allowYield && previousToken === "yield");

/**
 * 跳过正则字面量及其字符类；调用方先保证当前位置可能是正则起始斜杠。
 * 遇到未闭合字面量或行终结符时返回 `undefined`，让调用方回退为除法运算符。
 */
const skipRegularExpressionLiteral = (source: string, start: number): number | undefined => {
  let index = start + 1;
  /** 字符类中的斜杠不会结束正则字面量。 */
  let inCharacterClass = false;

  while (index < source.length) {
    const char = source.charAt(index);

    // 正则字面量及反斜杠转义均不允许跨行；到达末尾或换行说明不是合法正则。
    if (char === "\\") {
      const escaped = source[index + 1];
      if (escaped === undefined || /[\n\r\u2028\u2029]/u.test(escaped)) {
        return undefined;
      }
      index += 2;
      continue;
    }
    if (/[\n\r\u2028\u2029]/u.test(char)) {
      return undefined;
    }
    // 离开字符类后遇到斜杠才结束模式，并继续消耗其 ASCII 修饰符。
    if (char === "[") {
      inCharacterClass = true;
    } else if (char === "]") {
      inCharacterClass = false;
    } else if (char === "/" && !inCharacterClass) {
      index += 1;
      while (/[A-Za-z]/.test(source.charAt(index))) {
        index += 1;
      }
      return index;
    }
    index += 1;
  }

  return undefined;
};

/** 嵌套函数或方法体的 `await`/`yield` 运算符作用域权限。 */
interface FunctionBodyScope {
  /** 是否处于允许 `await` 作为前缀运算符的异步函数体内。 */
  allowAwait: boolean;
  /** 是否处于允许 `yield` 作为前缀运算符的生成器函数体内。 */
  allowYield: boolean;
}

/** 括号或简写箭头作用域的嵌套状态，用于判断嵌套函数体内的 `await`/`yield` 语义。 */
interface ScanScope {
  /** 当前作用域内 `await` 是否作为前缀运算符（顶层箭头参数为 `false`）。 */
  allowAwait: boolean;
  /** 当前作用域内 `yield` 是否作为前缀运算符（顶层箭头参数为 `false`）。 */
  allowYield: boolean;
  /** 若本作用域为 `(`，记录其是否带有前置 `async` 修饰符。 */
  arrowAsyncForParens: boolean;
  /** 刚读取到独立 `async` 标识符，等待后续 `function`、`*`、`(` 或参数名。 */
  asyncCandidate: boolean;
  /** 刚读取到 `async <ident>`，等待 `=>` 或方法 `(`。 */
  asyncIdentifierPending: boolean;
  /** 若本作用域为 `(`，记录其闭合后紧随 `{` 函数体应使用的权限。 */
  bodyScopeForCall: FunctionBodyScope | undefined;
  /** 已读取 `function` 或对象生成器方法 `*` 头部，等待参数列表 `(`。 */
  functionHeader: FunctionBodyScope | undefined;
  /** 当前作用域分隔符；`"arrow"` 表示无花括号的简写箭头体。 */
  kind: "(" | "[" | "{" | "arrow";
  /** 刚闭合的箭头参数 `(...)` 是否带有 `async` 前缀。 */
  pendingAsyncArrow: boolean;
  /** 函数参数列表或 `=>` 之后等待进入 `{` 函数体的作用域权限。 */
  pendingBodyScope: FunctionBodyScope | undefined;
  /** 对象/类字面量内刚读取到同步方法名，等待 `(`。 */
  syncMethodCandidate: boolean;
}

/** 创建作用域扫描帧。 */
const createScope = (
  kind: ScanScope["kind"],
  allowAwait: boolean,
  allowYield: boolean,
): ScanScope => ({
  allowAwait,
  allowYield,
  arrowAsyncForParens: false,
  asyncCandidate: false,
  asyncIdentifierPending: false,
  bodyScopeForCall: undefined,
  functionHeader: undefined,
  kind,
  pendingAsyncArrow: false,
  pendingBodyScope: undefined,
  syncMethodCandidate: false,
});

/** 清除当前作用域上尚未消费的函数/箭头头部候选标记。 */
const clearPendingHeaders = (scope: ScanScope): void => {
  scope.asyncCandidate = false;
  scope.asyncIdentifierPending = false;
  scope.functionHeader = undefined;
  scope.pendingAsyncArrow = false;
  scope.pendingBodyScope = undefined;
  scope.syncMethodCandidate = false;
};

/** 不能作为对象/类方法头部的带括号语句关键字，避免把 `if (...) { ... }` 误判为同步方法。 */
const statementHeaderKeywords = new Set(["if", "for", "while", "with", "switch", "catch"]);

/** 判定括号作用域内当前标识符之前是否位于对象/类成员声明起点。 */
const canStartMethodMember = (scope: ScanScope, previousToken: string, word: string): boolean =>
  scope.kind === "{" &&
  !statementHeaderKeywords.has(word) &&
  (previousToken === "{" ||
    previousToken === "," ||
    previousToken === ";" ||
    previousToken === "static" ||
    previousToken === "get" ||
    previousToken === "set");

/**
 * 从参数列表的 ( 或模板插值的 { 开始，返回配对结束符之后的下标。
 * 空白和注释保留前一词法单元的含义，字面量内部的括号不参与计数。未闭合时返回源码末尾。
 */
const skipBalancedExpression = (
  source: string,
  start: number,
  open: "(" | "{",
  initialAllowAwait = false,
  initialAllowYield = false,
): number => {
  const close = open === "(" ? ")" : "}";
  let index = start + 1;
  let openDepth = 1;
  // 空字符串代表已经读完的值（包括成员名），随后的斜杠是除法。
  let previousToken: string = open;
  let top = createScope(open, initialAllowAwait, initialAllowYield);
  const parentScopes: ScanScope[] = [];
  const pushScope = (scope: ScanScope): void => {
    parentScopes.push(top);
    top = scope;
  };
  const popScope = (): ScanScope => {
    const closed = top;
    top = parentScopes.pop() as ScanScope;
    return closed;
  };

  while (index < source.length) {
    index = skipWhitespaceAndComments(source, index);
    const char = source[index];
    if (char === undefined) break;

    // 跳过完整字面量，包括嵌套的模板插值。
    if (char === "'" || char === '"') {
      clearPendingHeaders(top);
      index = skipQuotedLiteral(source, index);
      previousToken = "";
      continue;
    }
    if (char === "`") {
      clearPendingHeaders(top);
      index = skipTemplateLiteral(source, index, top.allowAwait, top.allowYield);
      previousToken = "";
      continue;
    }
    if (char === "/" && canStartRegexpAfter(previousToken, top.allowAwait, top.allowYield)) {
      const regexpEnd = skipRegularExpressionLiteral(source, index);
      if (regexpEnd !== undefined) {
        clearPendingHeaders(top);
        index = regexpEnd;
        previousToken = "";
        continue;
      }
    }

    // 区分自增/自减与一元/二元 +/-，避免把 x++ / 2 误判为正则起点。
    if ((char === "+" || char === "-") && source[index + 1] === char) {
      clearPendingHeaders(top);
      previousToken = `${char}${char}`;
      index += 2;
      continue;
    }

    // 箭头运算符会切入嵌套箭头函数体；同步箭头重置 await/yield，异步箭头仅启用 await。
    if (char === "=" && source[index + 1] === ">") {
      const isAsyncArrow = top.pendingAsyncArrow || top.asyncIdentifierPending;
      clearPendingHeaders(top);
      const afterArrow = skipWhitespaceAndComments(source, index + 2);
      if (source[afterArrow] === "{") {
        top.pendingBodyScope = { allowAwait: isAsyncArrow, allowYield: false };
      } else {
        pushScope(createScope("arrow", isAsyncArrow, false));
      }
      previousToken = ">";
      index += 2;
      continue;
    }

    // 点号（包括可选链）和私有字段前缀后的标识符是成员名，即使拼写与关键字相同。
    const end = readIdentifierEnd(source, index);
    if (end !== undefined) {
      if (previousToken === "." || previousToken === "#") {
        clearPendingHeaders(top);
        previousToken = "";
        index = end;
        continue;
      }

      const word = source.slice(index, end);
      if (word === "async") {
        clearPendingHeaders(top);
        top.asyncCandidate = true;
      } else if (word === "function") {
        const allowAwait = top.asyncCandidate;
        clearPendingHeaders(top);
        top.functionHeader = { allowAwait, allowYield: false };
      } else if (top.functionHeader !== undefined) {
        // 函数名或生成器方法名位于头部与参数列表之间，保留函数体权限等待 `(`。
        top.asyncCandidate = false;
        top.asyncIdentifierPending = false;
        top.pendingAsyncArrow = false;
        top.pendingBodyScope = undefined;
        top.syncMethodCandidate = false;
      } else if (top.asyncCandidate) {
        clearPendingHeaders(top);
        top.asyncIdentifierPending = true;
      } else {
        const isSyncMethod = canStartMethodMember(top, previousToken, word);
        clearPendingHeaders(top);
        top.syncMethodCandidate = isSyncMethod;
      }
      previousToken = word;
      index = end;
      continue;
    }

    // 生成器 `*` 可能出现在 `function*` 或对象/类方法 `*name()`/`async *name()` 头部。
    if (char === "*") {
      if (top.functionHeader !== undefined) {
        top.functionHeader.allowYield = true;
      } else if (top.asyncCandidate || canStartMethodMember(top, previousToken, "*")) {
        const allowAwait = top.asyncCandidate;
        clearPendingHeaders(top);
        top.functionHeader = { allowAwait, allowYield: true };
      } else {
        clearPendingHeaders(top);
      }
      previousToken = "*";
      index += 1;
      continue;
    }

    // 展开运算符由三个点组成，其后仍是表达式的起始位置。
    if (char === "." && source.startsWith("...", index)) {
      clearPendingHeaders(top);
      previousToken = "...";
      index += 3;
      continue;
    }

    if (char === "(" || char === "[" || char === "{") {
      if (char === "(") {
        const bodyScope =
          top.functionHeader ??
          (top.asyncIdentifierPending
            ? { allowAwait: true, allowYield: false }
            : top.syncMethodCandidate
              ? { allowAwait: false, allowYield: false }
              : undefined);
        const arrowAsync = top.asyncCandidate;
        clearPendingHeaders(top);
        const child = createScope("(", top.allowAwait, top.allowYield);
        child.bodyScopeForCall = bodyScope;
        child.arrowAsyncForParens = arrowAsync;
        pushScope(child);
      } else if (char === "[") {
        clearPendingHeaders(top);
        pushScope(createScope("[", top.allowAwait, top.allowYield));
      } else {
        const bodyScope = top.pendingBodyScope;
        clearPendingHeaders(top);
        pushScope(
          createScope(
            "{",
            bodyScope ? bodyScope.allowAwait : top.allowAwait,
            bodyScope ? bodyScope.allowYield : top.allowYield,
          ),
        );
      }
      if (char === open) {
        openDepth += 1;
      }
      previousToken = char;
      index += 1;
      continue;
    }

    // 逗号与分号会结束当前简写箭头表达式体。
    if (char === "," || char === ";") {
      while (parentScopes.length > 0 && top.kind === "arrow") {
        popScope();
      }
      clearPendingHeaders(top);
      previousToken = char;
      index += 1;
      continue;
    }

    if (char === ")" || char === "]" || char === "}") {
      while (parentScopes.length > 0 && top.kind === "arrow") {
        popScope();
      }
      if (char === close) {
        openDepth -= 1;
        if (openDepth === 0) return index + 1;
      }
      const expectedOpen = char === ")" ? "(" : char === "]" ? "[" : "{";
      if (parentScopes.length > 0 && top.kind === expectedOpen) {
        const closed = popScope();
        clearPendingHeaders(top);
        if (char === ")") {
          top.pendingBodyScope = closed.bodyScopeForCall;
          top.pendingAsyncArrow = closed.arrowAsyncForParens;
        }
      } else {
        clearPendingHeaders(top);
      }
      previousToken = char;
      index += 1;
      continue;
    }

    clearPendingHeaders(top);
    previousToken = char;
    index += 1;
  }
  return source.length;
};

/**
 * 跳过模板字面量及其插值；模板中的字符不会参与外层参数括号计数。
 */
const skipTemplateLiteral = (
  source: string,
  start: number,
  allowAwait = false,
  allowYield = false,
): number => {
  let index = start + 1;

  while (index < source.length) {
    const char = source[index];

    // 转义的反引号或美元符号属于模板文本，不开启结构分支。
    if (char === "\\") {
      index += 2;
      continue;
    }
    // 结束模板，或递归跳过插值表达式后继续读取模板文本。
    if (char === "`") {
      return index + 1;
    }
    if (char === "$" && source[index + 1] === "{") {
      index = skipBalancedExpression(source, index + 1, "{", allowAwait, allowYield);
      continue;
    }
    index += 1;
  }

  return index;
};

/**
 * 检测函数源码文本是否以箭头函数语法开头。
 *
 * 这是判断箭头函数的核心依据：箭头函数在 JavaScript 运行时没有专属的
 * `Symbol.toStringTag`（`Object.prototype.toString` 对箭头函数和普通 `function` 声明
 * 都返回 `"[object Function]"`），也没有独有属性或内部槽，
 * 唯一能区分箭头函数与普通 `function` 声明的手段是读取其源码文本、检测箭头语法 `=>`。
 *
 * 这里不再依赖单个大正则，而是按以下步骤做轻量源码扫描：
 * 1. 跳过源码开头的空白和注释
 * 2. 识别可选的 `async` 前缀
 * 3. 读取单标识符参数，或扫描括号包裹的参数列表
 * 4. 只把参数列表之后出现的 `=>` 视为箭头语法
 *
 * 这种方式能覆盖注释、默认值、解构参数和参数中的嵌套圆括号，
 * 但仍不是完整语法解析器。bound/native 函数等源码特征缺失的场景依旧无法识别。
 *
 * 此函数只供同功能内的类型守卫使用，不属于包的公共 API。
 */
export const isArrowSource = (source: string): boolean => {
  let index = skipWhitespaceAndComments(source, 0);

  // 只有完整的 async 标识符才可能是修饰符；async值 等名称仍是同步参数。
  if (source.startsWith("async", index)) {
    const afterAsync = index + 5;

    if (readIdentifierEnd(source, index) === afterAsync) {
      // async 也可以是同步箭头函数的唯一参数名；其后直接出现 => 时不消耗该标识符。
      const afterPrefix = skipWhitespaceAndComments(source, afterAsync);
      if (!(source[afterPrefix] === "=" && source[afterPrefix + 1] === ">")) {
        index = afterPrefix;
      }
    }
  }

  // 多参数、默认值及解构形式以括号包裹，需扫描到与首括号配对的结束位置。
  if (source[index] === "(") {
    const end = skipBalancedExpression(source, index, "(");
    // 未闭合时 end 已在源码末尾，只有闭合参数列表之后的 => 才能匹配。
    index = skipWhitespaceAndComments(source, end);
    return source[index] === "=" && source[index + 1] === ">";
  }

  // 无括号形式只允许单个标识符，完整读取后再检查箭头，支持 Unicode 和转义。
  const identifierEnd = readIdentifierEnd(source, index);
  if (identifierEnd === undefined) {
    return false;
  }

  index = skipWhitespaceAndComments(source, identifierEnd);
  return source[index] === "=" && source[index + 1] === ">";
};

/**
 * 只识别 class 声明头部，避免把 classic 等方法名或名为 class 的普通方法误判为构造器。
 */
export const isClassSource = (source: string): boolean => {
  const start = skipWhitespaceAndComments(source, 0);
  // class 后必须是关键字分隔符；className 等普通标识符不属于声明。
  if (!source.startsWith("class", start) || readIdentifierEnd(source, start) !== start + 5) {
    return false;
  }
  // 对象方法也可以叫 class；跳过注释和空白后，参数括号说明它是方法。
  return source[skipWhitespaceAndComments(source, start + 5)] !== "(";
};

/**
 * 识别 bound/native 函数的占位函数体；函数正文中的同名字符串或注释不属于占位源码。
 */
export const isNativeFunctionSource = (source: string): boolean =>
  /^\s*function\b[\s\S]*\{\s*\[native code\]\s*\}\s*$/u.test(source);
